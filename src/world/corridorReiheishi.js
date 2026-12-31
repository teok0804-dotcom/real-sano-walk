import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Exact mutually-exclusive OSM/GIS building IDs custom-modeled by this module.
 * Excludes landmarks.js IDs:
 * - 新井屋 佐野本町店: 3080, 2141
 * - 佐野厄除け大師 & 観光物産会館: 90, 3696, 4274, 484, 503, 99, 27
 * - All 駅前通り IDs
 */
export const REIHEISHI_CORRIDOR_HERO_IDS = [
  // 万町・殿町通り・ギオン小路・三日月通り・あいさつ通り
  2469, // リオネットセンター佐野 補聴器
  721,  // 佐野御菓子司 大坂屋本店
  45,   // 足利銀行 佐野支店
  67,   // 群馬銀行 佐野支店
  409,  // 佐野東石美術館（東京石灰工業株式会社）
  462,  // 4Fオレンジ帯ビル
  491,  // ナカダのパン 本店
  1949, // 至誠堂書店
  799,  // 山口果実店
  4338, // 正一位 地久稲荷神社
  4102, // 味菜亭（JISATEI）
  1879, // 柴田みのる美容室
  843,  // 山田屋酒店
  602,  // ヤシカア（男子服・婦人服）
  955,  // おもちゃの京屋
  106,  // スーパーオバナ
  1645, // 進学塾QUALIER
  // 本町・大町
  60,   // 佐野信用金庫 本店
  5211, // 佐野信用金庫 本店 1F庇
  232,  // 日本興亜佐野ビル（損保ジャパン佐野ビル）
  5,    // 佐野市立図書館
  145,  // 天満山 妙音寺 本堂
  89,   // 妙音寺学園 育成館幼稚園
  1260, // 小沼呉服店（明治21年建築・道路面）
  1841, // 小沼呉服店（奥棟）
  2273, // ケーキの店 チェリー
  219,  // Café どんぐり
  3028, // Café どんぐり カーポート翼棟
  674,  // 栃木情報センター
  177,  // アカサカ釣具
  334,  // アカサカ釣具（重複ポリゴン抑止）
  227,  // 細川金物店
  576,  // （株）亀田商店
  389,  // セブン-イレブン 佐野本町店
  1986, // 太田家住宅（黒漆喰見世蔵）
  2616, // 蔵和紙カフェ カクニ
  // 大師通り・金井上町・天明町
  815,  // 佐野ラーメン 大師庵
  425,  // 観音寺
  1835, // 十三屋（菓道一筋百余年）
  3348, // 日限地蔵尊
  1172, // 青竹手打ち佐野ラーメンの店 ラー (Ra)
];

// ---------------------------------------------------------------------------
// Canvas Atlas (same shelf-packing pattern as landmarks.js)
// ---------------------------------------------------------------------------
class CanvasAtlas {
  constructor(maxWidth = 2048, pad = 8, isColor = true) {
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
// High-detail Canvas Sign / Emblem / Poster Generators
// ---------------------------------------------------------------------------
const JP_SANS = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';
const JP_SERIF = '"Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", serif';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function drawSignCanvas(bg, fg, title, subtitle = null, opts = {}) {
  const w = opts.w || 512;
  const h = opts.h || 160;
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
  ctx.fillText(title, w * 0.5, subtitle ? h * 0.39 : h * 0.52, w - 28);

  if (subtitle) {
    ctx.fillStyle = opts.subColor || fg;
    ctx.font = `700 ${opts.subSize || Math.round(h * 0.2)}px ${fontFam}`;
    ctx.fillText(subtitle, w * 0.5, h * 0.74, w - 32);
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
    ctx.fillRect(0, 0, w, Math.round(h * (opts.topBandFrac || 0.12)));
    if (opts.topText) {
      ctx.fillStyle = opts.topFg || '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(w * 0.48)}px ${JP_SANS}`;
      ctx.fillText(opts.topText, w * 0.5, Math.round(h * (opts.topBandFrac || 0.12) * 0.54), w - 12);
    }
  }

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderW || 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }

  const startY = opts.topBand ? Math.round(h * (opts.topBandFrac || 0.12)) + 16 : 24;
  const endY = opts.bottomMark ? h - Math.round(h * 0.16) : h - 24;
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
    // Stylized Ashikaga Bank white crescent/sail wing emblem matching t051101.jpg
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h - 18);
    ctx.quadraticCurveTo(w * 0.24, h - 68, w * 0.78, h - 86);
    ctx.quadraticCurveTo(w * 0.56, h - 54, w * 0.80, h - 28);
    ctx.quadraticCurveTo(w * 0.44, h - 38, w * 0.22, h - 14);
    ctx.closePath();
    ctx.fill();
  }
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
  // Bold P
  ctx.font = '900 108px "Arial", sans-serif';
  ctx.fillStyle = '#1b355c';
  ctx.fillText('P', 82, 134);
  // Crisp bent left-turn arrow (matching t051101.jpg orange-brown arrow)
  ctx.strokeStyle = '#c45224';
  ctx.fillStyle = '#c45224';
  ctx.lineWidth = 18;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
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

function drawAshikagaFasciaCanvas() {
  const c = makeCanvas(512, 112);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f4f6f8';
  ctx.fillRect(0, 0, 512, 112);
  ctx.fillStyle = '#1c6ab8';
  ctx.fillRect(0, 98, 512, 14);
  // Left royal-blue square wing emblem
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
  // Bold kanji 足利銀行
  ctx.fillStyle = '#165294';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `900 66px ${JP_SANS}`;
  ctx.fillText('足利銀行', 118, 55, 370);
  return c;
}

function drawOsakayaSignCanvas() {
  const c = makeCanvas(512, 224);
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  // Black lacquered arched wooden signboard matching t051101.jpg
  ctx.fillStyle = '#18191c';
  ctx.fillRect(0, 0, 512, 224);

  const g = ctx.createLinearGradient(0, 0, 512, 224);
  g.addColorStop(0, 'rgba(255,235,170,0.08)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.0)');
  g.addColorStop(1, 'rgba(255,215,120,0.06)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 224);

  // Subtle gold double trim arc near top
  ctx.strokeStyle = '#c8a349';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 492, 204);

  // Left circular gold family crest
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

function drawClockFaceCanvas() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.fillStyle = '#f8f4ea';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#b4864b';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 242, 242);
  ctx.strokeStyle = '#6f5129';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#2d241b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 20px ${JP_SERIF}`;
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const rx = 128 + Math.cos(a) * 76;
    const ry = 128 + Math.sin(a) * 76;
    ctx.fillText(String(i), rx, ry);
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 90, 128 + Math.sin(a) * 90);
    ctx.lineTo(128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96);
    ctx.stroke();
  }
  // Static hands (~4:18 sunny afternoon walk)
  ctx.strokeStyle = '#251e18';
  ctx.lineCap = 'round';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128 + 38, 128 + 26);
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128 + 64, 128 + 18);
  ctx.stroke();
  ctx.fillStyle = '#b4864b';
  ctx.beginPath();
  ctx.arc(128, 128, 7, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

function drawShiseidoPostersCanvas() {
  const c = makeCanvas(512, 256);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  // Dark bronze window backing
  ctx.fillStyle = '#2a2a2d';
  ctx.fillRect(0, 0, 512, 256);

  // Poster 1: 栃木ふるさと地図 (magenta/blue)
  ctx.fillStyle = '#2f5ca8';
  ctx.fillRect(14, 14, 148, 110);
  ctx.fillStyle = '#e5476e';
  ctx.fillRect(14, 14, 148, 28);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = `900 18px ${JP_SANS}`;
  ctx.fillText('栃木ふるさと地図', 88, 32);
  ctx.font = `700 22px ${JP_SANS}`;
  ctx.fillText('最新版 発売中', 88, 78);

  // Poster 2: さのまるのたいせつなたからもの (yellow/cream)
  ctx.fillStyle = '#fff5c8';
  ctx.fillRect(182, 14, 148, 228);
  ctx.strokeStyle = '#e5b828';
  ctx.lineWidth = 6;
  ctx.strokeRect(185, 17, 142, 222);
  ctx.fillStyle = '#333';
  ctx.font = `700 16px ${JP_SANS}`;
  ctx.fillText('さのまるの', 256, 40);
  ctx.fillText('たいせつな', 256, 62);
  ctx.fillText('たからもの', 256, 84);
  // cute sanomaru head icon
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(256, 128, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c83a32';
  ctx.fillRect(230, 98, 52, 14);
  ctx.fillStyle = '#111';
  ctx.font = `900 26px ${JP_SANS}`;
  ctx.fillText('発売中', 256, 186);
  ctx.fillStyle = '#222';
  ctx.fillRect(194, 206, 124, 26);
  ctx.fillStyle = '#fff';
  ctx.font = `700 15px ${JP_SANS}`;
  ctx.fillText('教科書販売店', 256, 224);

  // Poster 3: 足利・佐野の昭和 (sepia photo album)
  ctx.fillStyle = '#c9bfb0';
  ctx.fillRect(350, 14, 148, 228);
  ctx.fillStyle = '#554d44';
  ctx.fillRect(362, 58, 124, 72);
  ctx.fillStyle = '#554d44';
  ctx.fillRect(362, 146, 124, 72);
  ctx.fillStyle = '#a82222';
  ctx.font = `900 24px ${JP_SERIF}`;
  ctx.fillText('足利・佐野の', 424, 38);
  ctx.font = `900 32px ${JP_SERIF}`;
  ctx.fillText('昭和', 424, 134);

  // Poster 4: bottom left info poster
  ctx.fillStyle = '#e7edf2';
  ctx.fillRect(14, 140, 148, 102);
  ctx.fillStyle = '#1f5a99';
  ctx.font = `900 16px ${JP_SANS}`;
  ctx.fillText('至誠堂書店', 88, 178);
  ctx.font = `700 13px ${JP_SANS}`;
  ctx.fillText('参考書・郷土史', 88, 208);

  // Bronze mullions overlay
  ctx.fillStyle = '#3d332c';
  ctx.fillRect(0, 0, 8, 256);
  ctx.fillRect(168, 0, 8, 256);
  ctx.fillRect(336, 0, 8, 256);
  ctx.fillRect(504, 0, 8, 256);
  ctx.fillRect(0, 126, 512, 7);
  return c;
}

function drawNorenCanvas(bg, fg, count, label, isCircleCrest = false) {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);

  const pw = 512 / count;
  for (let i = 0; i < count; i++) {
    const px = i * pw;
    if (i > 0) {
      ctx.fillStyle = 'rgba(20,18,16,0.65)';
      ctx.fillRect(px - 2, 16, 4, 112);
    }
    if (isCircleCrest) {
      ctx.strokeStyle = fg;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(px + pw * 0.5, 68, Math.min(pw * 0.28, 26), 0, Math.PI * 2);
      ctx.stroke();
    } else if (label && i < label.length) {
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.min(48, Math.round(pw * 0.65))}px ${JP_SERIF}`;
      ctx.fillText(label[i], px + pw * 0.5, 72);
    }
  }
  return c;
}

function drawStripedAwningCanvas(colA, colB, stripes = 12) {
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

function drawDonguriSignCanvas() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#d9482e';
  ctx.fillRect(0, 0, 256, 118);
  ctx.fillStyle = '#f5f2ea';
  ctx.beginPath();
  ctx.arc(128, 58, 34, 0, Math.PI, false);
  ctx.fill();
  ctx.fillRect(158, 40, 14, 22);
  ctx.fillStyle = '#1e5aa8';
  ctx.fillRect(0, 118, 256, 138);
  ctx.fillStyle = '#f7e49e';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 54px ${JP_SANS}`;
  ctx.fillText('どんぐり', 128, 178);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 20px ${JP_SANS}`;
  ctx.fillText('Café & Coffee', 128, 226);
  return c;
}

function drawJusanyaSignCanvas() {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#ede8dc';
  ctx.fillRect(0, 0, 512, 128);
  // Subtle vertical ribs
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let x = 0; x < 512; x += 16) ctx.fillRect(x, 0, 2, 128);
  ctx.fillStyle = '#6c4d2e';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 24px ${JP_SERIF}`;
  ctx.fillText('菓道一筋百余年', 24, 34);
  // Gold/brown emblem
  ctx.strokeStyle = '#6e4e26';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(174, 80, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#533920';
  ctx.textAlign = 'center';
  ctx.font = `900 58px ${JP_SERIF}`;
  ctx.fillText('十　三　屋', 328, 76);
  return c;
}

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

function drawRaSignCanvas(isRight = false) {
  const c = makeCanvas(512, 192);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#f8d218';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#c8241e';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 182);
  ctx.fillStyle = '#181818';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!isRight) {
    ctx.font = `900 38px ${JP_SANS}`;
    ctx.fillText('青竹手打ち佐野ラーメンの店 Ra', 256, 48, 468);
    ctx.font = `900 96px ${JP_SANS}`;
    ctx.fillText('ラ ー', 228, 128);
    ctx.strokeStyle = '#c8241e';
    ctx.lineWidth = 4;
    ctx.strokeRect(392, 92, 68, 68);
    ctx.fillStyle = '#c8241e';
    ctx.font = `900 36px ${JP_SERIF}`;
    ctx.fillText('Ra', 426, 128);
  } else {
    ctx.font = `900 44px ${JP_SANS}`;
    ctx.fillText('青竹手打ち', 256, 52);
    ctx.font = `900 72px ${JP_SANS}`;
    ctx.fillText('佐野ラーメンの店', 256, 130, 468);
  }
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
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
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

  cyl(rt, rb, h, segs, x, y, z, color, bucketName = 'opaque', rx = 0, ry = 0, rz = 0, thetaStart = 0, thetaLength = Math.PI * 2) {
    const b = this[bucketName] || this.opaque;
    this._pushTransformed(b, new THREE.CylinderGeometry(rt, rb, h, segs, 1, false, thetaStart, thetaLength), x, y, z, color, rx, ry, rz);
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

  /** Creates a thin double-sided sign panel (front + back faces on atlas). */
  signDouble(w, h, x, y, z, uvEntry, ry = 0) {
    if (!uvEntry) return;
    this._pushTransformed(this.sign, new THREE.PlaneGeometry(w, h), x, y, z + 0.025, null, 0, ry, 0, uvEntry);
    this._pushTransformed(this.sign, new THREE.PlaneGeometry(w, h), x, y, z - 0.025, null, 0, ry + Math.PI, 0, uvEntry);
  }

  /** Pitched gable roof with optional eave overhang; ridge runs along X (hirairi) or Z (tsumairi). */
  gableRoof(w, d, ridgeH, yBase, x, z, color, overhang = 0.55, ridgeAlongX = true, gableColor = null) {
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
      // Optional crisp triangular gable infill walls flush with body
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
      // Ridge beam cap
      this.box(rw + 0.16, 0.28, 0.34, x, yBase + ridgeH + 0.08, z, '#2c2f34');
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
      this.box(0.34, 0.28, rd + 0.16, x, yBase + ridgeH + 0.08, z, '#2c2f34');
    }
  }

  /** Sloped lower kawara eave (下屋庇) projecting outward from +Z face of a building. */
  geyaEave(w, proj, drop, yTop, zWall, roofHex = '#3a3d42', fasciaHex = '#28201b', addRoundTiles = true) {
    const slopeLen = Math.hypot(proj, drop);
    const angle = Math.atan2(drop, proj);
    this.box(w, 0.16, slopeLen, 0, yTop - drop * 0.5, zWall + proj * 0.5, roofHex, 'opaque', angle);
    this.box(w, 0.22, 0.12, 0, yTop - drop - 0.04, zWall + proj + 0.02, fasciaHex);
    if (addRoundTiles) {
      const count = Math.max(4, Math.floor(w / 0.55));
      const step = w / count;
      for (let i = 0; i < count; i++) {
        const tx = -w * 0.5 + step * (i + 0.5);
        this.cyl(0.065, 0.065, 0.12, 6, tx, yTop - drop + 0.03, zWall + proj + 0.04, '#54585e', 'opaque', Math.PI * 0.5);
      }
    }
  }

  /** Window grid helper on +Z face (caller pushes/rotates to face any cardinal direction). */
  windowRow(count, winW, winH, spanW, yCenter, zFace, frameCol = '#34363a', glassCol = '#3d5266', depth = 0.08) {
    const step = spanW / count;
    for (let i = 0; i < count; i++) {
      const wx = -spanW * 0.5 + step * (i + 0.5);
      this.box(winW + 0.14, winH + 0.14, depth, wx, yCenter, zFace, frameCol);
      this.box(winW, winH, depth + 0.02, wx, yCenter, zFace + 0.015, glassCol, 'glass');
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

    addBucket(this.opaque, materials.opaque, true, true, 'opaque');
    addBucket(this.metal, materials.metal, true, true, 'metal');
    addBucket(this.glass, materials.glass, false, false, 'glass');
    addBucket(this.glow, materials.glow, false, false, 'glow');
    addBucket(this.sign, materials.sign, false, false, 'sign');

    return { group, shadowCasters, drawCalls };
  }
}

// ---------------------------------------------------------------------------
// Main Exported Class
// ---------------------------------------------------------------------------
export class ReiheishiCorridorHeroes {
  constructor(scene, terrain, cityManager, meta = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.cityManager = cityManager;
    this.meta = meta;

    this.group = new THREE.Group();
    this.group.name = 'ReiheishiCorridorHeroes';
    this.scene.add(this.group);

    this.totalDrawCalls = 0;
    this._cullEntries = [];

    // Register mutually-exclusive custom hero IDs (keep footprint colliders active)
    this.cityManager?.registerCustomHeroIds?.(REIHEISHI_CORRIDOR_HERO_IDS, {
      keepFootprintCollider: true,
    });

    // Shared CanvasAtlas for all signage, posters, emblems, awnings, noren curtains
    this.signAtlas = new CanvasAtlas(2048, 4, true);
    this.signs = this._registerAllSigns();

    const signMat = this.signAtlas.build({
      roughness: 0.55,
      metalness: 0.04,
      emissive: 0xffffff,
      useEmissiveMap: true,
      emissiveIntensity: 0.06,
      side: THREE.DoubleSide,
    });

    this.materials = {
      opaque: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.80,
        metalness: 0.04,
      }),
      metal: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.30,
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

    // Build 3 district subgroups for clean distance culling at 440m
    this.yorozuchoGroup = this._buildYorozuchoTonoGion();
    this.honchoOomachiGroup = this._buildHonchoOomachi();
    this.daishiSouthGroup = this._buildDaishiSouth();
  }

  _groundY(x, z) {
    return this.terrain && typeof this.terrain.getHeightAt === 'function'
      ? this.terrain.getHeightAt(x, z)
      : 0;
  }

  _registerAllSigns() {
    const a = this.signAtlas;
    return {
      // Yorozucho / Tono / Gion
      rionetMain: a.add(drawSignCanvas('#1c79c7', '#ffffff', 'リオネットセンター佐野', 'FAX 0283-24-3122  9:00-18:00', { w: 512, h: 140 }), '#1c79c7'),
      rionetRed: a.add(drawSignCanvas('#c82824', '#ffffff', '補聴器', null, { w: 256, h: 112, border: '#ffffff' }), '#c82824'),
      osakayaBoard: a.add(drawOsakayaSignCanvas(), '#18191c'),
      osakayaPoster: a.add(drawVerticalSignCanvas('#f3efe4', '#221d18', ['天明最中', '佐野名物'], { w: 128, h: 320, serif: true, border: '#8c7a5b' }), '#f3efe4'),
      osakayaParking: a.add(drawOsakayaParkingCanvas(), '#f2eee4'),
      ashikagaPylon: a.add(drawVerticalSignCanvas('#1c69b8', '#ffffff', ['足利銀行'], { w: 128, h: 512, bottomMark: 'wing' }), '#1c69b8'),
      ashikagaAtm: a.add(drawAshikagaFasciaCanvas(), '#f4f6f8'),
      ashikagaSlow: a.add(drawSignCanvas('#f2c822', '#1d2432', '最 徐 行', null, { w: 384, h: 72 }), '#f2c822'),
      gunmaPylon: a.add(drawVerticalSignCanvas('#009f7f', '#ffffff', ['群馬銀行'], { w: 128, h: 512, topBand: '#163834', topText: 'GB', topBandFrac: 0.16 }), '#009f7f'),
      tosekiSign: a.add(drawSignCanvas('#edeae4', '#2c221d', '佐野東石美術館', '東京石灰工業株式会社', { w: 512, h: 128, serif: true }), '#edeae4'),
      tosekiClock: a.add(drawClockFaceCanvas(), '#f8f4ea'),
      nakadaSign: a.add(drawSignCanvas('#c8cbcf', '#b82822', 'ナ カ ダ', 'BAKERY NAKADA', { w: 384, h: 108 }), '#c8cbcf'),
      nakadaBanner: a.add(drawVerticalSignCanvas('#b82c24', '#fff5d8', ['桜あんぱん'], { w: 112, h: 384 }), '#b82c24'),
      shiseidoPosters: a.add(drawShiseidoPostersCanvas(), '#2a2a2d'),
      shiseidoFascia: a.add(drawSignCanvas('#6f5850', '#f5f0e6', '至誠堂書店', null, { w: 384, h: 96, serif: true }), '#6f5850'),
      yamaguchiSign: a.add(drawSignCanvas('#9ab9c5', '#1d3240', '山口果実店', null, { w: 384, h: 96, serif: true }), '#9ab9c5'),
      inariTablet: a.add(drawVerticalSignCanvas('#d4d5cf', '#2b2d2f', ['地久稲荷'], { w: 96, h: 256, serif: true }), '#d4d5cf'),
      jisateiSign: a.add(drawSignCanvas('#2d251e', '#f3dfb0', '味菜亭', 'JISATEI', { w: 384, h: 108, border: '#b89448', serif: true }), '#2d251e'),
      shibataSign: a.add(drawSignCanvas('#eff0ee', '#c85a2b', '柴田みのる美容室', null, { w: 448, h: 96 }), '#eff0ee'),
      yamadayaSign: a.add(drawSignCanvas('#8a8d91', '#222224', '山田屋酒店', null, { w: 384, h: 96, serif: true }), '#8a8d91'),
      yamadayaBlade: a.add(drawVerticalSignCanvas('#f2f1eb', '#1e3858', ['山田屋酒店', '清酒松竹梅'], { w: 128, h: 420, serif: true, border: '#999999' }), '#f2f1eb'),
      saltSign: a.add(drawSignCanvas('#1d1e20', '#ffffff', '塩', null, { w: 128, h: 128, titleSize: 84, border: '#ffffff' }), '#1d1e20'),
      yashikaaSign: a.add(drawSignCanvas('#f2efe8', '#3c241d', '男子服・婦人服', 'ヤシカア', { w: 384, h: 108 }), '#f2efe8'),
      kyoyaSign: a.add(drawSignCanvas('#302b2a', '#ffe67a', 'おもちゃの京屋', 'TOYS KYOYA', { w: 384, h: 108 }), '#302b2a'),
      obanaPylon: a.add(drawVerticalSignCanvas('#f4f6f7', '#1a6856', ['スーパーオバナ'], { w: 128, h: 448, border: '#1a6856' }), '#f4f6f7'),
      qualierSign: a.add(drawSignCanvas('#1d6ab0', '#ffffff', '進学塾 QUALIER', null, { w: 384, h: 108 }), '#1d6ab0'),
      qualierBlade: a.add(drawVerticalSignCanvas('#1d6ab0', '#ffffff', ['QUALIER', '進学塾'], { w: 112, h: 384 }), '#1d6ab0'),

      // Honcho / Oomachi
      shinkinPylon: a.add(drawVerticalSignCanvas('#f4f6f8', '#1458a8', ['佐野信用金庫', 'ATM 365日'], { w: 128, h: 512, topBand: '#1458a8', topText: 'P→', topBandFrac: 0.14 }), '#f4f6f8'),
      shinkinBoard: a.add(drawSignCanvas('#f4f6f8', '#1b3e70', '住宅ローン 0.85%  自動車 0.80%', 'さのしんきん 本店営業部', { w: 512, h: 128, border: '#1458a8' }), '#f4f6f8'),
      shinkinDoor: a.add(drawSignCanvas('#1d2025', '#9ee8df', '佐野信用金庫 本店', null, { w: 448, h: 84 }), '#1d2025'),
      norenWhite: a.add(drawNorenCanvas('#f2efe8', '#24201c', 10, '小沼呉服店小沼', false), '#f2efe8'),
      cherryAwning: a.add(drawStripedAwningCanvas('#1a6e4c', '#0e4830', 10), '#1a6e4c'),
      cherryBlade: a.add(drawVerticalSignCanvas('#f3efe4', '#8e3824', ['チェリー', 'ケーキの店'], { w: 128, h: 448, border: '#1a6e4c' }), '#f3efe4'),
      donguriSign: a.add(drawDonguriSignCanvas(), '#1e5aa8'),
      donguriFascia: a.add(drawSignCanvas('#4e4c4a', '#f7f2e8', 'Café どんぐり', null, { w: 384, h: 96, serif: true }), '#4e4c4a'),
      tochigiSign: a.add(drawVerticalSignCanvas('#2462a8', '#ffffff', ['栃木情報センター'], { w: 112, h: 448 }), '#2462a8'),
      araiyaBill: a.add(drawVerticalSignCanvas('#1c1816', '#f7f2e4', ['味噌まんじゅう', '新井屋↑300M'], { w: 128, h: 448, border: '#c8a24a', serif: true }), '#1c1816'),
      akasakaFascia: a.add(drawSignCanvas('#1f6c53', '#f7f4eb', 'アカサカ釣具', 'FISHING TACKLE AKASAKA', { w: 512, h: 112 }), '#1f6c53'),
      daiwaPole: a.add(drawVerticalSignCanvas('#f2c822', '#1c1c1c', ['DAIWA'], { w: 96, h: 320 }), '#f2c822'),
      shimanoPole: a.add(drawVerticalSignCanvas('#1b5fb8', '#ffffff', ['SHIMANO'], { w: 96, h: 320 }), '#1b5fb8'),
      hosokawaSign: a.add(drawSignCanvas('#35312f', '#e2be58', '細川金物店', '細川建築板金', { w: 448, h: 128, serif: true }), '#35312f'),
      toexSign: a.add(drawVerticalSignCanvas('#1d7850', '#ffffff', ['TOEX'], { w: 96, h: 288 }), '#1d7850'),
      ykkSign: a.add(drawVerticalSignCanvas('#1862b0', '#ffffff', ['YKKap'], { w: 96, h: 288 }), '#1862b0'),
      kamedaGold: a.add(drawKamedaGoldSignCanvas(), '#2e241e'),
      kamedaFascia: a.add(drawSignCanvas('#f4f2ec', '#1a1816', '（株）亀田商店', '創業1772年・紙専門店', { w: 512, h: 112, serif: true }), '#f4f2ec'),
      sevenFascia: a.add(drawSevenElevenFasciaCanvas(), '#f6f5f0'),
      librarySign: a.add(drawSignCanvas('#c9a28d', '#2b2420', '佐野市立図書館', 'SANO CITY LIBRARY', { w: 448, h: 112 }), '#c9a28d'),
      ikuseikanSign: a.add(drawSignCanvas('#eef0f2', '#5b372c', '育成館幼稚園', '妙音寺学園', { w: 384, h: 96 }), '#eef0f2'),
      myoonjiSteleL: a.add(drawVerticalSignCanvas('#b8bab4', '#2c2e2a', ['南無妙法蓮華経'], { w: 96, h: 384, serif: true }), '#b8bab4'),
      myoonjiSteleR: a.add(drawVerticalSignCanvas('#b8bab4', '#2c2e2a', ['天満山'], { w: 96, h: 320, serif: true }), '#b8bab4'),
      kakuniNoren: a.add(drawNorenCanvas('#2d3e52', '#f2efe8', 5, 'カクニ蔵', false), '#2d3e52'),

      // Daishi South / Tenmyo
      daishianSign: a.add(drawSignCanvas('#f0b624', '#1d1c1a', '佐野ラーメン', '手打ち 大師庵', { w: 512, h: 176, border: '#b82a20' }), '#f0b624'),
      daishianYellow: a.add(drawSignCanvas('#f5d028', '#1d1c1a', '佐野ラーメン', null, { w: 384, h: 112, border: '#b82a20' }), '#f5d028'),
      daishianPark: a.add(drawVerticalSignCanvas('#f0c824', '#1c1c1c', ['有料駐車場'], { w: 112, h: 320 }), '#f0c824'),
      kannonjiPost: a.add(drawVerticalSignCanvas('#d8d8d2', '#26282a', ['観音寺'], { w: 96, h: 256, serif: true }), '#d8d8d2'),
      jusanyaFascia: a.add(drawJusanyaSignCanvas(), '#ede8dc'),
      jusanyaFlag: a.add(drawVerticalSignCanvas('#b82420', '#fff7e8', ['いちご大福'], { w: 112, h: 360, serif: true }), '#b82420'),
      higiriPlaque: a.add(drawSignCanvas('#a65c36', '#1e1612', '日限地蔵尊', null, { w: 384, h: 128, serif: true, border: '#382218' }), '#a65c36'),
      higiriFlag: a.add(drawVerticalSignCanvas('#c82824', '#ffffff', ['日限地蔵尊'], { w: 96, h: 320, serif: true }), '#c82824'),
      raSignL: a.add(drawRaSignCanvas(false), '#f8d218'),
      raSignR: a.add(drawRaSignCanvas(true), '#f8d218'),
      raNoren: a.add(drawNorenCanvas('#a8241e', '#f8d218', 4, 'ラーRa', false), '#a8241e'),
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
      cullDist: 440,
      shadowDist: 170,
      shadowsOn: true,
    });
    return result.group;
  }

  // -------------------------------------------------------------------------
  // Subgroup 1: 万町・殿町通り・ギオン小路・三日月通り・あいさつ通り
  // -------------------------------------------------------------------------
  _buildYorozuchoTonoGion() {
    const b = new SubgroupBatchBuilder('YorozuchoTonoGionHeroes', this.signAtlas);
    const s = this.signs;
    const skirt = -0.45;

    // 1. Twin Curved Perforated-Metal Wing-Arch Gateway Pillars (ギオン小路, t051001.jpg)
    for (const px of [-171.0, -163.4]) {
      const py = this._groundY(px, 301.2);
      b.push(px, py, 301.2, px < -167 ? 0 : Math.PI);
      // Tapered charcoal concrete/metal plinth base
      b.box(0.62, 1.35, 0.62, 0, 0.52, 0, '#44484d');
      b.box(0.50, 0.16, 0.50, 0, 1.24, 0, '#5a6066', 'metal');
      // Slender dark steel post
      b.box(0.22, 3.65, 0.22, 0, 3.05, 0, '#32363a', 'metal');
      // Collar bracket
      b.box(0.42, 0.26, 0.42, 0, 4.78, 0, '#b4b9be', 'metal');
      // Flared upward-curving perforated metallic wing (facing inward over brick alley)
      b.box(1.55, 0.08, 0.92, 0.65, 5.22, 0, '#c8ced4', 'metal', 0, 0, 0.34);
      b.box(1.25, 0.08, 0.72, 1.15, 5.72, 0, '#aeb5bc', 'metal', 0, 0, 0.52);
      // Subtle warm uplight lens under wing
      b.box(0.32, 0.08, 0.32, 0.18, 4.92, 0, '#fff2c8', 'glow');
      b.pop();
    }

    // 2. id=2469 リオネットセンター佐野 補聴器 (-176.84, 285.28, t051001.jpg)
    {
      const cx = -176.84, cz = 285.28, w = 9.5, d = 10.4, h = 6.9;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#dadbd8');
      b.box(w + 0.18, 0.28, d + 0.18, 0, h + 0.12, 0, '#62666b');
      // Cobalt blue fascia sign facing south (+Z) & east (+X)
      b.signQuad(7.6, 1.18, 0, 3.65, d * 0.5 + 0.12, s.rionetMain);
      b.signQuad(7.0, 1.18, w * 0.5 + 0.12, 3.65, 0, s.rionetMain, Math.PI * 0.5);
      // Bold red 補聴器 corner projecting sign
      b.box(0.18, 0.96, 1.65, w * 0.5 + 0.45, 3.55, d * 0.5 - 0.1, '#c82824');
      b.signDouble(1.6, 0.88, w * 0.5 + 0.46, 3.55, d * 0.5 - 0.1, s.rionetRed, Math.PI * 0.5);
      // 1F storefront glazing & 2F dark-framed sliding windows
      b.windowRow(1, 7.2, 2.5, 7.8, 1.4, d * 0.5 + 0.04, '#2e3135', '#2c3d4c');
      b.windowRow(2, 3.1, 1.45, 7.8, 5.2, d * 0.5 + 0.04, '#2e3135', '#3d5164');
      b.windowRow(2, 2.8, 1.45, 7.2, 5.2, -d * 0.5 - 0.04, '#2e3135', '#3d5164');
      b.pop();
    }

    // 3. id=721 佐野御菓子司 大坂屋本店 (-317.76, 314.31, t051101.jpg!)
    {
      const cx = -317.76, cz = 314.31, w = 10.6, d = 16.5, h = 7.6;
      const y = this._groundY(cx, cz);
      // Faces NORTH (-Z) directly onto 例幣使街道!
      b.push(cx, y, cz, Math.PI);
      // Main dark timber 2F machiya body (slightly lifted so grain reads in north shadow)
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#3a332d');
      // Subtle vertical dark 千本格子 ribs across 2F front
      for (let i = -14; i <= 14; i++) {
        b.box(0.08, 2.85, 0.09, i * 0.34, 5.65, d * 0.5 + 0.06, '#4d433b');
      }
      // Heavy smoked いぶし瓦 gabled roof
      b.gableRoof(w, d, 2.25, h, 0, 0, '#44484e', 0.72, true, '#3a332d');
      // Projecting 1.15m lower tiled 下屋 eave over storefront
      b.geyaEave(w + 0.5, 1.25, 0.78, 4.15, d * 0.5, '#46494f', '#2b2520', true);
      // Crisp white plaster frieze right beneath 1F eave soffit with downlights
      b.box(w, 0.62, 0.14, 0, 3.25, d * 0.5 + 0.04, '#e6e4dc');
      for (let i = -3; i <= 3; i++) {
        b.cyl(0.09, 0.09, 0.05, 8, i * 1.35, 3.12, d * 0.5 + 0.52, '#fff0c8', 'glow');
      }
      // Iconic curved-top black lacquer & gold signboard mounted above 下屋 ridge
      b.box(5.6, 2.05, 0.24, 0, 4.95, d * 0.5 + 0.56, '#1e2024', 'opaque', -0.14);
      b.cyl(2.8, 2.8, 0.24, 16, 0, 5.82, d * 0.5 + 0.44, '#1e2024', 'opaque', Math.PI * 0.5 - 0.14, 0, 0, 0, Math.PI);
      b.signQuad(5.2, 1.95, 0, 5.0, d * 0.5 + 0.70, s.osakayaBoard, 0, -0.14);
      // Light stone threshold step apron matching t051101.jpg
      b.box(w - 0.2, 0.14, 1.1, 0, 0.07, d * 0.5 + 0.55, '#a8a49c');
      // Warm charcoal-granite 1F flanking piers (not pure black!)
      for (const px of [-w * 0.5 + 0.35, -2.35, 2.35, w * 0.5 - 0.35]) {
        b.box(0.55, 2.95, 0.28, px, 1.48, d * 0.5 + 0.08, '#5a5550');
      }
      // Reflective dark-teal storefront glass panes so north shadow never crushes black
      b.box(w - 1.2, 2.75, 0.10, 0, 1.38, d * 0.5 + 0.04, '#3e5964', 'glass');
      // Subtle warm interior display band behind glass so doorway has depth
      b.box(w - 1.6, 0.85, 0.06, 0, 1.55, d * 0.5 + 0.06, '#5c5246');
      // Warm medium-brown wooden lattice sliding glass door frames (#5c402c)
      b.box(w - 1.0, 0.16, 0.16, 0, 2.72, d * 0.5 + 0.09, '#5c402c');
      b.box(w - 1.0, 0.18, 0.16, 0, 0.12, d * 0.5 + 0.09, '#5c402c');
      b.box(w - 1.0, 0.10, 0.14, 0, 1.08, d * 0.5 + 0.09, '#5c402c');
      for (const lx of [-2.0, -1.35, -0.7, 0, 0.7, 1.35, 2.0]) {
        b.box(0.09, 2.72, 0.15, lx, 1.38, d * 0.5 + 0.09, '#5c402c');
      }
      // Fine decorative horizontal lattice bars on center sliding door panel
      for (const ly of [0.52, 0.78, 1.65, 2.02, 2.38]) {
        b.box(1.42, 0.045, 0.14, 0, ly, d * 0.5 + 0.10, '#6e4e36');
      }
      // Crisp white vertical calligraphy posters ('佐野名物 天明最中') on storefront glass
      b.signQuad(0.76, 1.82, -3.25, 1.52, d * 0.5 + 0.14, s.osakayaPoster);
      b.signQuad(0.76, 1.82, 3.25, 1.52, d * 0.5 + 0.14, s.osakayaPoster);
      // Right-corner (west / far corner when looking West!) '大坂屋 P↖ この先左折' stand sign
      b.box(0.78, 1.06, 0.16, w * 0.5 - 1.05, 0.54, d * 0.5 + 0.92, '#dcd8cf');
      b.signQuad(0.74, 0.98, w * 0.5 - 1.05, 0.56, d * 0.5 + 1.02, s.osakayaParking);
      b.pop();
    }

    // 4. id=45 足利銀行 佐野支店 (-325.22, 268.74, t051101.jpg & t051102.jpg!)
    {
      const cx = -325.22, cz = 268.74, w = 24.5, d = 18.0, h = 8.8;
      const y = this._groundY(cx, cz);
      // Faces SOUTH (+Z) toward 大坂屋本店 across 例幣使街道!
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, -3.0, '#eceef0');
      b.box(w + 0.25, 0.35, d + 0.25, 0, h + 0.16, -3.0, '#b5b8bc');
      // 12 tall narrow recessed bronze-tinted 2F windows framed by crisp white precast piers
      const numWins = 12;
      const winSpan = w - 2.0;
      const winStep = winSpan / numWins;
      for (let i = 0; i <= numWins; i++) {
        const fx = -winSpan * 0.5 + i * winStep;
        b.box(0.32, 3.35, 0.52, fx, 6.25, d * 0.5 - 2.95, '#f2f4f6');
      }
      b.windowRow(numWins, winStep - 0.38, 2.9, winSpan, 6.25, d * 0.5 - 3.05, '#3c3a35', '#524e45', 0.14);
      // Horizontal crisp white fascia bands above & below 2F windows
      b.box(w + 0.35, 0.72, 0.55, 0, 8.25, d * 0.5 - 2.9, '#f0f2f5');
      b.box(w + 0.35, 0.85, 0.55, 0, 4.35, d * 0.5 - 2.9, '#e7eaee');
      // 1F recessed plate-glass banking hall
      b.box(w - 6.5, 3.45, 0.16, -0.5, 1.72, d * 0.5 - 3.25, '#3b4a56', 'glass');
      // Brushed-silver entrance canopy
      b.box(6.4, 0.42, 2.35, -0.8, 3.45, d * 0.5 - 1.9, '#9ba2a8', 'metal');
      // Trimmed round boxwood shrubs flanking entrance
      for (const sx of [-5.2, -3.8, 3.2, 4.6, 6.0]) {
        b.sphere(0.55, 8, 6, sx, 0.52, d * 0.5 - 1.4, '#365830', 'opaque', 1.1, 0.75, 1.0);
      }
      // West 1F ATM annex + sharp white 足利銀行 fascia + silver-framed glass entrance
      b.box(6.2, 4.1, 6.0, -w * 0.5 + 3.1, 1.9, d * 0.5 + 0.4, '#eceef0');
      b.box(6.3, 0.16, 6.1, -w * 0.5 + 3.1, 4.02, d * 0.5 + 0.4, '#c4cad0', 'metal');
      b.signQuad(5.2, 1.04, -w * 0.5 + 3.1, 3.42, d * 0.5 + 3.48, s.ashikagaAtm);
      b.box(5.0, 0.18, 0.55, -w * 0.5 + 3.1, 2.52, d * 0.5 + 3.68, '#b8c0c8', 'metal');
      b.box(4.6, 2.45, 0.14, -w * 0.5 + 3.1, 1.24, d * 0.5 + 3.43, '#3c5264', 'glass');
      // Silver aluminum mullions framing ATM glass doors
      for (const mx of [-w * 0.5 + 0.85, -w * 0.5 + 2.35, -w * 0.5 + 3.85, -w * 0.5 + 5.35]) {
        b.box(0.08, 2.48, 0.18, mx, 1.24, d * 0.5 + 3.46, '#c8ced4', 'metal');
      }
      b.box(4.65, 0.08, 0.18, -w * 0.5 + 3.1, 2.42, d * 0.5 + 3.46, '#c8ced4', 'metal');
      // Arched translucent bicycle shelter with slender posts
      b.cyl(1.35, 1.35, 4.2, 10, -w * 0.5 - 0.9, 2.25, d * 0.5 + 2.6, '#b8c8d4', 'glass', 0, 0, Math.PI * 0.5, 0, Math.PI);
      for (const pz of [d * 0.5 + 1.0, d * 0.5 + 2.6, d * 0.5 + 4.2]) {
        b.cyl(0.04, 0.04, 2.25, 6, -w * 0.5 - 0.9, 1.12, pz, '#9aa2aa', 'metal');
      }
      // East drive-through portal with bright yellow 最徐行 clearance bar
      b.box(4.8, 3.2, 1.2, w * 0.5 - 2.6, 1.6, d * 0.5 - 3.0, '#1f2326');
      b.box(4.9, 0.48, 0.22, w * 0.5 - 2.6, 3.28, d * 0.5 - 2.35, '#f2c822');
      b.signQuad(4.4, 0.46, w * 0.5 - 2.6, 3.28, d * 0.5 - 2.22, s.ashikagaSlow);
      // Tall royal-blue vertical 足利銀行 pylon sign at street edge — oriented E/W perpendicular to road!
      // Both East (+X) and West (-X) faces offset cleanly outside 0.42m box chassis so kanji+wing read forward on both sides.
      const pylonX = -w * 0.5 + 1.2;
      const pylonZ = d * 0.5 + 7.2;
      b.cyl(0.14, 0.16, 9.4, 8, pylonX, 4.6, pylonZ, '#626870', 'metal');
      b.box(0.42, 6.2, 1.55, pylonX, 6.8, pylonZ, '#1c69b8');
      b.signQuad(1.48, 6.0, pylonX + 0.23, 6.8, pylonZ, s.ashikagaPylon, Math.PI * 0.5);
      b.signQuad(1.48, 6.0, pylonX - 0.23, 6.8, pylonZ, s.ashikagaPylon, -Math.PI * 0.5);
      b.pop();
    }

    // 5. id=67 群馬銀行 佐野支店 (-153.50, 278.03, gunma_bank_sano.jpg!)
    {
      const cx = -153.50, cz = 278.03, w = 18.8, d = 24.0, h = 9.2;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, -2.0, '#e6e7e4');
      // 4 deep structural bay piers on south facade
      for (const px of [-8.8, -3.0, 3.0, 8.8]) {
        b.box(1.25, h, 0.95, px, h * 0.5, d * 0.5 - 1.7, '#eceee9');
      }
      // Warm taupe-grey horizontal spandrel band between 1F & 2F
      b.box(w - 0.6, 1.55, 0.45, 0, 4.95, d * 0.5 - 1.9, '#9a968b');
      // Tall 1F & 2F tinted glass bays with interior blinds look
      b.windowRow(3, 4.6, 3.1, 16.8, 7.2, d * 0.5 - 2.02, '#5a5a58', '#68767e', 0.14);
      b.windowRow(3, 4.6, 3.7, 16.8, 2.1, d * 0.5 - 2.02, '#5a5a58', '#58666e', 0.14);
      // Bronze-grey cantilevered entrance canopy
      b.box(5.6, 0.45, 2.25, -0.5, 3.55, d * 0.5 - 0.9, '#6a645d');
      // White corrugated curved bike/bulletin shelter on right front plaza
      b.cyl(1.15, 1.15, 5.2, 10, 5.6, 2.15, d * 0.5 + 0.6, '#d8dadc', 'opaque', 0, 0, Math.PI * 0.5, 0, Math.PI);
      // Tall emerald-teal vertical GB 群馬銀行 pylon sign
      b.cyl(0.14, 0.16, 10.2, 8, 7.8, 5.0, d * 0.5 + 3.4, '#8c9094', 'metal');
      b.box(1.38, 5.8, 0.42, 7.8, 6.7, d * 0.5 + 3.4, '#009f7f');
      b.signDouble(1.34, 5.6, 7.8, 6.7, d * 0.5 + 3.4, s.gunmaPylon, 0);
      // West wall (along ギオン小路) security louver grilles
      for (const lz of [-6.0, -1.0, 4.0]) {
        b.box(0.18, 2.2, 2.4, -w * 0.5 - 0.08, 2.1, lz, '#7e8082', 'metal');
      }
      b.pop();
    }

    // 6. id=409 佐野東石美術館 (-247.87, 280.85, t051006.jpg!)
    {
      const cx = -247.87, cz = 280.85, w = 8.9, d = 24.5, h = 11.4;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#ecebe6');
      b.box(w + 0.25, 0.36, d + 0.25, 0, h + 0.14, 0, '#9a9b99');
      // 1F dark reddish-brown granite rectangular portal frame
      b.box(5.2, 4.4, 0.48, 0, 2.2, d * 0.5 + 0.18, '#5c3329');
      b.box(3.6, 3.2, 0.52, 0, 1.65, d * 0.5 + 0.22, '#2d3740', 'glass');
      b.signQuad(4.8, 0.95, 0, 4.65, d * 0.5 + 0.36, s.tosekiSign);
      // 2F circular gold company crest emblem
      b.cyl(0.68, 0.68, 0.18, 16, 0, 6.25, d * 0.5 + 0.12, '#c89642', 'metal', Math.PI * 0.5);
      // 3F giant square gold-framed wall clock (~2.8 x 2.8m)
      b.box(3.05, 3.05, 0.24, 0, 9.15, d * 0.5 + 0.10, '#b88854', 'metal');
      b.signQuad(2.68, 2.68, 0, 9.15, d * 0.5 + 0.25, s.tosekiClock);
      // Dark bronze-brown mosaic recessed east bay panels
      for (const lz of [-6.0, 2.0, 7.5]) {
        b.box(0.22, 8.8, 3.8, w * 0.5 + 0.04, 6.2, lz, '#6a584c');
        b.windowRow(1, 2.8, 1.6, 3.0, 8.5, 0, '#3a3430', '#404c56', 0.08);
      }
      // Corner stainless bollards
      for (const bx of [-3.6, -1.8, 1.8, 3.6]) {
        b.cyl(0.08, 0.08, 0.85, 8, bx, 0.42, d * 0.5 + 1.0, '#c8ced4', 'metal');
      }
      b.pop();
    }

    // 7. id=462 4Fオレンジ帯ビル (-223.57, 284.26, t051001.jpg & t051006.jpg!)
    {
      const cx = -223.57, cz = 284.26, w = 14.7, d = 15.1, h = 14.6;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      // Blush-pink tile core body
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#dcc0bc');
      // 4 bright orange (#df5b25) curved horizontal spandrel ribbon bands wrapping SW/S/W!
      for (const ry of [4.2, 7.4, 10.6, 13.8]) {
        b.box(w + 0.45, 0.88, d + 0.45, 0, ry, 0, '#df5b25');
        // Continuous dark-tinted panoramic ribbon glazing on 2F–4F
        if (ry < 13.5) {
          b.box(w + 0.22, 2.15, 0.25, 0, ry + 1.6, d * 0.5 + 0.06, '#4a5a6a', 'glass');
          b.box(0.25, 2.15, d + 0.22, -w * 0.5 - 0.06, ry + 1.6, 0, '#4a5a6a', 'glass');
        }
        // Signature rounded SW corner drum accent in orange
        b.cyl(1.4, 1.4, 0.92, 12, -w * 0.5 + 1.0, ry, d * 0.5 - 1.0, '#df5b25');
        // Protruding orange end-tabs on east wall (seen in t051001.jpg & t051006.jpg!)
        b.box(0.55, 0.88, 0.48, w * 0.5 + 0.24, ry, d * 0.5 - 0.65, '#df5b25');
      }
      // East wall grey vertical HVAC louver vent stack
      for (let vy = 2.0; vy <= 12.2; vy += 3.2) {
        b.box(0.18, 2.2, 2.8, w * 0.5 + 0.08, vy, 2.5, '#6a6e72', 'metal');
        b.box(0.18, 2.2, 2.2, w * 0.5 + 0.08, vy, -3.2, '#6a6e72', 'metal');
      }
      // 1F dark salmon piers & cream double doors
      for (const px of [-5.8, -2.0, 2.0, 5.8]) {
        b.box(1.1, 3.8, 0.6, px, 1.9, d * 0.5 + 0.08, '#9c625b');
      }
      b.box(2.4, 2.8, 0.14, 0, 1.4, d * 0.5 + 0.1, '#e8e3be');
      // Rooftop curved tubular steel parapet railing
      b.box(w - 0.6, 0.1, 0.1, 0, h + 0.95, d * 0.5 - 0.3, '#c8ced4', 'metal');
      b.box(0.1, 0.1, d - 0.6, -w * 0.5 + 0.3, h + 0.95, 0, '#c8ced4', 'metal');
      b.pop();
    }

    // 8. id=491 ナカダのパン 本店 (-189.95, 324.02, t05906.jpg)
    {
      const cx = -189.95, cz = 324.02, w = 9.0, d = 24.0, h = 7.0;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#dfd8ca');
      // Blue plinth band along street corner
      b.box(w + 0.14, 0.65, d + 0.14, 0, 0.32, 0, '#1e4b8f');
      // NE rounded showcase corner
      b.cyl(1.6, 1.6, 3.6, 12, w * 0.5 - 1.1, 1.8, -d * 0.5 + 1.1, '#dfd8ca');
      b.cyl(1.64, 1.64, 2.1, 12, w * 0.5 - 1.1, 1.85, -d * 0.5 + 1.1, '#4c5e6c', 'glass');
      // Flat silver fascia canopy along east wall (三日月通り)
      b.box(0.95, 0.72, d - 2.0, w * 0.5 + 0.38, 3.55, 0, '#c8cbcf', 'metal');
      b.signQuad(5.2, 0.68, w * 0.5 + 0.88, 3.55, -5.0, s.nakadaSign, Math.PI * 0.5);
      // Blue roller shutters + 2F glazed ribbon extension
      b.box(0.18, 2.8, 7.2, w * 0.5 + 0.08, 1.55, -4.2, '#2a4f8a');
      b.box(0.18, 1.65, d - 4.0, w * 0.5 + 0.12, 5.2, 0, '#44586a', 'glass');
      // Red vertical banner sign 桜あんぱん
      b.box(0.16, 3.2, 0.92, w * 0.5 + 1.05, 4.9, -d * 0.5 + 3.2, '#b82c24');
      b.signDouble(0.88, 3.1, w * 0.5 + 1.06, 4.9, -d * 0.5 + 3.2, s.nakadaBanner, Math.PI * 0.5);
      b.pop();
    }

    // 9. id=1949 至誠堂書店 (-224.95, 271.13, t051009.jpg!)
    {
      const cx = -224.95, cz = 271.13, w = 11.9, d = 9.7, h = 7.1;
      const y = this._groundY(cx, cz);
      // Faces WEST (-X) onto 殿町通り!
      b.push(cx, y, cz, -Math.PI * 0.5);
      b.box(d, h - skirt, w, 0, (h + skirt) * 0.5, 0, '#9d7e76');
      // Light-grey grooved corner pier
      b.box(1.5, h, 0.42, -d * 0.5 + 0.75, h * 0.5, w * 0.5 + 0.08, '#d8d5ce');
      // Wide poster-filled display window
      b.signQuad(6.2, 2.95, 0.9, 1.85, w * 0.5 + 0.12, s.shiseidoPosters);
      b.signQuad(5.2, 0.92, 0.8, 3.9, w * 0.5 + 0.18, s.shiseidoFascia);
      // 2F windows
      b.windowRow(3, 1.8, 1.35, 7.6, 5.55, w * 0.5 + 0.06, '#443a35', '#3e5262');
      // Small metal rain hood canopy
      b.box(2.4, 0.18, 0.95, -2.5, 3.15, w * 0.5 + 0.48, '#55585c', 'metal');
      b.pop();
    }

    // 10. id=799 山口果実店 (-231.51, 324.20, t051006.jpg & t051013.jpg!)
    {
      const cx = -231.51, cz = 324.20, w = 7.2, d = 22.0, h = 7.0;
      const y = this._groundY(cx, cz);
      // Faces NORTH (-Z) directly onto 例幣使街道!
      b.push(cx, y, cz, Math.PI);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#b4cdd6');
      // Front-facing sky-blue gable pediment with horizontal pale stripe look
      b.gableRoof(w, d, 2.45, h, 0, 0, '#4d4c49', 0.35, false, '#b4cdd6');
      // Iconic GIANT 3D glossy red apple emblem centered in upper sky-blue gable!
      b.sphere(0.72, 14, 12, 0, h + 1.05, d * 0.5 + 0.18, '#b82d26', 'opaque', 1.05, 0.98, 0.42);
      b.box(0.08, 0.38, 0.08, 0.04, h + 1.78, d * 0.5 + 0.18, '#4a321d', 'opaque', 0, 0, -0.2);
      b.sphere(0.24, 8, 6, 0.22, h + 1.75, d * 0.5 + 0.2, '#3d7d38', 'opaque', 1.4, 0.55, 0.35);
      // Horizontal wide bank of 2F multi-pane sliding sash windows
      b.windowRow(4, 1.38, 1.62, 6.2, 5.4, d * 0.5 + 0.08, '#d4d8dc', '#4c5e6c');
      // Signage & light-blue curved awning
      b.signQuad(5.2, 0.86, 0, 3.85, d * 0.5 + 0.12, s.yamaguchiSign);
      b.cyl(0.68, 0.68, w - 0.3, 8, 0, 2.85, d * 0.5 + 0.32, '#86aebc', 'opaque', 0, 0, Math.PI * 0.5, 0, Math.PI * 0.5);
      b.box(w - 0.8, 2.45, 0.12, 0, 1.25, d * 0.5 + 0.06, '#2a3640', 'glass');
      b.pop();
    }

    // 11. id=4338 正一位 地久稲荷神社 (-182.80, 258.85, t051003.jpg!)
    {
      const cx = -182.80, cz = 258.85;
      const y = this._groundY(cx, cz);
      // Faces EAST (+X) onto brick-paved ギオン小路!
      b.push(cx, y, cz, Math.PI * 0.5);
      // Granite base & gravel court
      b.box(7.2, 0.55, 8.5, 0, 0.12, 0, '#969894');
      // Compact dark-brown timber shrine hall
      b.box(4.8, 3.2, 4.2, 0, 1.95, -1.6, '#5f4736');
      b.gableRoof(5.4, 5.0, 2.1, 3.55, 0, -1.6, '#45494e', 0.65, true, '#4c382a');
      // Gold ridge finial caps
      b.box(0.28, 0.32, 0.28, -3.2, 5.75, -1.6, '#c8a64c', 'metal');
      b.box(0.28, 0.32, 0.28, 3.2, 5.75, -1.6, '#c8a64c', 'metal');
      // Offering box & white bell rope
      b.box(1.4, 0.72, 0.65, 0, 0.76, 0.65, '#463224');
      b.cyl(0.06, 0.06, 2.0, 6, 0, 2.25, 0.62, '#ebe8e0');
      // Light-grey rough-dressed granite 神明鳥居 (matches t051003.jpg!)
      for (const tx of [-1.45, 1.45]) {
        b.box(0.48, 0.42, 0.48, tx, 0.55, 3.2, '#b0b2ac');
        b.cyl(0.18, 0.22, 3.55, 10, tx, 2.45, 3.2, '#c8c9c4');
      }
      b.box(4.15, 0.32, 0.36, 0, 4.18, 3.2, '#c8c9c4');
      b.box(3.55, 0.22, 0.24, 0, 3.45, 3.2, '#bebfb9');
      b.signDouble(0.46, 0.78, 0, 3.82, 3.2, s.inariTablet, 0);
      // Granite stone lantern (石燈籠)
      b.cyl(0.24, 0.32, 0.35, 6, 2.2, 0.55, 2.1, '#a4a6a0');
      b.cyl(0.12, 0.14, 1.15, 6, 2.2, 1.25, 2.1, '#b4b6b0');
      b.box(0.48, 0.38, 0.48, 2.2, 1.98, 2.1, '#9e9f99');
      b.cyl(0.08, 0.42, 0.34, 6, 2.2, 2.34, 2.1, '#8c8e88');
      // White curved-pipe guardrails & clipped azalea shrub beds
      b.sphere(0.85, 8, 6, -2.5, 0.65, 2.6, '#486832', 'opaque', 1.4, 0.65, 1.1);
      b.sphere(0.85, 8, 6, 2.5, 0.65, 2.6, '#486832', 'opaque', 1.4, 0.65, 1.1);
      b.box(2.2, 0.08, 0.08, -2.4, 0.92, 4.0, '#f0f2f4', 'metal');
      b.box(2.2, 0.08, 0.08, 2.4, 0.92, 4.0, '#f0f2f4', 'metal');
      b.pop();
    }

    // 12. id=4102 味菜亭 JISATEI (-175.34, 241.22, t051003.jpg!)
    {
      const cx = -175.34, cz = 241.22, w = 9.6, d = 5.8, h = 9.6;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      // 1F warm ochre-cream
      b.box(w, 3.2 - skirt, d, 0, (3.2 + skirt) * 0.5, 0, '#dfbe82');
      // 2F bold deep forest-green (#356e51) projecting box
      b.box(w + 0.35, 3.1, d + 0.35, 0, 4.75, 0.08, '#356e51');
      // 3F pale butter-yellow (#e5d282) recessed gable attic
      b.box(w - 1.6, 2.6, d - 1.1, -0.6, 7.6, -0.35, '#e5d282');
      b.gableRoof(w - 1.4, d - 0.9, 1.85, 8.9, -0.6, -0.35, '#6a655a', 0.45, true, '#e5d282');
      // Terrace railing on 3F roof edge
      b.box(2.2, 0.95, 0.1, 3.3, 6.75, d * 0.5 - 0.2, '#8b5c34');
      b.signQuad(3.4, 0.92, 0, 2.75, d * 0.5 + 0.1, s.jisateiSign);
      b.windowRow(2, 1.35, 1.25, 6.2, 4.85, d * 0.5 + 0.28, '#2d312e', '#3e4f5a');
      b.windowRow(2, 1.35, 1.35, 6.2, 1.55, d * 0.5 + 0.08, '#2d312e', '#3e4f5a');
      b.pop();
    }

    // 13. id=1879 柴田みのる美容室 (-292.98, 282.76, t051104.jpg!)
    {
      const cx = -292.98, cz = 282.76, w = 8.2, d = 15.7, h = 10.6;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#eff0ee');
      // Orange-terracotta recessed balcony soffits on 2F & 3F
      for (const by of [5.4, 8.4]) {
        b.box(5.8, 0.28, 1.15, 0, by + 1.05, d * 0.5 - 0.1, '#c95f2e');
        b.box(5.8, 1.85, 0.15, 0, by, d * 0.5 + 0.02, '#3c4a56', 'glass');
        b.box(5.8, 0.92, 0.12, 0, by - 0.52, d * 0.5 + 0.35, '#e8e9e6');
      }
      b.signQuad(6.2, 0.92, 0, 3.85, d * 0.5 + 0.12, s.shibataSign);
      b.box(3.8, 2.55, 0.14, -1.6, 1.3, d * 0.5 + 0.06, '#d8dad8');
      b.box(2.8, 2.55, 0.14, 2.2, 1.3, d * 0.5 + 0.06, '#384652', 'glass');
      b.box(w - 0.4, 0.1, 0.1, 0, h + 0.95, d * 0.5 - 0.2, '#f0f2f4', 'metal');
      b.pop();
    }

    // 14. id=843 山田屋酒店 (-180.93, 321.44, t05906.jpg)
    {
      const cx = -180.93, cz = 321.44, w = 9.5, d = 22.8, h = 7.0;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, -Math.PI * 0.5);
      b.box(d, h - skirt, w, 0, (h + skirt) * 0.5, 0, '#8a8d91');
      b.signQuad(5.8, 0.95, -5.0, 3.55, w * 0.5 + 0.12, s.yamadayaSign);
      b.windowRow(3, 2.1, 1.45, 9.6, 5.25, w * 0.5 + 0.06, '#2b2d30', '#3d4d5a');
      // Dark wrought-iron balcony railing
      b.box(9.8, 0.85, 0.08, -3.5, 4.75, w * 0.5 + 0.42, '#222428', 'metal');
      // White vertical blade sign & black enamel 塩 sign
      b.signDouble(1.0, 3.4, -0.5, 4.8, w * 0.5 + 0.78, s.yamadayaBlade, Math.PI * 0.5);
      b.signQuad(0.68, 0.68, -9.2, 2.25, w * 0.5 + 0.12, s.saltSign);
      b.box(6.8, 2.55, 0.14, -4.8, 1.3, w * 0.5 + 0.06, '#36444e', 'glass');
      b.pop();
    }

    // 15. id=602 ヤシカア (-202.41, 346.92, t05907.jpg)
    {
      const cx = -202.41, cz = 346.92, w = 10.8, d = 20.5, h = 7.2;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, Math.PI * 0.5);
      b.box(d, h - skirt, w, 0, (h + skirt) * 0.5, 0, '#5f4335');
      // Burgundy cornice band
      b.box(d + 0.25, 0.55, w + 0.25, 0, h - 0.28, 0, '#6c2420');
      // Red-orange glazed brick 1F corner pilasters
      for (const px of [-d * 0.5 + 0.8, d * 0.5 - 0.8]) {
        b.box(1.4, 3.4, 0.38, px, 1.7, w * 0.5 + 0.08, '#9b5038');
      }
      b.windowRow(3, 2.2, 1.38, 10.2, 5.15, w * 0.5 + 0.08, '#38302c', '#3d4c58');
      b.signQuad(6.4, 1.15, 0, 3.55, w * 0.5 + 0.16, s.yashikaaSign);
      b.box(d - 3.2, 0.16, 1.35, 0, 2.85, w * 0.5 + 0.65, '#c8c4b8', 'opaque', 0.22);
      b.box(d - 3.2, 2.45, 0.16, 0, 1.25, w * 0.5 + 0.08, '#8a8e92', 'metal');
      b.pop();
    }

    // 16. id=955 おもちゃの京屋 (-292.86, 314.54, t051103.jpg)
    {
      const cx = -292.86, cz = 314.54, w = 8.4, d = 19.1, h = 6.8;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, Math.PI);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#b7b4ad');
      b.windowRow(3, 1.85, 1.38, 6.6, 5.05, d * 0.5 + 0.08, '#383a3c', '#3e4e5c');
      b.signQuad(5.8, 1.05, 0, 3.55, d * 0.5 + 0.14, s.kyoyaSign);
      // Dark scalloped canvas awning
      b.box(w - 0.3, 0.58, 1.35, 0, 2.82, d * 0.5 + 0.65, '#302b2a', 'opaque', 0.28);
      b.box(w - 1.2, 2.35, 0.12, 0, 1.2, d * 0.5 + 0.06, '#384652', 'glass');
      b.pop();
    }

    // 17. id=106 スーパーオバナ (-93.30, 270.06, t05817.jpg)
    {
      const cx = -93.30, cz = 270.06, w = 12.8, d = 24.0, h = 7.6;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, -4.0, '#dce5e8');
      b.gableRoof(w, d, 2.15, h, 0, -4.0, '#5f605d', 0.45, false, '#dce5e8');
      // Thick pale-mint fascia overhang
      b.box(w + 0.8, 0.72, 1.8, 0, 3.55, d * 0.5 - 3.2, '#cfe0da');
      b.box(w - 1.4, 2.95, 0.16, 0, 1.5, d * 0.5 - 4.0, '#3a4a56', 'glass');
      b.windowRow(3, 1.9, 1.45, 9.2, 5.45, d * 0.5 - 3.92, '#4c5256', '#455a6a');
      // Tall freestanding vertical sign + bright red vending machine
      b.cyl(0.12, 0.14, 7.6, 8, -w * 0.5 + 0.8, 3.7, d * 0.5 + 3.5, '#7c8084', 'metal');
      b.signDouble(1.22, 4.4, -w * 0.5 + 0.8, 5.1, d * 0.5 + 3.5, s.obanaPylon, 0);
      b.box(1.05, 1.85, 0.72, w * 0.5 - 1.2, 0.92, d * 0.5 + 2.8, '#c82c26');
      b.pop();
    }

    // 18. id=1645 進学塾QUALIER (-112.12, 290.56, t05817.jpg)
    {
      const cx = -112.12, cz = 290.56, w = 8.8, d = 13.8, h = 7.4;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#b7a99f');
      b.box(w + 0.2, 0.35, d + 0.2, 0, h + 0.12, 0, '#8f847c');
      b.signQuad(6.2, 1.02, 0, 3.55, d * 0.5 + 0.12, s.qualierSign);
      b.signDouble(0.86, 3.2, w * 0.5 + 0.65, 5.15, d * 0.5 - 1.0, s.qualierBlade, Math.PI * 0.5);
      b.windowRow(2, 2.2, 1.25, 6.2, 5.35, d * 0.5 + 0.08, '#4a4642', '#3c4e5e');
      b.box(4.8, 2.55, 0.14, 0, 1.3, d * 0.5 + 0.06, '#364652', 'glass');
      b.pop();
    }

    return this._registerSubgroup(b.finalize(this.materials), -350, -70, 215, 375);
  }

  // -------------------------------------------------------------------------
  // Subgroup 2: 本町・大町
  // -------------------------------------------------------------------------
  _buildHonchoOomachi() {
    const b = new SubgroupBatchBuilder('HonchoOomachiHeroes', this.signAtlas);
    const s = this.signs;
    const skirt = -0.45;

    // 1. id=60 (+ 5211) 佐野信用金庫 本店 (-411.53, 248.96, Sano_Shinkin_Bank_Head_Office.JPG!)
    {
      const cx = -411.53, cz = 248.96, w = 22.0, d = 31.0, h = 19.0;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      // 5F pale pinkish-grey ceramic mosaic tile tower (#c8bbc0)
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, -2.5, '#c8bbc0');
      // 4 continuous blue-glass ribbon window bands (2F–5F) with crisp white spandrels
      for (const wy of [6.4, 9.8, 13.2, 16.6]) {
        b.box(w + 0.22, 0.26, d + 0.22, 0, wy + 0.92, -2.5, '#f0f2f5');
        b.box(w + 0.22, 0.26, d + 0.22, 0, wy - 0.92, -2.5, '#f0f2f5');
        b.box(w + 0.16, 1.56, d + 0.16, 0, wy, -2.5, '#3b6488', 'glass');
        // Vertical silver mullions along south & west faces
        for (let i = -4; i <= 4; i++) {
          b.box(0.14, 1.62, 0.22, i * 2.3, wy, d * 0.5 - 2.42, '#e4e8ec', 'metal');
        }
        for (let i = -6; i <= 6; i++) {
          b.box(0.22, 1.62, 0.14, -w * 0.5 - 0.08, wy, -2.5 + i * 2.3, '#e4e8ec', 'metal');
        }
      }
      // Signature 2F SE cylindrical rotunda corner wing
      b.cyl(4.4, 4.4, 8.2, 16, w * 0.5 - 1.4, 4.1, d * 0.5 - 2.4, '#c8bbc0');
      b.cyl(4.46, 4.46, 1.55, 16, w * 0.5 - 1.4, 6.2, d * 0.5 - 2.4, '#3b6488', 'glass');
      b.cyl(4.52, 4.52, 0.28, 16, w * 0.5 - 1.4, 7.12, d * 0.5 - 2.4, '#f0f2f5');
      // 1F banking hall podium extending south (absorbs id=5211!)
      b.box(w + 3.2, 4.2 - skirt, 8.2, 1.6, (4.2 + skirt) * 0.5, d * 0.5 + 1.8, '#c8bbc0');
      // Curved dark-charcoal rounded-corner entrance fascia canopy
      b.box(10.8, 0.85, 2.2, 2.8, 3.65, d * 0.5 + 6.4, '#2b2e33');
      b.cyl(1.1, 1.1, 0.85, 12, -2.6, 3.65, d * 0.5 + 6.4, '#2b2e33');
      b.cyl(1.1, 1.1, 0.85, 12, 8.2, 3.65, d * 0.5 + 6.4, '#2b2e33');
      b.signQuad(7.8, 0.68, 2.8, 3.65, d * 0.5 + 7.56, s.shinkinDoor);
      // Recessed automatic sliding glass doors & display window
      b.box(9.8, 3.05, 0.22, 2.8, 1.52, d * 0.5 + 5.95, '#2b3e4e', 'glass');
      // Rooftop mechanical penthouse
      b.box(8.5, 2.8, 7.5, -2.5, h + 1.4, -5.0, '#b4a8ad');
      // Forecourt pylon sign & loan billboard + boxwood planter islands
      b.cyl(0.14, 0.16, 10.6, 8, -w * 0.5 + 0.6, 5.2, d * 0.5 + 10.5, '#7c8288', 'metal');
      b.box(1.52, 6.4, 0.42, -w * 0.5 + 0.6, 6.9, d * 0.5 + 10.5, '#f4f6f8');
      b.signDouble(1.48, 6.2, -w * 0.5 + 0.6, 6.9, d * 0.5 + 10.5, s.shinkinPylon, 0);
      b.signQuad(5.8, 1.45, 7.2, 1.65, d * 0.5 + 9.2, s.shinkinBoard);
      for (const sx of [-4.2, -2.4, 4.8, 6.6]) {
        b.sphere(0.58, 8, 6, sx, 0.48, d * 0.5 + 8.6, '#365a30', 'opaque', 1.3, 0.72, 0.9);
      }
      b.pop();
    }

    // 2. id=232 日本興亜佐野ビル / 損保ジャパン佐野ビル (-576.69, 266.04)
    {
      const cx = -576.69, cz = 266.04, w = 15.0, d = 19.9, h = 19.5;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      // Tallest landmark in 大町: deep brick-red/terracotta (#7d3c36) ceramic tile
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#7d3c36');
      b.box(w + 0.3, 0.48, d + 0.3, 0, h + 0.16, 0, '#5f5b58');
      // 4 upper deeply recessed dark horizontal window bands
      for (const wy of [6.4, 9.8, 13.2, 16.6]) {
        b.box(w - 1.2, 1.62, 0.25, 0, wy, d * 0.5 + 0.04, '#2d3a46', 'glass');
        b.box(w - 1.2, 1.62, 0.25, 0, wy, -d * 0.5 - 0.04, '#2d3a46', 'glass');
        b.box(0.25, 1.62, d - 2.4, w * 0.5 + 0.04, wy, 0, '#2d3a46', 'glass');
        b.box(0.25, 1.62, d - 2.4, -w * 0.5 - 0.04, wy, 0, '#2d3a46', 'glass');
        // Concrete window sills
        b.box(w - 1.0, 0.22, 0.38, 0, wy - 0.88, d * 0.5 + 0.08, '#9a9490');
      }
      // 1F entrance canopy & glass lobby
      b.box(w - 3.0, 3.2, 0.18, 0, 1.6, d * 0.5 + 0.05, '#2b3946', 'glass');
      b.box(6.4, 0.35, 1.65, 0, 3.45, d * 0.5 + 0.8, '#5f5b58');
      // Rooftop mechanical unit + safety rails
      b.box(6.2, 2.5, 5.4, 0, h + 1.25, -2.5, '#686462');
      b.box(w - 0.5, 0.08, 0.08, 0, h + 1.0, d * 0.5 - 0.25, '#c0c4c8', 'metal');
      b.pop();
    }

    // 3. id=5 佐野市立図書館 (-591.61, 199.79, t051204.jpg!)
    {
      const cx = -591.61, cz = 199.79, w = 51.8, d = 38.0, h = 9.8;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      // Warm peach-terracotta horizontal ceramic tile civic library
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#c9a28d');
      b.box(w + 0.35, 0.42, d + 0.35, 0, h + 0.16, 0, '#8c8682');
      // Stepped west reading wing
      b.box(14.5, 12.2 - skirt, 18.0, -w * 0.5 + 7.2, (12.2 + skirt) * 0.5, -5.0, '#c9a28d');
      // Deeply recessed square 2F windows along south facade
      b.windowRow(7, 2.6, 2.2, 34.0, 6.8, d * 0.5 + 0.08, '#5c4b42', '#2f3d48', 0.28);
      // Signature row of slanted triangular slit windows along east wall!
      for (let i = -5; i <= 5; i++) {
        b.box(0.24, 2.35, 0.95, w * 0.5 + 0.06, 6.8, i * 2.8, '#2d3740', 'glass', 0.28, 0, 0);
      }
      // Entrance portico & sign
      b.box(12.0, 4.2, 4.5, -6.0, 2.1, d * 0.5 + 2.2, '#c09882');
      b.signQuad(6.4, 1.15, -6.0, 3.65, d * 0.5 + 4.52, s.librarySign);
      // Signature turquoise-green steel bicycle shelter roof
      b.box(22.0, 0.28, 3.8, -10.0, 2.55, d * 0.5 + 7.2, '#2d8b7d', 'metal');
      for (let px = -19; px <= -1; px += 4.5) {
        b.cyl(0.08, 0.08, 2.6, 6, px, 1.3, d * 0.5 + 7.2, '#2b6c62', 'metal');
      }
      // Low grey stone block perimeter fence
      b.box(w + 2.0, 1.35, 0.42, 0, 0.68, d * 0.5 + 11.2, '#8b8d8a');
      b.pop();
    }

    // 4. id=145 天満山 妙音寺 本堂 (-655.25, 169.87, t051209.jpg!)
    {
      const cx = -655.25, cz = 169.87, w = 18.9, d = 17.5, h = 6.2;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, 1.15, d, 0, 0.55, 0, '#9c9e9a');
      b.box(w - 1.4, h, d - 1.4, 0, 1.1 + h * 0.5, 0, '#d9d0c1');
      // Timber colonnade pilasters
      for (let ix = -3; ix <= 3; ix++) {
        b.cyl(0.24, 0.28, h, 8, ix * 2.4, 1.1 + h * 0.5, d * 0.5 - 0.55, '#4b382c');
      }
      // Grand steep dark-brown kawara-tiled main hall roof
      b.gableRoof(w + 1.8, d + 1.8, 5.4, h + 1.0, 0, 0, '#4a3c35', 1.4, true, '#dfd6c8');
      b.box(1.1, 0.58, 0.6, -w * 0.5 - 1.4, h + 6.5, 0, '#c8a64c', 'metal');
      b.box(1.1, 0.58, 0.6, w * 0.5 + 1.4, h + 6.5, 0, '#c8a64c', 'metal');
      // Paved straight stone 参道 & twin carved granite pillars (南無妙法蓮華経 / 天満山)
      b.box(3.4, 0.14, 24.0, 0, 0.06, d * 0.5 + 12.0, '#b8bab4');
      b.box(0.55, 3.2, 0.55, -2.8, 1.5, d * 0.5 + 22.0, '#b8bab4');
      b.signQuad(0.52, 2.8, -2.8, 1.55, d * 0.5 + 22.3, s.myoonjiSteleL);
      b.box(0.52, 2.7, 0.52, 2.8, 1.25, d * 0.5 + 22.0, '#b8bab4');
      b.signQuad(0.48, 2.4, 2.8, 1.35, d * 0.5 + 22.28, s.myoonjiSteleR);
      b.pop();
    }

    // 5. id=89 妙音寺学園 育成館幼稚園 (-639.37, 257.17, t051209.jpg!)
    {
      const cx = -639.37, cz = 257.17, w = 16.5, d = 24.0, h = 8.6;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#eef0f2');
      // Signature white cylindrical corner stair tower with curved glass bays & barrel roof!
      b.cyl(2.8, 2.8, h + 1.1, 14, -w * 0.5 + 1.2, (h + 1.1) * 0.5, d * 0.5 - 1.2, '#f4f6f8');
      b.cyl(2.85, 2.85, 2.4, 14, -w * 0.5 + 1.2, 4.8, d * 0.5 - 1.2, '#4a6274', 'glass');
      b.cyl(1.4, 1.4, 5.2, 10, 0, h + 0.1, 0, '#5a686e', 'opaque', 0, 0, Math.PI * 0.5, 0, Math.PI);
      // Curved dark-brown vertical wooden slat louver screen across south facade
      for (let i = -12; i <= 12; i++) {
        const lx = 1.6 + i * 0.42;
        const lh = 4.6 + Math.sin(i * 0.25) * 0.65;
        b.box(0.14, lh, 0.24, lx, 3.6 + lh * 0.5, d * 0.5 + 0.22, '#5b372c');
      }
      // Circular porthole accents
      for (const px of [-0.6, 2.6, 5.2]) {
        b.cyl(0.62, 0.62, 0.34, 12, px, 6.2, d * 0.5 + 0.24, '#e6ebef', 'opaque', Math.PI * 0.5);
        b.cyl(0.46, 0.46, 0.38, 12, px, 6.2, d * 0.5 + 0.24, '#3a556a', 'glass', Math.PI * 0.5);
      }
      // Cantilevered white canopy slab over 1F entry
      b.box(7.2, 0.34, 2.6, 1.8, 3.25, d * 0.5 + 1.3, '#f2f4f6');
      b.signQuad(5.0, 0.92, 1.8, 3.72, d * 0.5 + 0.14, s.ikuseikanSign);
      b.pop();
    }

    // 6. id=1260 (+ 1841) 小沼呉服店 明治21年建築 (-284.44, 285.70 & rear 1841, t051014.jpg!)
    {
      const cx = -284.44, cz = 285.70, w = 9.4, d = 14.4, h = 7.4;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#302822');
      b.gableRoof(w, d, 2.2, h, 0, 0, '#45474a', 0.68, true, '#2d2621');
      // Ornate wooden mini-gable signboard shrine perched on upper slope
      b.box(1.15, 1.55, 0.72, 0, h + 0.2, d * 0.5 - 0.15, '#2b241e');
      b.gableRoof(1.55, 1.1, 0.52, h + 0.95, 0, d * 0.5 - 0.15, '#42454a', 0.18, false);
      // Full-width lower tiled 下屋 eave
      b.geyaEave(w + 0.5, 1.25, 0.72, 3.95, d * 0.5, '#45474a', '#241e19', true);
      // Continuous crisp white cotton noren panels spanning entire 1F eave!
      b.signDouble(w - 0.4, 0.92, 0, 2.86, d * 0.5 + 1.05, s.norenWhite, 0);
      // Dark timber sliding lattice doors
      b.windowRow(4, 1.85, 2.35, w - 1.2, 1.22, d * 0.5 + 0.05, '#28201a', '#242e34');
      b.windowRow(3, 2.3, 1.45, w - 1.4, 5.2, d * 0.5 + 0.06, '#28201a', '#35444e');
      b.pop();

      // Rear annex id=1841 (-283.60, 260.40)
      const ry = this._groundY(-283.60, 260.40);
      b.push(-283.60, ry, 260.40, 0);
      b.box(8.4, 7.1 - skirt, 16.5, 0, (7.1 + skirt) * 0.5, 0, '#3a332d');
      b.gableRoof(8.4, 16.5, 2.1, 7.1, 0, 0, '#46484b', 0.55, false, '#38302a');
      b.pop();
    }

    // 7. id=2273 ケーキの店 チェリー (-540.00, 274.98, t051202.jpg!)
    {
      const cx = -540.00, cz = 274.98, w = 7.8, d = 13.5, h = 7.4;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      // Red-brown brick piers & parapet framing cream stucco 2F panel
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#8b4436');
      b.box(w - 1.1, 2.85, 0.18, 0, 5.35, d * 0.5 + 0.04, '#f0ece4');
      // 3 tall pointed-arch brown wooden louvered windows!
      for (const wx of [-2.1, 0, 2.1]) {
        b.box(1.32, 1.85, 0.24, wx, 5.2, d * 0.5 + 0.08, '#5a3a28');
        b.cyl(0.66, 0.66, 0.24, 10, wx, 6.1, d * 0.5 + 0.08, '#5a3a28', 'opaque', Math.PI * 0.5, 0, 0, 0, Math.PI);
        b.box(1.06, 1.65, 0.28, wx, 5.15, d * 0.5 + 0.09, '#3e2c22');
      }
      // Curved green-and-dark-green vertical-striped canvas awning
      b.signQuad(w - 0.6, 1.35, 0, 3.05, d * 0.5 + 0.72, s.cherryAwning, 0, -0.55);
      // Vertical cream projecting blade sign
      b.signDouble(1.02, 3.55, -w * 0.5 - 0.62, 5.15, d * 0.5 + 0.25, s.cherryBlade, 0);
      // Dark-framed 1F pastry shopfront
      b.box(w - 1.4, 2.55, 0.16, 0, 1.3, d * 0.5 + 0.06, '#2d3942', 'glass');
      b.pop();
    }

    // 8. id=219 (+ 3028) Café どんぐり (-546.08, 305.91, t051202.jpg!)
    {
      const cx = -546.08, cz = 305.91, w = 14.9, d = 21.4, h = 8.0;
      const y = this._groundY(cx, cz);
      // Faces NORTH (-Z) onto 例幣使街道!
      b.push(cx, y, cz, Math.PI);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#d7c3be');
      // West stair tower wing
      b.box(3.8, h + 1.4, 5.2, w * 0.5 - 1.9, (h + 1.4) * 0.5, d * 0.5 - 2.6, '#ceb7b1');
      b.signQuad(6.2, 0.92, -1.5, 3.65, d * 0.5 + 0.14, s.donguriFascia);
      b.windowRow(3, 2.4, 1.65, 8.8, 5.55, d * 0.5 + 0.06, '#3e3838', '#3c4d5b');
      b.box(8.8, 2.85, 0.16, -1.5, 1.42, d * 0.5 + 0.06, '#2f3d48', 'glass');
      b.pop();

      // Carport wing id=3028 (-533.09, 302.86) with orange/blue どんぐり sign!
      const cy2 = this._groundY(-533.09, 302.86);
      b.push(-533.09, cy2, 302.86, Math.PI);
      b.box(6.0, 0.72, 14.6, 0, 3.35, 0, '#c8beb8');
      b.box(0.45, 3.3, 0.45, -2.7, 1.65, 6.8, '#8a827d');
      b.box(0.45, 3.3, 0.45, 2.7, 1.65, 6.8, '#8a827d');
      b.signDouble(2.2, 2.2, 2.9, 4.35, 7.2, s.donguriSign, 0);
      b.pop();
    }

    // 9. id=674 栃木情報センター (-721.29, 295.48, Ohashi SE corner!)
    {
      const cx = -721.29, cz = 295.48, w = 17.2, d = 10.2, h = 15.2;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, Math.PI);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#e8e8e6');
      // Pale sky-blue 1F fascia band (#8ec2d9)
      b.box(w + 0.25, 1.15, d + 0.25, 0, 3.65, 0, '#8ec2d9');
      // Rhythmic vertical rectangular windows across 2F–4F
      for (const wy of [6.8, 10.0, 13.2]) {
        b.windowRow(5, 1.45, 1.85, w - 3.0, wy, d * 0.5 + 0.08, '#555b62', '#3c4f5e');
      }
      // Vertical blue 栃木情報センター sign
      b.signDouble(1.05, 4.6, -w * 0.5 + 0.9, 9.2, d * 0.5 + 0.85, s.tochigiSign, 0);
      // Black vertical 新井屋 billboard on west wall (seen approaching from Ohashi!)
      b.signQuad(2.4, 7.6, w * 0.5 + 0.14, 9.4, 0, s.araiyaBill, Math.PI * 0.5);
      b.pop();
    }

    // 10. id=177 (+ dup 334 suppressed) アカサカ釣具 (-770.55, 259.32!)
    {
      const cx = -770.55, cz = 259.32, w = 22.0, d = 16.0, h = 7.8;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#f2f0ea');
      // Forest-green gable fascia trim & roof (#21614c)
      b.gableRoof(w, d, 2.25, h, 0, 0, '#21614c', 0.52, true, '#f2f0ea');
      b.signQuad(w - 2.0, 1.05, 0, 3.72, d * 0.5 + 0.14, s.akasakaFascia);
      // Curved forest-green awning over cobalt-blue 1F storefront glass
      b.box(w - 2.8, 0.24, 1.35, 0, 2.95, d * 0.5 + 0.65, '#1f6c53', 'opaque', 0.25);
      b.box(w - 3.6, 2.55, 0.16, 0, 1.28, d * 0.5 + 0.06, '#235ea8', 'glass');
      // 2F balcony deck & white railing
      b.box(w - 3.0, 0.22, 1.15, 0, 4.35, d * 0.5 + 0.58, '#e8e8e4');
      b.box(w - 3.0, 0.92, 0.08, 0, 4.9, d * 0.5 + 1.1, '#f0f2f4', 'metal');
      b.windowRow(4, 2.8, 1.65, w - 5.0, 5.8, d * 0.5 + 0.08, '#4c5258', '#3e5262');
      // Yellow Daiwa & blue Shimano vertical pole signs
      b.signDouble(0.88, 3.2, -w * 0.5 + 1.2, 6.2, d * 0.5 + 1.8, s.daiwaPole, 0);
      b.signDouble(0.88, 3.2, w * 0.5 - 1.2, 6.2, d * 0.5 + 1.8, s.shimanoPole, 0);
      b.pop();
    }

    // 11. id=227 細川金物店 (-399.02, 270.00, t051112.jpg!)
    {
      const cx = -399.02, cz = 270.00, w = 10.7, d = 16.0, h = 7.8;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#35312f');
      // Full-width dark bronze vertical aluminum louver screen on 2F
      for (let i = -14; i <= 14; i++) {
        b.box(0.11, 3.35, 0.22, i * 0.35, 5.85, d * 0.5 + 0.14, '#463e38', 'metal');
      }
      b.signQuad(6.4, 1.65, 0, 5.85, d * 0.5 + 0.28, s.hosokawaSign);
      b.box(w - 1.4, 3.1, 0.16, 0, 1.55, d * 0.5 + 0.06, '#3a4a58', 'glass');
      b.signDouble(0.85, 2.8, w * 0.5 + 0.55, 4.9, d * 0.5 + 0.4, s.toexSign, 0);
      b.signDouble(0.85, 2.8, -w * 0.5 - 0.55, 4.9, d * 0.5 + 0.4, s.ykkSign, 0);
      b.pop();
    }

    // 12. id=576 （株）亀田商店 創業1772年・紙専門店 (-380.44, 280.25, t051112.jpg!)
    {
      const cx = -380.44, cz = 280.25, w = 12.5, d = 15.7, h = 7.8;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#ece7dc');
      // Dark espresso top parapet fascia
      b.box(w + 0.28, 1.15, d + 0.28, 0, h - 0.32, 0, '#3a2c24');
      // Massive dark vertical louvered wood screen centered with huge raised gold 紙 emblem!
      b.box(w - 1.4, 2.95, 0.24, 0, 5.45, d * 0.5 + 0.06, '#2e241e');
      b.signQuad(2.65, 2.65, 0, 5.45, d * 0.5 + 0.22, s.kamedaGold);
      // White 1F fascia reading （株）亀田商店 over 3-bay grey roller shutters
      b.signQuad(w - 1.0, 1.08, 0, 3.35, d * 0.5 + 0.14, s.kamedaFascia);
      b.box(w - 1.8, 2.75, 0.14, 0, 1.38, d * 0.5 + 0.06, '#7e8286', 'metal');
      b.pop();
    }

    // 13. id=389 セブン-イレブン 佐野本町店 (-369.55, 274.38)
    {
      const cx = -369.55, cz = 274.38, w = 11.5, d = 16.0, h = 4.2;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#f2f1ec');
      b.signQuad(w + 0.1, 1.12, 0, 3.62, d * 0.5 + 0.12, s.sevenFascia);
      b.signQuad(d * 0.65, 1.12, w * 0.5 + 0.12, 3.62, 0, s.sevenFascia, Math.PI * 0.5);
      b.box(w - 1.4, 2.75, 0.14, 0, 1.38, d * 0.5 + 0.06, '#486070', 'glass');
      b.pop();
    }

    // 14. id=1986 太田家住宅 黒漆喰見世蔵 (-389.22, 461.74)
    {
      const cx = -389.22, cz = 461.74, w = 10.6, d = 12.0, h = 7.2;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, Math.PI * 0.5);
      b.box(d, h - skirt, w, 0, (h + skirt) * 0.5, 0, '#252629');
      b.gableRoof(d, w, 2.4, h, 0, 0, '#35393e', 0.68, true, '#252629');
      b.geyaEave(d + 0.4, 1.15, 0.68, 3.85, w * 0.5, '#35393e', '#1e1f22', true);
      // Deep-set white-framed 土蔵窓 shuttered windows
      for (const wx of [-3.2, 0, 3.2]) {
        b.box(1.18, 1.32, 0.24, wx, 5.25, w * 0.5 + 0.08, '#eceae2');
        b.box(0.84, 0.98, 0.3, wx, 5.25, w * 0.5 + 0.1, '#1d1e20');
      }
      b.windowRow(3, 2.2, 2.4, 8.8, 1.22, w * 0.5 + 0.06, '#2a221c', '#2e3840');
      b.pop();
    }

    // 15. id=2616 蔵和紙カフェ カクニ (-457.73, 322.22)
    {
      const cx = -457.73, cz = 322.22, w = 9.5, d = 10.9, h = 6.8;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, Math.PI * 0.5);
      b.box(d, h - skirt, w, 0, (h + skirt) * 0.5, 0, '#e6e1d5');
      // Dark wooden/namako-kabe lower wainscoting
      b.box(d + 0.14, 1.65, w + 0.14, 0, 0.82, 0, '#36322f');
      b.gableRoof(d, w, 2.15, h, 0, 0, '#3b4046', 0.65, true, '#e6e1d5');
      b.geyaEave(d + 0.3, 1.05, 0.62, 3.65, w * 0.5, '#3b4046', '#282420', true);
      b.signDouble(3.8, 0.86, 0, 2.65, w * 0.5 + 0.88, s.kakuniNoren, 0);
      b.windowRow(2, 1.25, 1.15, 5.2, 5.05, w * 0.5 + 0.08, '#38302a', '#354048');
      b.pop();
    }

    return this._registerSubgroup(b.finalize(this.materials), -790, -270, 155, 480);
  }

  // -------------------------------------------------------------------------
  // Subgroup 3: 大師通り・金井上町・天明町
  // -------------------------------------------------------------------------
  _buildDaishiSouth() {
    const b = new SubgroupBatchBuilder('DaishiSouthHeroes', this.signAtlas);
    const s = this.signs;
    const skirt = -0.45;

    // 1. id=815 佐野ラーメン 大師庵 (-589.81, 501.85, t05318.jpg!)
    {
      const cx = -589.81, cz = 501.85, w = 10.5, d = 14.0, h = 6.8;
      const y = this._groundY(cx, cz);
      // Faces SOUTH (+Z) onto 金井通り directly across from Yakuyoke Daishi!
      b.push(cx, y, cz, 0);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, -1.5, '#e8e6de');
      b.gableRoof(w, d, 2.25, h, 0, -1.5, '#3d4248', 0.58, true, '#e8e6de');
      // 1F projecting dark-kawara storefront wing
      b.box(w + 0.8, 3.2, 3.8, 0, 1.6, d * 0.5 + 0.1, '#dedbd2');
      b.geyaEave(w + 1.1, 1.1, 0.65, 3.45, d * 0.5 + 2.0, '#3d4248', '#242220', true);
      // Bold yellow/orange horizontal sign 手打ち 佐野ラーメン 大師庵
      b.signQuad(6.2, 2.05, -0.5, 4.35, d * 0.5 + 2.1, s.daishianSign);
      // Secondary bright yellow 佐野ラーメン sign on east bay facing Daishi
      b.signQuad(4.4, 1.25, w * 0.5 + 0.55, 3.15, d * 0.5 - 0.5, s.daishianYellow, Math.PI * 0.5);
      // Row of 3 white vending machines & classic red postbox
      for (const vx of [1.8, 3.05, 4.3]) {
        b.box(1.05, 1.85, 0.72, vx, 0.92, d * 0.5 + 2.45, '#eceee9');
      }
      b.cyl(0.22, 0.24, 1.32, 10, -w * 0.5 - 0.7, 0.66, d * 0.5 + 2.2, '#c82b24');
      b.signDouble(0.75, 2.2, -w * 0.5 - 1.4, 1.45, d * 0.5 + 2.8, s.daishianPark, 0);
      b.pop();
    }

    // 2. id=425 観音寺 (-561.90, 549.28, kannonji.jpg!)
    {
      const cx = -561.90, cz = 549.28, w = 13.0, d = 10.5, h = 4.6;
      const y = this._groundY(cx, cz);
      // Faces NORTH (-Z) onto 金井通り!
      b.push(cx, y, cz, Math.PI);
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, -1.5, '#e9e6de');
      b.gableRoof(w + 0.8, d + 0.8, 3.2, h, 0, -1.5, '#42464a', 0.95, true, '#dfd9cc');
      // Low white-plaster kawara-capped precinct wall & granite gatepost
      b.box(w + 3.0, 1.35, 0.45, 0, 0.68, d * 0.5 + 4.8, '#e8e5dd');
      b.box(w + 3.2, 0.28, 0.72, 0, 1.48, d * 0.5 + 4.8, '#42464a');
      b.box(0.58, 2.15, 0.58, -2.8, 1.08, d * 0.5 + 5.2, '#d4d5ce');
      b.signQuad(0.5, 1.4, -2.8, 1.15, d * 0.5 + 5.52, s.kannonjiPost);
      // Seated patinated bronze Amida Buddha statue (銅造阿弥陀如来坐像) on lotus pedestal!
      b.cyl(1.35, 1.5, 1.05, 8, 3.2, 0.52, d * 0.5 + 1.8, '#8c8e8a');
      b.cyl(1.05, 0.85, 0.52, 12, 3.2, 1.3, d * 0.5 + 1.8, '#455c54', 'metal');
      b.sphere(0.88, 12, 10, 3.2, 2.15, d * 0.5 + 1.8, '#4a645a', 'metal', 1.15, 0.85, 0.95);
      b.sphere(0.42, 10, 10, 3.2, 3.05, d * 0.5 + 1.8, '#4e685e', 'metal');
      // Simple wooden shelter canopy over Buddha
      b.box(3.8, 0.22, 3.4, 3.2, 3.85, d * 0.5 + 1.8, '#42464a');
      for (const lx of [1.6, 4.8]) {
        b.cyl(0.1, 0.1, 3.8, 6, lx, 1.9, d * 0.5 + 3.2, '#5a4636');
      }
      b.pop();
    }

    // 3. id=1835 十三屋 菓道一筋百余年 (-745.23, 385.00, t05412.jpg!)
    {
      const cx = -745.23, cz = 385.00, w = 9.5, d = 12.5, h = 7.2;
      const y = this._groundY(cx, cz);
      b.push(cx, y, cz, 0);
      // 2F dark-wood traditional machiya with heavy charcoal kawara roof
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, 0, '#4a3b30');
      b.gableRoof(w, d, 2.15, h, 0, 0, '#3c4044', 0.65, true, '#3e3228');
      b.windowRow(2, 2.8, 1.35, 6.4, 5.4, d * 0.5 + 0.08, '#2d241e', '#364048');
      // Prominent L-shaped 1F cream vertical-ribbed kanban fascia!
      b.box(w + 1.2, 1.65, 0.68, 0.4, 3.65, d * 0.5 + 0.52, '#ede8dc');
      b.box(0.68, 1.65, d + 0.6, w * 0.5 + 0.52, 3.65, 0.2, '#ede8dc');
      b.signQuad(w + 0.6, 1.48, 0.35, 3.65, d * 0.5 + 0.9, s.jusanyaFascia);
      b.signQuad(d * 0.8, 1.48, w * 0.5 + 0.9, 3.65, 0.2, s.jusanyaFascia, Math.PI * 0.5);
      // Glazed wood-framed storefront & red いちご大福 nobori flag
      b.box(w - 1.2, 2.65, 0.14, 0, 1.35, d * 0.5 + 0.06, '#36424a', 'glass');
      b.signDouble(0.75, 2.2, w * 0.5 + 1.1, 1.55, d * 0.5 + 0.6, s.jusanyaFlag, 0);
      // White corner guardrail
      b.box(6.4, 0.12, 0.12, 1.0, 0.88, d * 0.5 + 1.45, '#f0f2f4', 'metal');
      b.pop();
    }

    // 4. id=3348 日限地蔵尊 (-729.53, 451.66, t05410.jpg!)
    {
      const cx = -729.53, cz = 451.66, w = 7.5, d = 11.3, h = 4.8;
      const y = this._groundY(cx, cz);
      // Faces WEST (-X) onto 天明町 N-S street!
      b.push(cx, y, cz, -Math.PI * 0.5);
      b.box(d, h - skirt, w, 0, (h + skirt) * 0.5, 0, '#eceae3');
      b.gableRoof(d, w, 2.4, h, 0, 0, '#3a3f44', 0.72, false, '#eceae3');
      // Framed wooden plaque 日限地蔵尊
      b.signQuad(3.4, 1.15, -1.6, 5.25, w * 0.5 + 0.14, s.higiriPlaque);
      // Lower eave + vermilion-brown porch pillars
      b.geyaEave(6.8, 1.35, 0.68, 3.65, w * 0.5, '#3a3f44', '#26201c', true);
      for (const px of [-4.4, -1.6, 1.2]) {
        b.box(0.22, 3.05, 0.22, px, 1.52, w * 0.5 + 1.1, '#7a2c24');
      }
      // Adjacent white shutter wing
      b.box(3.4, 2.75, 0.14, 3.4, 1.38, w * 0.5 + 0.08, '#e2e4e6', 'metal');
      // Row of 6 bright red 日限地蔵尊 nobori flags along streetfront!
      for (let i = 0; i < 6; i++) {
        const fx = -5.2 + i * 1.95;
        b.cyl(0.03, 0.03, 2.8, 5, fx, 1.4, w * 0.5 + 2.2, '#d8d8d4', 'metal');
        b.signDouble(0.62, 1.85, fx + 0.28, 1.78, w * 0.5 + 2.2, s.higiriFlag, 0);
      }
      b.pop();
    }

    // 5. id=1172 青竹手打ち佐野ラーメンの店 ラー Ra (-762.61, 454.19, t05411.jpg!)
    {
      const cx = -762.61, cz = 454.19, w = 13.0, d = 8.8, h = 3.6;
      const y = this._groundY(cx, cz);
      // Faces EAST (+X) onto 天明町 N-S street!
      b.push(cx, y, cz, Math.PI * 0.5);
      // Pale cream-beige corrugated 1F ramen shop
      b.box(w, h - skirt, d, 0, (h + skirt) * 0.5, -0.5, '#c9c2a6');
      // Deep brown translucent polycarbonate porch canopy sloping toward street
      b.box(w + 0.6, 0.18, 3.6, 0, 3.25, d * 0.5 + 1.0, '#54473a', 'opaque', 0.22);
      // Two GIANT bright yellow red-bordered roof signs!
      b.signDouble(6.2, 2.25, -3.1, 4.9, d * 0.5 - 1.2, s.raSignL, 0);
      b.signDouble(6.0, 2.25, 3.1, 4.9, d * 0.5 - 1.2, s.raSignR, 0);
      // Red noren & wooden benches
      b.signDouble(3.4, 0.92, -0.6, 2.25, d * 0.5 + 0.15, s.raNoren, 0);
      b.box(3.2, 0.72, 0.85, -3.4, 0.36, d * 0.5 + 1.6, '#9c784e');
      // Backed by 2F pale yellow-cream hipped residence
      b.box(7.8, 6.4 - skirt, 6.5, 0.6, (6.4 + skirt) * 0.5, -3.2, '#cec495');
      b.gableRoof(8.0, 6.8, 1.85, 6.4, 0.6, -3.2, '#3d4248', 0.45, true, '#cec495');
      b.pop();
    }

    return this._registerSubgroup(b.finalize(this.materials), -790, -530, 370, 565);
  }

  update(_dt, nightMix = 0, playerPos = null) {
    // Modulate sign atlas & window glow for dusk/night ambiance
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

    // Distance-cull each district subgroup at 440m & toggle shadows at 170m
    if (playerPos) {
      const px = playerPos.x;
      const pz = playerPos.z;
      for (const entry of this._cullEntries) {
        const dx = px < entry.minX ? entry.minX - px : (px > entry.maxX ? px - entry.maxX : 0);
        const dz = pz < entry.minZ ? entry.minZ - pz : (pz > entry.maxZ ? pz - entry.maxZ : 0);
        const dist = Math.hypot(dx, dz);
        const visible = dist < entry.cullDist;
        entry.subgroup.visible = visible;
        if (visible) {
          const wantShadows = dist < entry.shadowDist;
          if (wantShadows !== entry.shadowsOn) {
            entry.shadowsOn = wantShadows;
            for (const m of entry.shadowCasters) m.castShadow = wantShadows;
          }
        }
      }
    }
  }
}
