import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Mutually-exclusive hero building IDs owned by EkimaeCorridorHeroes.
 * Does NOT include City Hall (1), NTT (10), Station/Palport (6/135/4432),
 * Ashikaga Bank, or Gunma Bank (67).
 * Includes deduped duplicate polygon IDs (2912 -> 1236, 1772 -> 3539) so
 * cityManager suppresses both cleanly.
 */
export const EKIMAE_CORRIDOR_HERO_IDS = [
  // East side of Ekimae-dori & Gion-dori
  1862, // 手打ちそば くりた
  2676, // ライオン堂 Ki-re-i
  160,  // W早稲田ゼミ 佐野校
  3394, // 松葉食堂
  1236, // こみやビル（青竹手打ち麺 藤谷）
  2912, // こみやビル 重複ポリゴン（suppress）
  3539, // 優華
  1772, // 優華 南側ウィング（integrated into 3539 hero）
  1228, // Fruits & Wine 岩上酒店
  2153, // タニ薬局
  1291, // 共和証券 佐野支店
  730,  // 東進衛星予備校 佐野駅前校
  2837, // 欧州切妻オフィス
  3114, // CHINA RESTAURANT TSURU
  2097, // 養老乃瀧 佐野駅前店（ギオン通り）
  // West side of Ekimae-dori & Ekimae Koban
  1804, // 佐野市営 佐野駅前レンタサイクル
  555,  // セブン-イレブン 佐野駅前店 (+ 7&i pole sign)
  4908, // 魚菜（駅前一番街 北角）
  2696, // ホルモン魂（駅前一番街 南角）
  1400, // 旧さのまるの家 / 白金属2F商店
  1314, // TOKYODO（東京堂 宝石・メガネ・時計）
  356,  // AIセミナー（角切3Fアールバルコニー）
  1492, // 佐野駅前交番
  // City Hall front / Takasago-cho Chuo-dori
  56,   // 加嶋屋 Bldg（西翼）
  62,   // 加嶋屋 Bldg（東棟・塔屋ロゴ）
  166,  // まちなか活性化ビル 佐野未来館（1F 田村耕一陶芸館）
  69,   // 栃木銀行 佐野支店
  1674, // 相沢電機商会
  174,  // MARUMIYA Build（Axis）
];

// Foundation sink depth so no building ever floats on sloped terrain
const SINK = 0.45;

// ---------------------------------------------------------------------------
// CanvasAtlas (matches landmarks.js shelf-packing + mipmap gutter pattern)
// ---------------------------------------------------------------------------
class CanvasAtlas {
  constructor(maxWidth = 2048, pad = 8, isColor = true) {
    this.maxWidth = maxWidth;
    this.pad = pad;
    this.isColor = isColor;
    this.entries = [];
    this._cache = new Map();
    this.texture = null;
    this.material = null;
  }

  add(canvas, fallbackBg = null) {
    if (this._cache.has(canvas)) return this._cache.get(canvas);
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
    this._cache.set(canvas, entry);
    return entry;
  }

  build(materialOpts) {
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
// Procedural Texture Generators
// ---------------------------------------------------------------------------
function makeBrickTileBumpTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#555555';
    ctx.fillRect(0, 0, 256, 256);
    const rows = 16;
    const cols = 8;
    const rh = 256 / rows;
    const cw = 256 / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let k = -1; k <= cols; k++) {
        const shade = 185 + ((r * 37 + k * 19) & 31);
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        ctx.fillRect(k * cw + off + 1.5, r * rh + 1.5, cw - 3, rh - 3);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeRibbedMetalBumpTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    for (let x = 0; x < 128; x++) {
      const t = (x % 8) / 8;
      const v = Math.round(110 + Math.sin(t * Math.PI * 2) * 70);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, 0, 1, 128);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makePerforatedMetalTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#c8d0d8';
    ctx.fillRect(0, 0, 128, 128);
    ctx.globalCompositeOperation = 'destination-out';
    const step = 8;
    for (let y = 0; y < 128; y += step) {
      for (let x = 0; x < 128; x += step) {
        const ox = ((y / step) % 2) * (step * 0.5);
        ctx.beginPath();
        ctx.arc(x + ox, y + 2, 2.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 10);
  tex.anisotropy = 4;
  return tex;
}

function makeGlassBlockTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#b4bcc2';
    ctx.fillRect(0, 0, 256, 256);
    const n = 8;
    const s = 256 / n;
    for (let r = 0; r < n; r++) {
      for (let k = 0; k < n; k++) {
        const x = k * s + 3;
        const y = r * s + 3;
        const g = ctx.createLinearGradient(x, y, x + s - 6, y + s - 6);
        g.addColorStop(0, '#eef4f8');
        g.addColorStop(0.5, '#cbd9e2');
        g.addColorStop(1, '#dce6ec');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, s - 6, s - 6);
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 2, y + 2, s - 10, s - 10);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------------------
// Signboard / Banner / Noren Canvas Factories
// ---------------------------------------------------------------------------
function drawCanvas(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) fn(ctx, w, h);
  return c;
}

function makeTextSign(bg, fg, title, opts = {}) {
  const w = opts.w || 512;
  const h = opts.h || 144;
  return drawCanvas(w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (opts.border) {
      ctx.strokeStyle = opts.border;
      ctx.lineWidth = opts.borderW || 6;
      ctx.strokeRect(6, 6, w - 12, h - 12);
    }
    if (opts.topBar) {
      ctx.fillStyle = opts.topBar;
      ctx.fillRect(0, 0, w, Math.round(h * 0.22));
    }
    if (opts.stripeBottom) {
      ctx.fillStyle = opts.stripeBottom;
      ctx.fillRect(0, Math.round(h * 0.84), w, Math.round(h * 0.16));
    }
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontFamily = opts.serif
      ? '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif'
      : '"Noto Sans JP", "Hiragino Sans", sans-serif';
    ctx.font = `${opts.weight || 900} ${Math.round(h * (opts.sub ? 0.38 : 0.52))}px ${fontFamily}`;
    if (opts.stroke) {
      ctx.strokeStyle = opts.stroke;
      ctx.lineWidth = opts.strokeW || 5;
      ctx.strokeText(title, w * 0.5, opts.sub ? h * 0.42 : h * 0.52, w - 28);
    }
    ctx.fillText(title, w * 0.5, opts.sub ? h * 0.42 : h * 0.52, w - 28);
    if (opts.sub) {
      ctx.fillStyle = opts.subColor || fg;
      ctx.font = `700 ${Math.round(h * 0.2)}px ${fontFamily}`;
      ctx.fillText(opts.sub, w * 0.5, h * 0.77, w - 28);
    }
  });
}

function makeVerticalSign(bg, fg, chars, opts = {}) {
  const w = opts.w || 128;
  const h = opts.h || 512;
  return drawCanvas(w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (opts.border) {
      ctx.strokeStyle = opts.border;
      ctx.lineWidth = 6;
      ctx.strokeRect(5, 5, w - 10, h - 10);
    }
    if (opts.icon === 'gourd') {
      ctx.fillStyle = '#c02822';
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.14, w * 0.16, 0, Math.PI * 2);
      ctx.arc(w * 0.5, h * 0.21, w * 0.21, 0, Math.PI * 2);
      ctx.fill();
    }
    const startY = opts.icon ? h * 0.31 : h * 0.08;
    const availH = h - startY - h * 0.06;
    const step = availH / Math.max(1, chars.length);
    const fontFamily = opts.serif
      ? '"Hiragino Mincho ProN", "Noto Serif JP", serif'
      : '"Noto Sans JP", "Hiragino Sans", sans-serif';
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${opts.weight || 900} ${Math.round(Math.min(w * 0.68, step * 0.84))}px ${fontFamily}`;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], w * 0.5, startY + step * (i + 0.5));
    }
  });
}

function makeStripedAwning(colA, colB, w = 256, h = 128, stripes = 12) {
  return drawCanvas(w, h, (ctx) => {
    const sw = w / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? colA : colB;
      ctx.fillRect(i * sw, 0, sw + 0.5, h);
    }
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

function makeNorenCanvas(bg, fg, panels, text) {
  return drawCanvas(512, 160, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const pw = w / panels;
    ctx.fillStyle = '#201815';
    for (let i = 1; i < panels; i++) {
      ctx.fillRect(i * pw - 4, 24, 8, h - 24);
    }
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(h * 0.52)}px "Hiragino Mincho ProN", "Noto Serif JP", serif`;
    for (let i = 0; i < Math.min(panels, text.length); i++) {
      ctx.fillText(text[i], pw * (i + 0.5), h * 0.56);
    }
  });
}

function make7ElevenFascia() {
  return drawCanvas(512, 96, (ctx, w, h) => {
    ctx.fillStyle = '#f2eee6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ee6c1e';
    ctx.fillRect(0, 0, w, 24);
    ctx.fillStyle = '#0c7c52';
    ctx.fillRect(0, 32, w, 28);
    ctx.fillStyle = '#c82026';
    ctx.fillRect(0, 68, w, 22);
    ctx.fillStyle = '#f6f6f2';
    ctx.fillRect(w * 0.41, 6, w * 0.18, h - 12);
    ctx.fillStyle = '#0c7c52';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px "Arial", sans-serif';
    ctx.fillText('7', w * 0.5, 42);
    ctx.fillStyle = '#c82026';
    ctx.font = '900 13px "Arial", sans-serif';
    ctx.fillText('ELEVEN', w * 0.5, 74);
  });
}

function make7iPylonLogo() {
  return drawCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f4f5f6';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#6c7278';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    // Green base frame of the 7&i cup logo
    ctx.strokeStyle = '#0c7c52';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(46, 26);
    ctx.lineTo(210, 26);
    ctx.lineTo(192, 226);
    ctx.lineTo(64, 226);
    ctx.closePath();
    ctx.stroke();
    // Orange top bar of 7
    ctx.fillStyle = '#ee6c1e';
    ctx.fillRect(64, 44, 108, 30);
    // Green lower stem of 7
    ctx.fillStyle = '#0c7c52';
    ctx.beginPath();
    ctx.moveTo(132, 74);
    ctx.lineTo(172, 74);
    ctx.lineTo(126, 206);
    ctx.lineTo(86, 206);
    ctx.closePath();
    ctx.fill();
    // Red bar cutting 7 & red dot on i
    ctx.fillStyle = '#c82026';
    ctx.fillRect(68, 126, 120, 20);
    ctx.beginPath();
    ctx.arc(178, 106, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1b5fa4';
    ctx.fillRect(166, 152, 24, 52);
    // Text stripe
    ctx.fillStyle = '#20262c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 18px "Arial", sans-serif';
    ctx.fillText('SEVEN & i HOLDINGS', w * 0.5, 92, 180);
  });
}

function make7iSubPlate() {
  return drawCanvas(256, 84, (ctx, w, h) => {
    ctx.fillStyle = '#f2f3f5';
    ctx.fillRect(0, 0, w, h);
    const segs = [
      { bg: '#2c3d62', t: '銀行' },
      { bg: '#2f5f72', t: '酒' },
      { bg: '#a43034', t: 'たばこ' },
    ];
    const sw = w / 3;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = segs[i].bg;
      ctx.fillRect(i * sw + 4, 8, sw - 8, h - 16);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 28px "Noto Sans JP", sans-serif';
      ctx.fillText(segs[i].t, i * sw + sw * 0.5, h * 0.52, sw - 14);
    }
  });
}

function makeAiSeminarBanner() {
  return drawCanvas(512, 160, (ctx, w, h) => {
    ctx.fillStyle = '#f5f6f4';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#288f4c';
    ctx.fillRect(0, 0, w, 24);
    ctx.fillStyle = '#f2c42c';
    ctx.fillRect(0, h - 18, w, 18);
    // Shield emblem
    ctx.fillStyle = '#1d5aa6';
    ctx.beginPath();
    ctx.moveTo(42, 42);
    ctx.lineTo(114, 42);
    ctx.lineTo(114, 102);
    ctx.lineTo(78, 128);
    ctx.lineTo(42, 102);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f2c42c';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 34px "Arial", sans-serif';
    ctx.fillText('AI', 78, 82);
    ctx.fillStyle = '#1f7a3e';
    ctx.font = '900 68px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('AIセミナー', 132, 88, 360);
    ctx.fillStyle = '#245086';
    ctx.font = '800 22px "Noto Sans JP", sans-serif';
    ctx.fillText('小・中・高 個別指導', 136, 130);
  });
}

function makeTsuruCrest() {
  return drawCanvas(256, 160, (ctx, w, h) => {
    ctx.fillStyle = '#5a3a2c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#285e68';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.5, w * 0.44, h * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d4b882';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.fillStyle = '#f0e6cc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 20px "Georgia", serif';
    ctx.fillText('CHINA RESTAURANT', w * 0.5, h * 0.36, 185);
    ctx.font = '900 42px "Georgia", serif';
    ctx.fillText('TSURU', w * 0.5, h * 0.64);
  });
}

function makeIwakamiFascia() {
  return drawCanvas(512, 160, (ctx, w, h) => {
    ctx.fillStyle = '#f0f3f5';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e87824';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 54px "Georgia", serif';
    ctx.strokeStyle = '#6c340e';
    ctx.lineWidth = 3;
    ctx.strokeText('Fruits & Wine', w * 0.5, h * 0.35);
    ctx.fillText('Fruits & Wine', w * 0.5, h * 0.35);
    ctx.fillStyle = '#1f4f5c';
    ctx.font = '900 62px "Noto Sans JP", sans-serif';
    ctx.fillText('岩上酒店', w * 0.5, h * 0.75);
  });
}

function makeHorumonWallSign() {
  return drawCanvas(512, 224, (ctx, w, h) => {
    // Rusted vertical corrugated background
    ctx.fillStyle = '#624230';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 12) {
      ctx.fillStyle = x % 24 === 0 ? 'rgba(0,0,0,0.22)' : 'rgba(180,120,80,0.12)';
      ctx.fillRect(x, 0, 5, h);
    }
    ctx.fillStyle = 'rgba(130,68,38,0.35)';
    ctx.fillRect(0, 0, w, 58);
    ctx.fillStyle = 'rgba(92,48,26,0.45)';
    ctx.fillRect(60, 80, 120, 144);
    ctx.fillStyle = '#b81e1a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 112px "Hiragino Mincho ProN", "Noto Serif JP", serif';
    ctx.strokeStyle = '#3a0c0a';
    ctx.lineWidth = 5;
    ctx.strokeText('ホルモン魂', w * 0.5, h * 0.52, w - 24);
    ctx.fillText('ホルモン魂', w * 0.5, h * 0.52, w - 24);
  });
}

function makeWasedaLogoSign() {
  return drawCanvas(512, 200, (ctx, w, h) => {
    ctx.fillStyle = '#766960';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1b4a9c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 84px "Arial", sans-serif';
    ctx.strokeStyle = '#d4dae2';
    ctx.lineWidth = 4;
    ctx.strokeText('W', w * 0.5, h * 0.34);
    ctx.fillText('W', w * 0.5, h * 0.34);
    ctx.fillStyle = '#dce2e8';
    ctx.font = '900 68px "Noto Sans JP", sans-serif';
    ctx.strokeStyle = '#36322e';
    ctx.lineWidth = 4;
    ctx.strokeText('早稲田ゼミ', w * 0.5, h * 0.74, w - 32);
    ctx.fillText('早稲田ゼミ', w * 0.5, h * 0.74, w - 32);
  });
}

function makeAxisSign() {
  return drawCanvas(512, 144, (ctx, w, h) => {
    ctx.fillStyle = '#eef2f6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#184e9a';
    ctx.fillRect(0, 0, w, 30);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 18px "Noto Sans JP", sans-serif';
    ctx.fillText('能開の個別指導', w * 0.5, 16);
    ctx.fillStyle = '#164c9a';
    ctx.font = '900 82px "Arial", sans-serif';
    ctx.fillText('Axis', w * 0.5, h * 0.62);
  });
}

function makeMatsubaSign() {
  return drawCanvas(512, 144, (ctx, w, h) => {
    ctx.fillStyle = '#e6d2a0';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#5c462e';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = '#342c24';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 22px "Noto Sans JP", sans-serif';
    ctx.fillText('うなぎ・定食・ラーメン・モツ煮込・カツ丼', w * 0.5, h * 0.25, w - 28);
    ctx.font = '900 64px "Hiragino Mincho ProN", "Noto Serif JP", serif';
    ctx.fillText('松葉食堂', w * 0.5, h * 0.68);
  });
}

function makeTokyodoSign() {
  return drawCanvas(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#d8c4b6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3c302b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 36px "Georgia", serif';
    ctx.fillText('TOKYODO   OO   東京堂', w * 0.5, h * 0.42, w - 28);
    ctx.font = '700 24px "Noto Sans JP", sans-serif';
    ctx.fillText('宝石 ・ メガネ ・ 時計', w * 0.5, h * 0.78);
  });
}

function makeKashimayaLogo() {
  return drawCanvas(320, 160, (ctx, w, h) => {
    ctx.fillStyle = '#6e342a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f6f2ee';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 54px "Hiragino Mincho ProN", "Noto Serif JP", serif';
    ctx.fillText('加嶋屋', w * 0.5, h * 0.36);
    ctx.font = 'italic 700 44px "Georgia", serif';
    ctx.fillText('Bldg', w * 0.5, h * 0.74);
  });
}

function makeTochigiBankSign() {
  return drawCanvas(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#b8322a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f2ece4';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chars = ['栃', '木', '銀', '行'];
    ctx.font = '900 92px "Noto Sans JP", sans-serif';
    for (let i = 0; i < 4; i++) {
      ctx.fillText(chars[i], w * 0.5, 92 + i * 108);
    }
  });
}

// ---------------------------------------------------------------------------
// Batched Geometry Accumulator (<= 11 total draw calls!)
// ---------------------------------------------------------------------------
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

function normalizeGeom(raw, hexColor = null) {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const n = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  // Keep only position, normal, uv (+ color if requested)
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') {
      g.deleteAttribute(name);
    }
  }
  if (hexColor !== null) {
    _color.set(hexColor);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = _color.r;
      arr[i * 3 + 1] = _color.g;
      arr[i * 3 + 2] = _color.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  return g;
}

class CorridorBatcher {
  constructor() {
    this.buckets = {
      matte: [],    // walls, stucco, concrete, wood, roofs
      tile: [],     // brick & ceramic tile facades (bumpMap)
      ribbed: [],   // ribbed siding, corrugated iron, mansard roof (bumpMap)
      metal: [],    // brushed silver, dark iron railings, mullions, poles
      perf: [],     // perforated metal mesh canopy (alphaTest)
      glass: [],    // reflective architectural windows
      gblock: [],   // glass block balustrades (AI seminar)
      obelisk: [],  // translucent teal glass obelisk blade (Misaki Hiroba)
      lamp: [],     // emissive lanterns, spotlights, bollard lamps
      signMatte: [],// matte CanvasAtlas signs/noren/awnings/flags
      signEmis: [], // backlit CanvasAtlas signs (emissive at dusk/night)
    };
    this.atlasMatte = new CanvasAtlas(2048, 8, true);
    this.atlasEmis = new CanvasAtlas(2048, 8, true);
  }

  _push(bucket, rawGeom, matrix, color) {
    const g = normalizeGeom(rawGeom, color);
    if (matrix) g.applyMatrix4(matrix);
    this.buckets[bucket].push(g);
    rawGeom.dispose();
  }

  box(bucket, cx, y0, cz, sx, sy, sz, color, rotY = 0, rotX = 0, rotZ = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _pos.set(cx, y0 + sy * 0.5, cz);
    _scale.set(1, 1, 1);
    _mat4.compose(_pos, _quat, _scale);
    this._push(bucket, g, _mat4, color);
  }

  boxCenter(bucket, cx, cy, cz, sx, sy, sz, color, rotY = 0, rotX = 0, rotZ = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _pos.set(cx, cy, cz);
    _scale.set(1, 1, 1);
    _mat4.compose(_pos, _quat, _scale);
    this._push(bucket, g, _mat4, color);
  }

  cyl(bucket, cx, y0, cz, rTop, rBot, h, segs, color, rotX = 0, rotY = 0, rotZ = 0) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _pos.set(cx, y0 + h * 0.5, cz);
    _scale.set(1, 1, 1);
    _mat4.compose(_pos, _quat, _scale);
    this._push(bucket, g, _mat4, color);
  }

  cylCenter(bucket, cx, cy, cz, rTop, rBot, h, segs, color, rotX = 0, rotY = 0, rotZ = 0) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _pos.set(cx, cy, cz);
    _scale.set(1, 1, 1);
    _mat4.compose(_pos, _quat, _scale);
    this._push(bucket, g, _mat4, color);
  }

  sphere(bucket, cx, cy, cz, r, color, segs = 10) {
    const g = new THREE.SphereGeometry(r, segs, Math.max(6, segs - 2));
    _mat4.makeTranslation(cx, cy, cz);
    this._push(bucket, g, _mat4, color);
  }

  tube(bucket, pts, radius, radialSegs, color, tubularSegs = 16) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const g = new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false);
    this._push(bucket, g, null, color);
  }

  extrude(bucket, shape, depth, x, y, z, color, rotX = 0, rotY = 0, rotZ = 0, uvScale = 0.25) {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 14 });
    // Scale world-space UVs nicely for tiled/ribbed bump maps
    const uv = g.attributes.uv;
    if (uv) {
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * uvScale, uv.getY(i) * uvScale);
      }
      uv.needsUpdate = true;
    }
    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _pos.set(x, y, z);
    _scale.set(1, 1, 1);
    _mat4.compose(_pos, _quat, _scale);
    this._push(bucket, g, _mat4, color);
  }

  /**
   * Builds a solid prism directly from a 2D footprint polygon [[x,z], ...].
   * Note: Three.js Shape lies in XY, rotated -PI/2 around X maps (x, y) -> (x, 0, -y).
   * So shape coords use (x, -z) and extrusion along +Z maps to +Y!
   */
  polyPrism(bucket, pts, y0, y1, color, uvScale = 0.22) {
    if (!pts || pts.length < 3) return;
    const h = y1 - y0;
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], -pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i][0], -pts[i][1]);
    }
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, y0, 0);
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    if (uv && pos && norm) {
      for (let i = 0; i < pos.count; i++) {
        const ax = Math.abs(norm.getX(i));
        const ay = Math.abs(norm.getY(i));
        const az = Math.abs(norm.getZ(i));
        if (ay > ax && ay > az) {
          uv.setXY(i, pos.getX(i) * uvScale, pos.getZ(i) * uvScale);
        } else if (ax > az) {
          uv.setXY(i, pos.getZ(i) * uvScale, pos.getY(i) * uvScale);
        } else {
          uv.setXY(i, pos.getX(i) * uvScale, pos.getY(i) * uvScale);
        }
      }
      uv.needsUpdate = true;
    }
    this._push(bucket, g, null, color);
  }

  /**
   * Adds a gable roof oriented along either the X axis (facing -X/+X) or Z axis (facing -Z/+Z).
   * axis = 'x' means gable triangles face +X and -X (ridge runs E-W).
   * axis = 'z' means gable triangles face +Z and -Z (ridge runs N-S).
   */
  gableRoof(bucket, cx, yEave, cz, wX, dZ, ridgeH, color, axis = 'x', overhang = 0.25) {
    if (axis === 'x') {
      const hw = dZ * 0.5 + overhang;
      const shape = new THREE.Shape();
      shape.moveTo(-hw, 0);
      shape.lineTo(0, ridgeH);
      shape.lineTo(hw, 0);
      shape.closePath();
      const len = wX + overhang * 2;
      this.extrude(bucket, shape, len, cx - len * 0.5, yEave, cz, color, 0, Math.PI * 0.5, 0, 0.35);
    } else {
      const hw = wX * 0.5 + overhang;
      const shape = new THREE.Shape();
      shape.moveTo(-hw, 0);
      shape.lineTo(0, ridgeH);
      shape.lineTo(hw, 0);
      shape.closePath();
      const len = dZ + overhang * 2;
      this.extrude(bucket, shape, len, cx, yEave, cz - len * 0.5, color, 0, 0, 0, 0.35);
    }
  }

  railing(x1, z1, x2, z2, y0, h = 1.05, color = '#242629', picketSpacing = 0.22) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.1) return;
    const yaw = Math.atan2(dx, dz);
    const mx = (x1 + x2) * 0.5;
    const mz = (z1 + z2) * 0.5;
    // Top & bottom horizontal rails
    this.boxCenter('metal', mx, y0 + h, mz, 0.05, 0.05, len, color, yaw);
    this.boxCenter('metal', mx, y0 + 0.12, mz, 0.04, 0.04, len, color, yaw);
    // Vertical pickets
    const count = Math.max(2, Math.floor(len / picketSpacing));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      this.box('metal', x1 + dx * t, y0, z1 + dz * t, 0.028, h, 0.028, color);
    }
  }

  windowPane(cx, cy, cz, w, h, facing, frameCol = '#343638', glassCol = '#3c566d') {
    const off = 0.04;
    if (facing === 'w' || facing === 'e') {
      const s = facing === 'e' ? 1 : -1;
      this.boxCenter('metal', cx + s * 0.015, cy, cz, 0.08, h + 0.14, w + 0.14, frameCol);
      this.boxCenter('glass', cx + s * off, cy, cz, 0.04, h, w, glassCol);
      this.boxCenter('metal', cx + s * (off + 0.018), cy, cz, 0.025, h, 0.04, frameCol);
    } else {
      const s = facing === 's' ? 1 : -1;
      this.boxCenter('metal', cx, cy, cz + s * 0.015, w + 0.14, h + 0.14, 0.08, frameCol);
      this.boxCenter('glass', cx, cy, cz + s * off, w, h, 0.04, glassCol);
      this.boxCenter('metal', cx, cy, cz + s * (off + 0.018), 0.04, h, 0.025, frameCol);
    }
  }

  sign(kind, canvas, fallbackBg, cx, cy, cz, w, h, rotY = 0, rotX = 0, rotZ = 0) {
    const isEmis = kind === 'emis';
    const entry = (isEmis ? this.atlasEmis : this.atlasMatte).add(canvas, fallbackBg);
    const g = new THREE.PlaneGeometry(w, h);
    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _pos.set(cx, cy, cz);
    _scale.set(1, 1, 1);
    _mat4.compose(_pos, _quat, _scale);
    g.applyMatrix4(_mat4);
    this.buckets[isEmis ? 'signEmis' : 'signMatte'].push({ geom: g, entry });
  }

  doubleSign(kind, canvas, fallbackBg, cx, cy, cz, w, h, rotY = 0) {
    this.sign(kind, canvas, fallbackBg, cx, cy, cz, w, h, rotY);
    this.sign(kind, canvas, fallbackBg, cx, cy, cz, w, h, rotY + Math.PI);
  }

  vendingMachine(x, y0, z, facing = 'w', bodyCol = '#f0f2f4', accentCol = '#c82a24') {
    const rot = facing === 'e' ? Math.PI * 0.5 : facing === 'w' ? -Math.PI * 0.5 : facing === 'n' ? Math.PI : 0;
    const dx = facing === 'e' ? 0.38 : facing === 'w' ? -0.38 : 0;
    const dz = facing === 's' ? 0.38 : facing === 'n' ? -0.38 : 0;
    this.box('matte', x, y0, z, 0.72, 1.82, 0.96, bodyCol, rot);
    this.boxCenter('lamp', x + dx * 0.94, y0 + 1.24, z + dz * 0.94, 0.04, 0.68, 0.80, '#eef4ff', rot);
    this.boxCenter('matte', x + dx * 0.96, y0 + 0.54, z + dz * 0.96, 0.05, 0.42, 0.82, accentCol, rot);
  }

  bicycle(x, y0, z, rotY = 0, frameCol = '#2a5a9a') {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const pt = (lx, lz) => [x + lx * cos + lz * sin, z - lx * sin + lz * cos];
    const [wx1, wz1] = pt(0, -0.48);
    const [wx2, wz2] = pt(0, 0.48);
    this.cylCenter('metal', wx1, y0 + 0.32, wz1, 0.31, 0.31, 0.05, 10, '#2a2c2e', 0, rotY, Math.PI * 0.5);
    this.cylCenter('metal', wx2, y0 + 0.32, wz2, 0.31, 0.31, 0.05, 10, '#2a2c2e', 0, rotY, Math.PI * 0.5);
    this.boxCenter('metal', x, y0 + 0.56, z, 0.06, 0.07, 0.92, frameCol, rotY);
    this.boxCenter('metal', wx2, y0 + 0.78, wz2, 0.05, 0.42, 0.05, '#c4c8cc', rotY);
    this.boxCenter('metal', wx2, y0 + 0.98, wz2, 0.44, 0.04, 0.04, '#c4c8cc', rotY);
    const [sx, sz] = pt(0, -0.14);
    this.boxCenter('matte', sx, y0 + 0.78, sz, 0.14, 0.05, 0.24, '#24201e', rotY);
  }

  noboriFlag(x, y0, z, canvas, fallbackBg, rotY = Math.PI * 0.5) {
    this.cyl('metal', x, y0, z, 0.02, 0.025, 2.55, 6, '#e8e8e6');
    const ox = Math.sin(rotY) * 0.28;
    const oz = Math.cos(rotY) * 0.28;
    this.boxCenter('metal', x + ox, y0 + 2.52, z + oz, 0.56, 0.025, 0.025, '#e8e8e6', rotY);
    this.doubleSign('matte', canvas, fallbackBg, x + ox, y0 + 1.66, z + oz, 0.54, 1.68, rotY);
  }

  flush(targetGroup) {
    // 1. Build both atlases first so UV rects are finalized
    const matteSignMat = this.atlasMatte.build({
      roughness: 0.74,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const emisSignMat = this.atlasEmis.build({
      roughness: 0.42,
      metalness: 0.06,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.12,
      useEmissiveMap: true,
      side: THREE.DoubleSide,
    });

    // Remap finalized atlas UVs for sign buckets
    const finalizeSignBucket = (items) => {
      const geoms = [];
      for (const it of items) {
        remapUvToRect(it.geom, it.entry);
        geoms.push(normalizeGeom(it.geom, null));
        it.geom.dispose();
      }
      return geoms;
    };

    const brickBump = makeBrickTileBumpTexture();
    const ribBump = makeRibbedMetalBumpTexture();
    const perfMap = makePerforatedMetalTexture();
    const gblockMap = makeGlassBlockTexture();

    const glassMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.14,
      metalness: 0.56,
      emissive: new THREE.Color('#2c2418'),
      emissiveIntensity: 0.0,
    });
    const lampMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.28,
      emissive: new THREE.Color('#fff2dc'),
      emissiveIntensity: 0.32,
    });

    const specs = [
      { key: 'matte', mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02 }), cast: true, recv: true },
      { key: 'tile', mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04, bumpMap: brickBump, bumpScale: 0.038 }), cast: true, recv: true },
      { key: 'ribbed', mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.34, bumpMap: ribBump, bumpScale: 0.032 }), cast: true, recv: true },
      { key: 'metal', mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.72 }), cast: true, recv: true },
      { key: 'perf', mat: new THREE.MeshStandardMaterial({ map: perfMap, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.35, metalness: 0.65 }), cast: true, recv: true },
      { key: 'glass', mat: glassMat, cast: false, recv: true },
      { key: 'gblock', mat: new THREE.MeshStandardMaterial({ map: gblockMap, roughness: 0.24, metalness: 0.16 }), cast: false, recv: true },
      { key: 'obelisk', mat: new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.78, roughness: 0.15, metalness: 0.48 }), cast: true, recv: true },
      { key: 'lamp', mat: lampMat, cast: false, recv: false },
    ];

    let drawCalls = 0;
    let triCount = 0;
    const materials = [];
    const geometries = [];

    for (const sp of specs) {
      const arr = this.buckets[sp.key];
      if (!arr.length) continue;
      const merged = mergeGeometries(arr, false);
      for (const g of arr) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, sp.mat);
      mesh.name = `EkimaeCorridor_${sp.key}`;
      mesh.castShadow = sp.cast;
      mesh.receiveShadow = sp.recv;
      targetGroup.add(mesh);
      drawCalls++;
      triCount += merged.attributes.position.count / 3;
      materials.push(sp.mat);
      geometries.push(merged);
    }

    if (this.buckets.signMatte.length && matteSignMat) {
      const geoms = finalizeSignBucket(this.buckets.signMatte);
      const merged = mergeGeometries(geoms, false);
      for (const g of geoms) g.dispose();
      if (merged) {
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, matteSignMat);
        mesh.name = 'EkimaeCorridor_signsMatte';
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        targetGroup.add(mesh);
        drawCalls++;
        triCount += merged.attributes.position.count / 3;
        materials.push(matteSignMat);
        geometries.push(merged);
      }
    }

    if (this.buckets.signEmis.length && emisSignMat) {
      const geoms = finalizeSignBucket(this.buckets.signEmis);
      const merged = mergeGeometries(geoms, false);
      for (const g of geoms) g.dispose();
      if (merged) {
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, emisSignMat);
        mesh.name = 'EkimaeCorridor_signsEmis';
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        targetGroup.add(mesh);
        drawCalls++;
        triCount += merged.attributes.position.count / 3;
        materials.push(emisSignMat);
        geometries.push(merged);
      }
    }

    const textures = [brickBump, ribBump, perfMap, gblockMap];
    if (this.atlasMatte.texture) textures.push(this.atlasMatte.texture);
    if (this.atlasEmis.texture) textures.push(this.atlasEmis.texture);

    return {
      drawCalls,
      triCount: Math.round(triCount),
      emisSignMat,
      glassMat,
      lampMat,
      materials,
      geometries,
      textures,
    };
  }
}

// ---------------------------------------------------------------------------
// EkimaeCorridorHeroes Main Class
// ---------------------------------------------------------------------------
export class EkimaeCorridorHeroes {
  constructor(scene, terrain, cityManager, meta) {
    this.scene = scene;
    this.terrain = terrain;
    this.cityManager = cityManager;
    this.meta = meta;

    this.group = new THREE.Group();
    this.group.name = 'EkimaeCorridorHeroes';
    this.scene.add(this.group);

    // Register mutually-exclusive hero IDs so cityManager suppresses generic extrusions
    this.cityManager?.registerCustomHeroIds?.(EKIMAE_CORRIDOR_HERO_IDS, {
      keepFootprintCollider: true,
    });

    // Corridor bounding box for >420m distance culling
    this._bounds = { xMin: -96, xMax: 74, zMin: 30, zMax: 404 };
    this._cullDist = 420;
    this._nightMix = -1;

    const b = new CorridorBatcher();
    this._buildAll(b);
    this.stats = b.flush(this.group);
    this._registerPropColliders();
  }

  _gy(x, z) {
    return this.terrain?.getHeightAt ? this.terrain.getHeightAt(x, z) : -0.9;
  }

  _registerPropColliders() {
    const add = (cx, cz, hw, hd, ang = 0) => {
      this.cityManager?.addCustomBoxCollider?.(cx, cz, hw, hd, ang);
    };
    // 駅前一番街 arch plinths
    add(-19.2, 78.6, 0.34, 0.34);
    add(-19.2, 82.6, 0.34, 0.34);
    // 7&i pole base
    add(-25.8, 43.0, 0.32, 0.32);
    // 岬広場 obelisk plinth
    add(-14.5, 286.0, 0.72, 0.72);
  }

  _buildAll(b) {
    // --- East side of Ekimae-dori ---
    this._buildSobaKurita(b);        // 1862 + NE parking lot
    this._buildLiondoKirei(b);       // 2676
    this._buildWasedaZemi(b);        // 160
    this._buildMatsubaShokudo(b);    // 3394
    this._buildKomiyaFujiya(b);      // 1236 (+2912)
    this._buildYuka(b);              // 3539 (+1772)
    this._buildIwakamiSaketen(b);    // 1228
    this._buildTaniYakkyoku(b);      // 2153
    this._buildKyowaShoken(b);       // 1291
    this._buildToshinYobiko(b);      // 730
    this._buildEuroGableOffice(b);   // 2837
    this._buildRestaurantTsuru(b);   // 3114
    this._buildYoroNoTaki(b);        // 2097 (Gion-dori)

    // --- West side of Ekimae-dori + Gateway Arch + Koban ---
    this._buildRentacycle(b);        // 1804 + tan brick screen wall + bikes + post box
    this._buildSevenEleven(b);       // 555 + towering 7&i pole at (-21.8, 44.6)
    this._buildEkimaeIchibangaiArch(b); // Split twin-cantilever perforated-metal arch
    this._buildGyosai(b);            // 4908
    this._buildHorumonDamashii(b);   // 2696 + white cylindrical stair tower
    this._buildOldSanomaruShop(b);   // 1400
    this._buildTokyodo(b);           // 1314
    this._buildAiSeminar(b);         // 356
    this._buildEkimaeKoban(b);       // 1492

    // --- City Hall front / Takasago-cho Chuo-dori ---
    this._buildKashimayaBldg(b);     // 56 & 62
    this._buildSanoMiraikan(b);      // 166
    this._buildTochigiBank(b);       // 69
    this._buildAizawaDenki(b);       // 1674
    this._buildMarumiyaAxis(b);      // 174
    this._buildMisakiHiroba(b);      // Pocket park + obelisk monument
  }

  // -------------------------------------------------------------------------
  // 1862: 手打ちそば くりた (t05701.jpg, t05705.jpg)
  // -------------------------------------------------------------------------
  _buildSobaKurita(b) {
    const y0 = this._gy(10.85, 47.98);
    // Main 3F pale grey volume
    b.box('matte', 10.9, y0 - SINK, 47.9, 14.4, 10.7 + SINK, 7.2, '#cfd0d2');
    // Flat parapet cap
    b.box('matte', 10.9, y0 + 10.7, 47.9, 14.6, 0.35, 7.4, '#747b80');

    // Projecting dusty-pink 3F south-west bay (x=3.1..6.6, z=47.3..51.8)
    b.box('tile', 4.85, y0 - SINK, 49.55, 3.5, 10.9 + SINK, 4.5, '#c8a9ab');
    // Curved dusty-pink 3F gable arch crown on west facade
    const archShape = new THREE.Shape();
    archShape.moveTo(-2.25, 0);
    archShape.lineTo(-2.25, 1.45);
    archShape.absarc(0, 0.25, 2.55, Math.PI - 0.5, 0.5, true);
    archShape.lineTo(2.25, 0);
    archShape.closePath();
    b.extrude('tile', archShape, 0.9, 3.1, y0 + 9.45, 49.55, '#c8a9ab', 0, Math.PI * 0.5, 0, 0.35);
    // Recessed arched loggia shadow void under 3F arch
    b.boxCenter('matte', 3.15, y0 + 8.65, 49.55, 0.25, 2.2, 3.4, '#5a4e50');
    b.windowPane(3.22, y0 + 8.45, 49.55, 2.6, 1.9, 'w', '#2c2826', '#2e3a46');

    // Curved 2F projecting dusty-pink balcony with black wrought-iron picket railing
    const balcShape = new THREE.Shape();
    balcShape.moveTo(0, -2.05);
    balcShape.quadraticCurveTo(-1.45, 0, 0, 2.05);
    balcShape.lineTo(0.45, 2.05);
    balcShape.lineTo(0.45, -2.05);
    balcShape.closePath();
    b.extrude('matte', balcShape, 0.82, 3.15, y0 + 5.75, 49.55, '#c8a9ab', -Math.PI / 2, 0, 0);
    // Curved 3F balcony lip
    b.extrude('matte', balcShape, 0.38, 3.15, y0 + 7.25, 49.55, '#c8a9ab', -Math.PI / 2, 0, 0);
    // Wrought-iron railings along bow front (3F & 2F)
    const bowPts = [];
    for (let i = 0; i <= 8; i++) {
      const t = (i / 8) * 2 - 1;
      bowPts.push([3.15 - (1 - t * t) * 0.72, 49.55 + t * 1.95]);
    }
    for (let i = 0; i < bowPts.length - 1; i++) {
      b.railing(bowPts[i][0], bowPts[i][1], bowPts[i + 1][0], bowPts[i + 1][1], y0 + 7.63, 0.92, '#1f2124', 0.22);
      b.railing(bowPts[i][0], bowPts[i][1], bowPts[i + 1][0], bowPts[i + 1][1], y0 + 3.92, 0.82, '#1f2124', 0.22);
    }
    // Lower 2F projecting dusty-pink fascia beam above 1F entrance
    b.box('tile', 3.45, y0 + 3.2, 49.55, 1.35, 0.78, 4.45, '#c8a9ab');

    // North-west flat pale grey 2F & 3F windows + exterior AC unit
    b.windowPane(3.68, y0 + 5.0, 45.9, 2.2, 1.35, 'w', '#707478', '#3c5264');
    b.windowPane(3.68, y0 + 8.35, 45.9, 2.2, 1.35, 'w', '#707478', '#3c5264');
    b.box('matte', 3.42, y0 + 4.35, 47.4, 0.35, 0.56, 0.76, '#e2e4e6');

    // North side wall facing Station Plaza parking lot (t05701.jpg left!)
    // Dusty-pink (#b89497) 3F stepped top parapet band wrapping along upper-left corner
    b.box('tile', 5.4, y0 + 9.15, 44.24, 3.6, 1.65, 0.24, '#b89497');
    b.box('tile', 5.4, y0 + 10.72, 44.20, 3.7, 0.36, 0.28, '#9e7c80');
    b.box('matte', 11.4, y0 + 10.70, 44.22, 12.6, 0.28, 0.24, '#7d8388');
    // 3F dark-framed sliding window + subtle 2F window on north wall
    b.windowPane(7.9, y0 + 8.25, 44.26, 2.4, 1.38, 'n', '#2c2826', '#2e3e4c');
    b.windowPane(7.9, y0 + 5.0, 44.26, 2.0, 1.18, 'n', '#52565a', '#384a5a');
    // Subtle pale-grey ALC panel vertical & horizontal seam lines across north wall
    for (const sx of [6.9, 9.7, 12.5, 15.3]) {
      b.box('matte', sx, y0 + 0.1, 44.27, 0.06, 10.5, 0.04, '#b2b6ba');
    }
    b.box('matte', 10.9, y0 + 3.55, 44.27, 14.3, 0.06, 0.04, '#b2b6ba');
    b.box('matte', 10.9, y0 + 7.05, 44.27, 14.3, 0.06, 0.04, '#b2b6ba');

    // 1F dark wood storefront & white horizontal そば noren
    b.box('matte', 3.65, y0 - 0.1, 47.9, 0.35, 3.3, 6.8, '#2d231d');
    b.boxCenter('glass', 3.44, y0 + 1.45, 47.6, 0.08, 2.1, 4.6, '#483b2c');
    // Dark mini-eave over 1F entrance
    b.box('matte', 3.12, y0 + 2.75, 47.9, 0.95, 0.18, 6.9, '#332721', 0, 0, -0.18);
    // White noren
    b.doubleSign('matte', makeNorenCanvas('#f2f0ea', '#201c1a', 4, '手打そば'), '#f2f0ea', 2.86, y0 + 2.18, 48.2, 2.55, 0.78, -Math.PI * 0.5);
    // Calligraphic dark-wood 'くりた' sign on 2F pink fascia
    b.sign('emis', makeTextSign('#2f241e', '#e8dcc4', 'くりた', { sub: '手打ちそば', serif: true, border: '#b69872', w: 384, h: 160 }), '#2f241e', 2.74, y0 + 3.6, 49.55, 2.35, 0.96, -Math.PI * 0.5);
    // White box wall sign on SW corner
    b.sign('emis', makeTextSign('#f4f2ec', '#22201e', 'くりた', { border: '#44403c', w: 256, h: 128 }), '#f4f2ec', 2.95, y0 + 2.65, 51.35, 0.72, 0.52, -Math.PI * 0.5);
    // Yellow stand banner 'カレー南蛮 くりた'
    b.noboriFlag(2.55, y0, 49.9, makeVerticalSign('#e6be24', '#261e14', ['カ', 'レ', 'ー', '南', '蛮'], { border: '#a8281c', w: 128, h: 384 }), '#e6be24', -Math.PI * 0.5);

    // Adjacent NE corner lot: white pipe-fenced 'くりた専用駐車場' + clipped hedge (x=3.5..17.5, z=36.0..44.0)
    const py = this._gy(10.0, 40.0);
    b.railing(3.6, 36.2, 17.2, 36.2, py, 0.92, '#eaeced', 1.2);
    b.railing(3.6, 36.2, 3.6, 40.4, py, 0.92, '#eaeced', 1.2);
    b.railing(3.6, 41.8, 3.6, 44.0, py, 0.92, '#eaeced', 1.0);
    // Low clipped evergreen hedge tucked behind white steel fence edge
    b.box('matte', 10.6, py, 36.75, 11.4, 0.68, 0.72, '#3d5c32');
    // Green-and-white 'おそば・手打ちうどん くりた専用駐車場' sign facing NORTH onto plaza
    const parkSign = makeTextSign('#eef5f0', '#185e3a', 'おそば・手打ちうどん', { sub: 'くりた専用駐車場', border: '#185e3a', w: 512, h: 144 });
    b.sign('matte', parkSign, '#eef5f0', 7.6, py + 1.15, 36.10, 4.1, 1.05, Math.PI);
  }

  // -------------------------------------------------------------------------
  // 2676: ライオン堂 Ki-re-i (t05701.jpg, t05705.jpg, t05706.jpg)
  // -------------------------------------------------------------------------
  _buildLiondoKirei(b) {
    const y0 = this._gy(10.96, 55.27);
    // Crisp white 2F upper volume (h=8.0m, distinctly lower than 3F くりた)
    b.box('matte', 10.9, y0 - SINK, 55.24, 14.0, 8.0 + SINK, 6.2, '#e8eaed');
    b.box('matte', 10.9, y0 + 8.0, 55.24, 14.2, 0.25, 6.4, '#84898c');
    // Two narrow vertical dark-framed 2F windows on west face + one on south flank
    b.windowPane(3.88, y0 + 5.95, 53.75, 0.68, 1.85, 'w', '#3c3632', '#344656');
    b.windowPane(3.88, y0 + 5.95, 56.65, 0.68, 1.85, 'w', '#3c3632', '#344656');
    b.windowPane(6.2, y0 + 5.95, 58.35, 0.68, 1.85, 's', '#3c3632', '#344656');

    // Tall warm taupe-brown stone-clad 1F projecting portal frame (~4.2m tall)
    b.box('tile', 4.05, y0 - SINK, 55.24, 1.25, 4.35 + SINK, 6.38, '#8c7b6e');
    // Recessed clear glass storefront inside stone portal
    b.boxCenter('glass', 3.55, y0 + 1.65, 55.24, 0.14, 3.05, 4.7, '#34444e');
    // Slim crimson-red inner door portal frame
    b.box('metal', 3.44, y0, 54.45, 0.12, 2.75, 0.12, '#9b2c2a');
    b.box('metal', 3.44, y0, 56.05, 0.12, 2.75, 0.12, '#9b2c2a');
    b.box('metal', 3.44, y0 + 2.66, 55.25, 0.12, 0.12, 1.72, '#9b2c2a');
    // Side white vertical wall lamps on portal piers
    b.boxCenter('lamp', 3.38, y0 + 1.95, 52.45, 0.14, 0.56, 0.16, '#fff8e8');
    b.boxCenter('lamp', 3.38, y0 + 1.95, 58.05, 0.14, 0.56, 0.16, '#fff8e8');
    // 'ライオン堂 ki・re・i' metallic script on stone lintel
    b.sign('emis', makeTextSign('#7d6c5f', '#f4f0ea', 'ki・re・i', { sub: 'ライオン堂', serif: true, w: 512, h: 144 }), '#7d6c5f', 3.39, y0 + 3.68, 55.24, 3.8, 0.96, -Math.PI * 0.5);
  }

  // -------------------------------------------------------------------------
  // 160: W早稲田ゼミ 佐野校 (t05703.jpg, t05706.jpg)
  // -------------------------------------------------------------------------
  _buildWasedaZemi(b) {
    const y0 = this._gy(13.13, 78.56);
    // North lower 2F wing (x=5.2..20.0, z=67.0..82.0, h=7.4m)
    b.box('tile', 12.6, y0 - SINK, 74.5, 14.8, 7.4 + SINK, 15.0, '#766960');
    // South taller 3F parapet tower wing (x=5.0..20.0, z=81.5..92.0, h=10.6m)
    b.box('tile', 12.5, y0 - SINK, 86.75, 15.0, 10.6 + SINK, 10.5, '#766960');
    // Light beige/tan tile band on south cheek
    b.box('tile', 12.5, y0 + 6.8, 91.92, 14.8, 3.2, 0.25, '#b7a28c');
    // Flat roof caps
    b.box('matte', 12.6, y0 + 7.4, 74.5, 15.0, 0.25, 15.2, '#6a6966');
    b.box('matte', 12.5, y0 + 10.6, 86.75, 15.2, 0.28, 10.7, '#6a6966');

    // 2F dark-framed horizontal windows on north wing
    for (const z of [70.2, 74.6, 79.0]) {
      b.windowPane(5.18, y0 + 5.1, z, 2.8, 1.55, 'w', '#36322f', '#324454');
    }
    // Recessed dark shadowed 1F entrance portico
    b.box('matte', 5.2, y0 - 0.1, 86.2, 1.4, 3.2, 7.8, '#282422');
    b.boxCenter('glass', 5.75, y0 + 1.5, 86.2, 0.1, 2.8, 6.2, '#3a4652');
    // Columns along portico
    for (const z of [82.6, 86.2, 89.8]) {
      b.box('tile', 4.9, y0 - 0.1, z, 0.48, 3.4, 0.48, '#766960');
    }
    // Large royal-blue 'W' + silver '早稲田ゼミ' sign on tall 3F west face
    b.sign('emis', makeWasedaLogoSign(), '#766960', 4.96, y0 + 8.65, 86.8, 7.2, 2.6, -Math.PI * 0.5);
    // Vertical blue/red 'W 絶対合格' banner
    b.noboriFlag(4.45, y0, 89.6, makeVerticalSign('#1b4a9c', '#f4f4f0', ['絶', '対', '合', '格'], { border: '#c82a24', w: 128, h: 384 }), '#1b4a9c', -Math.PI * 0.5);
  }

  // -------------------------------------------------------------------------
  // 3394: 松葉食堂 (t05703.jpg, t05706.jpg, t05708.jpg)
  // -------------------------------------------------------------------------
  _buildMatsubaShokudo(b) {
    const y0 = this._gy(10.04, 95.67);
    // 2F pale dusty-peach horizontal siding body
    b.box('ribbed', 10.1, y0 - SINK, 95.65, 13.7, 6.3 + SINK, 5.4, '#dcc2b6');
    // Front triangular gable parapet peak facing west
    b.gableRoof('matte', 10.1, y0 + 6.25, 95.65, 13.7, 5.4, 1.35, '#dcc2b6', 'x', 0.05);
    b.gableRoof('matte', 10.1, y0 + 6.35, 95.65, 13.9, 5.6, 1.45, '#8b847e', 'x', 0.22);
    // Dark brown brick mosaic 1F waist wall
    b.box('tile', 3.45, y0 - SINK, 95.65, 0.5, 1.2 + SINK, 5.3, '#6e463a');
    b.boxCenter('glass', 3.28, y0 + 1.45, 95.65, 0.08, 1.9, 3.8, '#383028');
    // 2F sliding window + rail + AC
    b.windowPane(3.23, y0 + 4.95, 95.65, 2.6, 1.25, 'w', '#808488', '#3c4850');
    b.railing(3.12, 94.3, 3.12, 97.0, y0 + 4.28, 0.55, '#8c9094', 0.25);
    b.box('matte', 3.05, y0 + 4.15, 97.7, 0.34, 0.54, 0.72, '#e2e2de');
    // Cream-yellow fascia sign
    b.sign('emis', makeMatsubaSign(), '#e6d2a0', 3.18, y0 + 3.45, 95.65, 4.9, 1.28, -Math.PI * 0.5);
    // Red-and-yellow striped scalloped canvas awning
    const aw = makeStripedAwning('#b82824', '#e5c136', 256, 128, 10);
    b.sign('matte', aw, '#b82824', 2.75, y0 + 2.52, 95.65, 4.6, 0.92, -Math.PI * 0.5, -0.58);
    // White 5-panel noren reading '松葉食堂'
    b.doubleSign('matte', makeNorenCanvas('#f4f2ec', '#201b18', 4, '松葉食堂'), '#f4f2ec', 2.72, y0 + 1.95, 95.65, 2.7, 0.78, -Math.PI * 0.5);
    // Pink '佐野ラーメン' nobori flag
    b.noboriFlag(2.25, y0, 93.4, makeVerticalSign('#d9526c', '#ffffff', ['佐', '野', 'ラ', 'ー', 'メ', 'ン'], { w: 128, h: 384 }), '#d9526c', -Math.PI * 0.5);
  }

  // -------------------------------------------------------------------------
  // 1236 (+2912 suppressed): こみやビル（青竹手打ち麺 藤谷） (t05707.jpg, t05708.jpg)
  // -------------------------------------------------------------------------
  _buildKomiyaFujiya(b) {
    const y0 = this._gy(9.19, 110.88);
    // 3F light-grey stone-panel commercial building
    b.box('tile', 9.2, y0 - SINK, 110.88, 14.5, 10.2 + SINK, 8.8, '#c9cac8');
    b.box('matte', 9.2, y0 + 10.2, 110.88, 14.7, 0.3, 9.0, '#6a6d70');
    // Cantilevered 2F & 3F balconies with dark bronze slatted railings
    b.box('matte', 1.62, y0 + 3.45, 110.88, 0.9, 0.32, 8.7, '#b4b6b4');
    b.box('matte', 1.62, y0 + 6.75, 110.88, 0.9, 0.32, 8.7, '#b4b6b4');
    b.railing(1.22, 106.6, 1.22, 115.1, y0 + 3.77, 1.0, '#2c2824', 0.24);
    b.railing(1.22, 106.6, 1.22, 115.1, y0 + 7.07, 1.0, '#2c2824', 0.24);
    // Balcony doors & windows
    for (const z of [108.6, 113.1]) {
      b.windowPane(1.93, y0 + 5.1, z, 2.5, 2.1, 'w', '#36322e', '#2e3e4c');
      b.windowPane(1.93, y0 + 8.4, z, 2.5, 2.1, 'w', '#36322e', '#2e3e4c');
    }
    // 1F bright lemon-yellow 2024+ fascia sign '青竹手打ち麺 藤谷'
    b.boxCenter('glass', 1.9, y0 + 1.45, 110.88, 0.14, 2.6, 7.2, '#3a342a');
    b.sign('emis', makeTextSign('#f2cf2c', '#1e1b18', '青竹手打ち麺 藤谷', { sub: '佐野ラーメン', border: '#c48f10', w: 512, h: 128 }), '#f2cf2c', 1.26, y0 + 3.05, 110.88, 7.6, 1.08, -Math.PI * 0.5);
    // Vertical illuminated white projecting sign '佐野囲碁クラブ' on SW corner
    b.doubleSign('emis', makeVerticalSign('#f2f2ee', '#222428', ['佐', '野', '囲', '碁', 'ク', 'ラ', 'ブ'], { border: '#464a50', w: 128, h: 512 }), '#f2f2ee', 0.85, y0 + 5.75, 114.65, 0.62, 2.95, 0);
  }

  // -------------------------------------------------------------------------
  // 3539 (+1772 south wing): 優華 (t05707.jpg, t05713.jpg)
  // -------------------------------------------------------------------------
  _buildYuka(b) {
    const y0 = this._gy(8.22, 126.38);
    // North main gabled 2F volume (z=123.5..128.9)
    b.box('matte', 8.5, y0 - SINK, 126.2, 13.2, 6.1 + SINK, 5.4, '#e8e6e0');
    b.gableRoof('matte', 8.5, y0 + 6.08, 126.2, 13.2, 5.4, 1.55, '#e8e6e0', 'x', 0.04);
    b.gableRoof('tile', 8.5, y0 + 6.18, 126.2, 13.4, 5.65, 1.62, '#6a6c6e', 'x', 0.25);
    // Attached south balcony wing (id=1772, z=128.8..132.4)
    b.box('matte', 8.3, y0 - SINK, 130.6, 13.0, 5.4 + SINK, 3.6, '#e6e4de');
    b.gableRoof('tile', 8.3, y0 + 5.4, 130.6, 13.2, 3.9, 1.25, '#5a5e62', 'x', 0.25);
    b.railing(1.75, 128.9, 1.75, 132.2, y0 + 3.25, 0.9, '#5e6266', 0.26);
    // 1F dark wood arched transom entrance + yellow fascia sign
    b.boxCenter('matte', 1.88, y0 + 1.55, 126.2, 0.14, 2.75, 4.4, '#443228');
    b.sign('emis', makeTextSign('#e6d242', '#a8221c', '優華', { sub: 'ラーメン・中華料理', border: '#c48f10', w: 512, h: 128 }), '#e6d242', 1.82, y0 + 3.35, 126.2, 4.8, 1.12, -Math.PI * 0.5);
    // White vertical signboard '優華' on SW corner
    b.doubleSign('emis', makeVerticalSign('#f4f2ec', '#28221e', ['優', '華'], { border: '#a8221c', w: 128, h: 320 }), '#f4f2ec', 1.45, y0 + 2.65, 128.95, 0.52, 1.75, 0);
    // Barber pole hint next to vertical sign
    b.cyl('lamp', 1.45, y0 + 0.9, 129.35, 0.11, 0.11, 0.9, 10, '#e8eef8');
  }

  // -------------------------------------------------------------------------
  // 1228: Fruits & Wine 岩上酒店 (t05712.jpg, t05713.jpg, t05714.jpg)
  // -------------------------------------------------------------------------
  _buildIwakamiSaketen(b) {
    const y0 = this._gy(8.38, 152.71);
    // 3F pale icy-blue horizontal lap-siding main box
    b.box('ribbed', 8.0, y0 - SINK, 153.0, 14.2, 7.6 + SINK, 9.6, '#d9e3eb');
    // Asymmetrical stepped peaked gable facing west
    const gShape = new THREE.Shape();
    gShape.moveTo(-4.85, 0);
    gShape.lineTo(-4.85, 0.45);
    gShape.lineTo(-1.35, 2.55);
    gShape.lineTo(4.85, 0.35);
    gShape.lineTo(4.85, 0);
    gShape.closePath();
    b.extrude('ribbed', gShape, 14.2, 0.9, y0 + 7.55, 153.0, '#d9e3eb', 0, Math.PI * 0.5, 0, 0.32);
    // Dark slate roof planes on top
    b.box('matte', 8.0, y0 + 8.85, 150.0, 14.7, 0.22, 4.4, '#545b61', 0, 0.52, 0);
    b.box('matte', 8.0, y0 + 8.92, 155.1, 14.7, 0.22, 6.8, '#545b61', 0, -0.34, 0);

    // Projecting white 1F wraparound canopy (west + south faces)
    b.box('matte', 0.45, y0 + 2.85, 153.0, 1.3, 0.85, 10.6, '#f2f4f6');
    b.box('matte', 8.0, y0 + 2.85, 158.05, 15.6, 0.85, 1.3, '#f2f4f6');
    // Small triangular mini-gable pediment hoods above both corner doorways
    b.gableRoof('matte', 0.15, y0 + 3.65, 155.6, 1.3, 2.6, 0.95, '#d9e3eb', 'x', 0.08);
    b.gableRoof('matte', 10.8, y0 + 3.65, 158.2, 2.6, 1.3, 0.95, '#d9e3eb', 'z', 0.08);
    // Sea-green canvas awnings
    b.boxCenter('matte', -0.1, y0 + 2.62, 152.2, 1.25, 0.14, 5.2, '#2c8a72', 0, 0, -0.35);
    b.boxCenter('matte', 6.4, y0 + 2.62, 158.65, 6.8, 0.14, 1.25, '#2c8a72', 0, 0.35, 0);
    // Orange 'Fruits & Wine' over teal '岩上酒店' fascia on SOUTH face
    b.sign('emis', makeIwakamiFascia(), '#f0f3f5', 6.4, y0 + 3.32, 158.72, 6.4, 1.48, 0);
    // Tall dark vertical lettering '酒 果実 乾物' on west wall
    b.sign('matte', makeVerticalSign('#d9e3eb', '#2a2a2e', ['酒', '果', '実', '乾', '物'], { serif: true, w: 128, h: 480 }), '#d9e3eb', 0.84, y0 + 6.4, 154.5, 1.15, 3.85, -Math.PI * 0.5);
    // White windows + recessed 3F south gallery
    b.windowPane(0.88, y0 + 5.7, 151.6, 1.2, 1.8, 'w', '#f0f2f4', '#384c5e');
    b.windowPane(6.2, y0 + 5.8, 157.82, 4.6, 1.9, 's', '#f0f2f4', '#2e4050');
    // Vending machine + colorful fruit crate stack
    b.vendingMachine(0.2, y0, 148.6, 'w', '#f0f2f4', '#1d5aa6');
    b.box('matte', 0.45, y0, 151.2, 0.65, 0.85, 1.2, '#e68c28');
    b.box('matte', 0.45, y0 + 0.85, 151.2, 0.62, 0.45, 1.0, '#d8b42c');
  }

  // -------------------------------------------------------------------------
  // 2153: タニ薬局 (t05710.jpg, t05714.jpg)
  // -------------------------------------------------------------------------
  _buildTaniYakkyoku(b) {
    const y0 = this._gy(6.63, 179.87);
    const pts = [[7.51, 173.59], [11.6, 173.71], [11.24, 184.74], [-0.07, 184.26], [0.05, 180.66]];
    b.polyPrism('matte', pts, y0 - SINK, y0 + 9.6, '#cca89b');
    // Shallow hipped metal roof slab
    b.polyPrism('matte', pts, y0 + 9.6, y0 + 10.2, '#7b8082');
    // Projecting horizontal belt bands
    b.box('matte', 5.8, y0 + 3.45, 184.55, 11.4, 0.25, 0.3, '#b89486');
    // Windows on north-west angled facade & west facade
    b.windowPane(3.6, y0 + 5.65, 177.2, 1.8, 1.6, 'n', '#3c3632', '#324250');
    b.windowPane(3.6, y0 + 8.15, 177.2, 1.8, 1.6, 'n', '#3c3632', '#324250');
    b.windowPane(0.0, y0 + 5.65, 182.4, 1.8, 1.6, 'w', '#3c3632', '#324250');
    // 'タニ薬局' signage on north/west chamfer face facing intersection
    b.sign('emis', makeTextSign('#cca89b', '#3a2c26', 'タニ薬局', { w: 480, h: 128 }), '#cca89b', 4.1, y0 + 3.55, 176.6, 4.4, 1.15, -Math.PI * 0.75);
    // Wide dark-aluminum sliding doors
    b.boxCenter('glass', 4.3, y0 + 1.45, 176.8, 3.8, 2.5, 0.14, '#2c363e', -Math.PI * 0.75);
    // Small yellow '漢方相談' stand sign
    b.box('matte', 1.4, y0, 178.4, 0.48, 1.15, 0.42, '#e8c42c');
  }

  // -------------------------------------------------------------------------
  // 1291: 共和証券 佐野支店 (t05703.jpg, t05710.jpg, t05717.jpg, t05802.jpg)
  // -------------------------------------------------------------------------
  _buildKyowaShoken(b) {
    const y0 = this._gy(7.28, 201.71);
    // Main 4F dark chocolate-brown ceramic brick-tile tower
    b.box('tile', 6.8, y0 - SINK, 201.1, 14.2, 12.2 + SINK, 9.8, '#4a3833');
    // Light grey/cream granite 1F lobby base
    b.box('matte', 6.8, y0 - SINK, 201.1, 14.35, 3.5 + SINK, 9.95, '#d9d8d4');
    // Rear cream service wing (east side)
    b.box('matte', 12.6, y0 - SINK, 200.0, 4.2, 13.8 + SINK, 7.6, '#d6d0c4');
    // Iconic cantilevered overhanging 4F parapet crown projecting ~1.2m west!
    b.box('tile', 5.8, y0 + 11.4, 201.1, 16.0, 3.4, 10.35, '#4a3833');
    b.box('matte', 5.8, y0 + 14.8, 201.1, 16.2, 0.25, 10.55, '#3b2c28');
    // 4 small white floodlight arms along top west edge
    for (const z of [197.4, 199.8, 202.4, 204.8]) {
      b.boxCenter('lamp', -2.35, y0 + 15.05, z, 0.28, 0.16, 0.22, '#fff8e8');
    }
    // Crisp white bold '共和証券' lettering on North, West, and South faces of crown!
    const kwSign = makeTextSign('#4a3833', '#f4f2ee', '共和証券', { w: 512, h: 144 });
    b.sign('emis', kwSign, '#4a3833', -2.24, y0 + 13.1, 201.1, 8.2, 2.2, -Math.PI * 0.5);
    b.sign('emis', kwSign, '#4a3833', 5.8, y0 + 13.1, 195.88, 7.6, 2.1, Math.PI);
    b.sign('emis', kwSign, '#4a3833', 5.8, y0 + 13.1, 206.32, 7.6, 2.1, 0);

    // Wide dark-framed reflective windows on 2F & 3F west face
    for (const fy of [5.45, 8.95]) {
      for (const z of [198.4, 203.6]) {
        b.windowPane(-0.34, y0 + fy, z, 3.2, 2.05, 'w', '#2c2624', '#30485e');
      }
      b.windowPane(3.8, y0 + fy, 196.18, 2.2, 1.8, 'n', '#2c2624', '#30485e');
      b.windowPane(3.8, y0 + fy, 206.02, 2.2, 1.8, 's', '#2c2624', '#30485e');
    }
    // 1F entrance glass & blue plaque
    b.boxCenter('glass', -0.4, y0 + 1.65, 201.1, 0.14, 2.9, 5.2, '#2d4052');
    b.sign('matte', makeTextSign('#1b4a9c', '#ffffff', '共和証券', { w: 256, h: 96 }), '#1b4a9c', -0.45, y0 + 1.7, 204.5, 1.4, 0.55, -Math.PI * 0.5);
  }

  // -------------------------------------------------------------------------
  // 730: 東進衛星予備校 佐野駅前校 (t05717.jpg, t05719.jpg)
  // Strictly shorter than 14.8m 共和証券 (~11.4m gable peak!)
  // -------------------------------------------------------------------------
  _buildToshinYobiko(b) {
    const y0 = this._gy(7.07, 212.13);
    // 3F pale dusty-pink/beige stucco main body
    b.box('matte', 7.1, y0 - SINK, 212.1, 15.2, 9.6 + SINK, 10.2, '#ddd3cd');
    // West-facing gable (~11.4m ridge peak)
    b.gableRoof('matte', 7.1, y0 + 9.55, 212.1, 15.2, 10.2, 1.85, '#ddd3cd', 'x', 0.05);
    b.gableRoof('matte', 7.1, y0 + 9.65, 212.1, 15.5, 10.5, 1.95, '#727579', 'x', 0.28);

    // 1F white roller-shutter frontage
    b.boxCenter('ribbed', -0.54, y0 + 1.45, 212.1, 0.16, 2.8, 8.8, '#e6e6e4');
    // Three signature triangular pitched emerald-green entrance canopies!
    for (const z of [209.1, 212.1, 215.1]) {
      b.gableRoof('matte', -1.25, y0 + 2.82, z, 1.65, 2.55, 0.85, '#2e845c', 'x', 0.06);
      b.boxCenter('glass', -1.9, y0 + 3.05, z, 0.08, 0.55, 2.0, '#c8e0d8');
    }
    // Large emerald-green horizontal billboard on 2F west wall
    b.sign('emis', makeTextSign('#2e845c', '#f6f8f4', '東進衛星予備校', { sub: '佐野駅前校', border: '#1d5a3e', w: 512, h: 144 }), '#2e845c', -0.58, y0 + 6.3, 212.1, 6.2, 1.85, -Math.PI * 0.5);
    // Vertical green projecting blade sign on SW corner
    b.doubleSign('emis', makeVerticalSign('#2e845c', '#ffffff', ['東', '進', '衛', '星', '予', '備', '校'], { w: 128, h: 512 }), '#2e845c', -1.05, y0 + 6.2, 217.0, 0.65, 3.2, 0);
  }

  // -------------------------------------------------------------------------
  // 2837: 欧州切妻オフィス (t05717.jpg, t05719.jpg)
  // -------------------------------------------------------------------------
  _buildEuroGableOffice(b) {
    const y0 = this._gy(3.25, 223.32);
    // 3F pale off-white office mass
    b.box('matte', 3.25, y0 - SINK, 223.32, 8.2, 8.4 + SINK, 10.0, '#dddad6');
    // Steep twin-stepped Euro gable facing west (~11.2m ridge)
    b.gableRoof('matte', 3.25, y0 + 8.35, 223.32, 8.2, 10.0, 2.85, '#dddad6', 'x', 0.06);
    b.gableRoof('matte', 3.25, y0 + 8.45, 223.32, 8.5, 10.4, 2.95, '#6a6c6f', 'x', 0.28);
    // Deep dark chocolate-brown 1F cantilevered fascia canopy
    b.box('matte', -1.25, y0 + 2.95, 223.32, 1.2, 0.72, 10.2, '#332a25');
    b.boxCenter('ribbed', -0.9, y0 + 1.45, 223.32, 0.14, 2.8, 8.6, '#b8b4ae');
    // Tall narrow white-framed 2F windows + recessed 3F arched gable window
    for (const z of [220.4, 223.3, 226.2]) {
      b.windowPane(-0.88, y0 + 5.7, z, 1.15, 2.15, 'w', '#f0f0ec', '#32404e');
    }
    b.windowPane(-0.88, y0 + 9.15, 223.3, 1.35, 1.65, 'w', '#f0f0ec', '#2e3c4a');
    b.railing(-1.08, 224.8, -1.08, 227.6, y0 + 4.45, 0.85, '#242426', 0.22);
    // Red-and-white pokka Sapporo vending machine at SW corner
    b.vendingMachine(-1.25, y0, 227.6, 'w', '#f2f0ec', '#c82422');
  }

  // -------------------------------------------------------------------------
  // 3114: CHINA RESTAURANT TSURU (t05802.jpg)
  // -------------------------------------------------------------------------
  _buildRestaurantTsuru(b) {
    const y0 = this._gy(3.46, 261.52);
    // 1F-2F mottled warm red-brown brick masonry
    b.box('tile', 3.45, y0 - SINK, 261.52, 10.1, 6.6 + SINK, 7.6, '#8c574a');
    // Steep cream-stucco 3F gable attic facing west
    b.gableRoof('matte', 3.45, y0 + 6.55, 261.52, 10.1, 7.6, 4.05, '#e5e0d4', 'x', 0.06);
    b.gableRoof('matte', 3.45, y0 + 6.65, 261.52, 10.4, 8.0, 4.2, '#4f5459', 'x', 0.34);
    // Dark Tudor half-timber bargeboards & horizontal beam
    b.box('matte', -1.64, y0 + 6.5, 261.52, 0.16, 0.26, 7.8, '#4a382c');
    b.box('matte', -1.64, y0 + 3.4, 261.52, 0.16, 0.26, 7.8, '#4a382c');
    // White cross-mullioned casement windows + semicircular arched fanlight in 3F gable
    b.windowPane(-1.62, y0 + 8.15, 261.52, 1.9, 1.75, 'w', '#f2f0ea', '#4a6070');
    b.cylCenter('metal', -1.66, y0 + 9.15, 261.52, 0.72, 0.72, 0.12, 12, '#f2f0ea', 0, 0, Math.PI * 0.5);
    b.cylCenter('glass', -1.7, y0 + 9.15, 261.52, 0.58, 0.58, 0.08, 12, '#4a6070', 0, 0, Math.PI * 0.5);
    // 2F mullioned windows & projecting dark wood balcony
    b.windowPane(-1.62, y0 + 5.05, 259.6, 1.65, 1.45, 'w', '#f2f0ea', '#384654');
    b.windowPane(-1.62, y0 + 5.05, 263.4, 1.65, 1.45, 'w', '#f2f0ea', '#384654');
    b.box('matte', -2.05, y0 + 3.35, 261.52, 0.9, 0.22, 6.2, '#4a382c');
    b.railing(-2.45, 258.6, -2.45, 264.4, y0 + 3.57, 0.95, '#4a382c', 0.24);
    // Iconic blue-green oval crest plaque 'CHINA RESTAURANT TSURU'
    b.sign('emis', makeTsuruCrest(), '#285e68', -2.52, y0 + 4.05, 261.52, 2.35, 1.38, -Math.PI * 0.5);
    // 1F entrance
    b.windowPane(-1.62, y0 + 1.55, 261.52, 2.8, 2.1, 'w', '#4a382c', '#3c342c');
  }

  // -------------------------------------------------------------------------
  // 2097: 養老乃瀧 佐野駅前店 (Gion-dori south side, t05715.jpg)
  // -------------------------------------------------------------------------
  _buildYoroNoTaki(b) {
    const y0 = this._gy(40.31, 180.83);
    // White 3F izakaya building facing North (-Z) onto Gion-dori
    b.box('matte', 40.3, y0 - SINK, 180.8, 9.0, 10.4 + SINK, 11.4, '#e8eaed');
    b.box('matte', 40.3, y0 + 10.4, 180.8, 9.2, 0.28, 11.6, '#54585c');
    // Recessed arched 3F terrace openings on north facade
    b.boxCenter('matte', 40.3, y0 + 8.35, 175.05, 7.6, 2.55, 0.35, '#4a4c50');
    // Two arched spandrel piers framing twin recessed terraces
    for (const x of [36.3, 40.3, 44.3]) {
      b.box('matte', x, y0 + 6.95, 174.92, 0.95, 3.45, 0.45, '#e8eaed');
    }
    b.railing(36.7, 174.9, 43.9, 174.9, y0 + 6.98, 0.95, '#282a2e', 0.22);
    // 2F windows with iron rails
    for (const x of [38.2, 42.4]) {
      b.windowPane(x, y0 + 5.15, 175.08, 2.1, 1.55, 'n', '#2c2e32', '#344250');
      b.railing(x - 1.15, 174.82, x + 1.15, 174.82, y0 + 4.35, 0.72, '#242629', 0.2);
    }
    // 1F dark wood trim + tiled mini-eave + cream horizontal fascia '養老乃瀧'
    b.box('matte', 40.3, y0 - 0.1, 175.0, 8.6, 3.0, 0.35, '#2d241e');
    b.box('matte', 40.3, y0 + 2.85, 174.55, 9.1, 0.24, 1.15, '#3b3e42', 0, -0.25, 0);
    b.sign('emis', makeTextSign('#e3d6be', '#221c18', '養老乃瀧', { serif: true, border: '#2a221c', w: 512, h: 128 }), '#e3d6be', 40.3, y0 + 3.62, 174.82, 7.6, 1.35, Math.PI);
    // Tall vertical illuminated white blade sign with red gourd icon!
    b.doubleSign('emis', makeVerticalSign('#f4f2ee', '#221c18', ['養', '老', '乃', '瀧'], { icon: 'gourd', serif: true, border: '#44484e', w: 128, h: 512 }), '#f4f2ee', 35.85, y0 + 6.95, 174.15, 0.92, 4.1, Math.PI * 0.5);
  }

  // -------------------------------------------------------------------------
  // 1804: 佐野市営 佐野駅前レンタサイクル (t05701.jpg, t05705.jpg)
  // -------------------------------------------------------------------------
  _buildRentacycle(b) {
    const y0 = this._gy(-24.96, 49.57);
    // 2F crisp white vertical-ribbed metal siding box
    b.box('ribbed', -25.0, y0 - SINK, 49.6, 11.8, 7.1 + SINK, 9.1, '#ebeef0');
    // Dark-grey shallow roof flashing overhang
    b.box('matte', -25.0, y0 + 7.1, 49.6, 12.2, 0.26, 9.5, '#727679');
    // Wide open dark-interior 1F bicycle garage bay on east frontage (+X)
    b.box('matte', -19.15, y0 - 0.1, 49.6, 0.65, 3.1, 7.6, '#1c1f22');
    // Lintel fascia sign '駐輪場・レンタサイクル'
    b.sign('emis', makeTextSign('#ebeef0', '#1d3a68', '駐輪場・レンタサイクル', { border: '#7a828a', w: 512, h: 96 }), '#ebeef0', -19.0, y0 + 3.45, 49.6, 6.2, 0.78, Math.PI * 0.5);
    // Bold cobalt-blue lettering 'レンタサイクル' on NORTH 2F white ribbed wall (shifted east so pole at -25.8 never blocks it!)
    b.sign('matte', makeTextSign('#ebeef0', '#1d4b8c', 'レンタサイクル', { w: 512, h: 128 }), '#ebeef0', -22.5, y0 + 5.75, 45.0, 5.8, 1.32, Math.PI);
    // Two square aluminum 2F windows on east facade + narrow high window on north
    b.windowPane(-19.06, y0 + 5.35, 47.4, 1.85, 1.25, 'e', '#808890', '#384856');
    b.windowPane(-19.06, y0 + 5.35, 51.6, 1.85, 1.25, 'e', '#808890', '#384856');
    b.windowPane(-20.4, y0 + 5.55, 45.02, 0.95, 0.75, 'n', '#808890', '#384856');

    // Clean 1F pale utility wall & warm tan-brown brick screen corner north of Rentacycle (t05701.jpg right!)
    b.box('matte', -23.9, y0 - SINK, 44.3, 5.6, 4.1 + SINK, 1.5, '#e2e0da');
    b.box('matte', -23.9, y0 + 4.1, 44.3, 5.7, 0.16, 1.6, '#b8b4ac');
    // Subtle dark service plaque on white utility wall
    b.box('matte', -22.3, y0 + 1.85, 43.52, 0.42, 0.58, 0.08, '#2d456b');
    // Warm tan-brown brick screen wall transition joining 555 at x=-26.8
    b.box('tile', -26.85, y0 - SINK, 43.1, 0.42, 4.3 + SINK, 4.0, '#9e826c');
    // Bright red Japan Post mailbox ('〒') in front of white wall & tan brick screen
    b.box('matte', -22.8, y0, 43.05, 0.48, 1.38, 0.48, '#c82622');
    b.box('matte', -22.8, y0 + 1.38, 43.05, 0.54, 0.14, 0.54, '#a61c1a');
    // Rows of parked bicycles along north front & inside east garage bay
    for (let i = 0; i < 5; i++) {
      b.bicycle(-25.4 + i * 1.12, y0, 42.95, 0.12, i % 2 === 0 ? '#2a5a9a' : '#7a7e82');
    }
    for (let i = 0; i < 4; i++) {
      b.bicycle(-19.65, y0, 46.8 + i * 1.45, Math.PI * 0.5, i % 2 === 0 ? '#b8322a' : '#32724c');
    }
  }

  // -------------------------------------------------------------------------
  // 555: セブン-イレブン 佐野駅前店 + Towering 7&i Pole Sign (t05701.jpg, t05702.jpg)
  // -------------------------------------------------------------------------
  _buildSevenEleven(b) {
    const y0 = this._gy(-30.62, 40.77);
    // Clean 1F flat-topped warm tan-brown brick building (h=4.3m, NO stripe on east/north/south, NO green gable!)
    b.box('tile', -32.6, y0 - SINK, 41.2, 11.2, 4.3 + SINK, 10.4, '#9e826c');
    // Flat parapet coping cap
    b.box('matte', -32.6, y0 + 4.3, 41.2, 11.4, 0.22, 10.6, '#b4ada6');
    // Rear west wing south of main store (x=-38.2..-33.2, z=45.6..50.4)
    b.box('tile', -35.7, y0 - SINK, 48.0, 5.0, 4.3 + SINK, 4.8, '#9e826c');
    b.box('matte', -35.7, y0 + 4.3, 48.0, 5.2, 0.22, 5.0, '#b4ada6');

    // Orange-green-red 7-ELEVEN fascia & glass storefront ONLY on its WEST (-X) front face (x < -33)!
    const f7 = make7ElevenFascia();
    b.sign('emis', f7, '#f2eee6', -38.26, y0 + 3.55, 41.2, 10.2, 1.15, -Math.PI * 0.5);
    b.boxCenter('glass', -38.24, y0 + 1.5, 41.2, 0.1, 2.5, 7.6, '#32404a');

    // Towering White Single-Pole '7&i HOLDINGS' Pylon Sign at (-25.8, 43.0), height 13.8m!
    // Rises cleanly above Rentacycle's 7.36m flat white roofline without blocking blue wall lettering.
    const py = this._gy(-25.8, 43.0);
    b.cyl('metal', -25.8, py - SINK, 43.0, 0.22, 0.26, 13.8 + SINK, 12, '#eef0f2');
    // Top horizontal arm hook extending east over flat roof sky gap
    b.box('metal', -24.65, py + 13.65, 43.0, 2.5, 0.24, 0.24, '#eef0f2');
    // Square backlit '7&i' box (front/back faces offset outside box chassis!)
    const f7Logo = make7iPylonLogo();
    b.box('metal', -24.55, py + 10.95, 43.0, 2.1, 2.1, 0.42, '#dcdfe2');
    b.sign('emis', f7Logo, '#f4f5f6', -24.55, py + 12.0, 43.23, 2.02, 2.02, 0);
    b.sign('emis', f7Logo, '#f4f5f6', -24.55, py + 12.0, 42.77, 2.02, 2.02, Math.PI);
    // Lower '銀行 | 酒 | たばこ' sub-plate
    const f7Sub = make7iSubPlate();
    b.box('metal', -24.55, py + 9.45, 43.0, 2.0, 0.68, 0.34, '#dcdfe2');
    b.sign('emis', f7Sub, '#f2f3f5', -24.55, py + 9.79, 43.19, 1.94, 0.64, 0);
    b.sign('emis', f7Sub, '#f2f3f5', -24.55, py + 9.79, 42.81, 1.94, 0.64, Math.PI);
  }

  // -------------------------------------------------------------------------
  // 駅前一番街 Split Twin-Cantilever Perforated-Metal Wing-Arch (t05704.jpg!)
  // -------------------------------------------------------------------------
  _buildEkimaeIchibangaiArch(b) {
    const xGate = -19.2;
    const zNorth = 78.6;
    const zSouth = 82.6;
    const yN = this._gy(xGate, zNorth);
    const yS = this._gy(xGate, zSouth);
    const yBase = Math.min(yN, yS);

    const buildWing = (zPlinth, dirZ, yGround) => {
      // Tapered octagonal dark-grey stone plinth (h=1.65m)
      b.cyl('matte', xGate, yGround - SINK, zPlinth, 0.24, 0.33, 1.65 + SINK, 8, '#727578', 0, Math.PI / 8, 0);
      // Dark bronze vertical name plaque '駅前一番街' facing EAST onto Ekimae-dori
      b.sign('emis', makeVerticalSign('#383430', '#e4d8c0', ['駅', '前', '一', '番', '街'], { serif: true, border: '#9c8664', w: 96, h: 320 }), '#383430', xGate + 0.30, yGround + 0.92, zPlinth, 0.22, 0.72, Math.PI * 0.5);
      // Round brushed-silver steel pole (1.65m -> 4.90m) with flared conical capital collar
      b.cyl('metal', xGate, yGround + 1.65, zPlinth, 0.11, 0.11, 3.25, 12, '#8c9298');
      b.cyl('metal', xGate, yGround + 4.78, zPlinth, 0.30, 0.13, 0.32, 12, '#9ca2a8');
      // Twin small red/orange spot bulbs mounted near the capital base (clearly visible in t05704.jpg!)
      b.cyl('metal', xGate + 0.18, yGround + 4.95, zPlinth + dirZ * 0.22, 0.015, 0.015, 0.36, 6, '#585c60');
      b.sphere('lamp', xGate + 0.18, yGround + 5.34, zPlinth + dirZ * 0.22, 0.065, '#d9482a', 8);
      b.cyl('metal', xGate - 0.18, yGround + 4.95, zPlinth + dirZ * 0.22, 0.015, 0.015, 0.36, 6, '#585c60');
      b.sphere('lamp', xGate - 0.18, yGround + 5.34, zPlinth + dirZ * 0.22, 0.065, '#d9482a', 8);

      // Curved cantilever wing trajectory (leaving ~0.85m open apex gap!)
      const segs = 10;
      const archPtsUpper = [];
      const archPtsLower = [];
      const span = 1.575; // 2.0m half-alley - 0.425m half-gap
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const z = zPlinth + dirZ * (t * span);
        const yU = yBase + 4.96 + Math.sin(t * Math.PI * 0.52) * 1.84;
        const yL = yBase + 4.72 + Math.sin(t * Math.PI * 0.50) * 1.72;
        archPtsUpper.push([xGate, yU, z]);
        archPtsLower.push([xGate, yL, z]);
      }
      // Twin brushed-silver truss ribs flanking canopy width (+X / -X)
      const wHalf = 0.36;
      for (const ox of [-wHalf, wHalf]) {
        b.tube('metal', archPtsUpper.map((p) => [p[0] + ox, p[1], p[2]]), 0.032, 6, '#aeb6be', 14);
        b.tube('metal', archPtsLower.map((p) => [p[0] + ox, p[1], p[2]]), 0.026, 6, '#9098a0', 14);
        // Outward diagonal back-brace knee from capital
        b.tube('metal', [
          [xGate + ox * 0.45, yBase + 4.86, zPlinth],
          [xGate + ox, yBase + 5.42, zPlinth - dirZ * 0.28],
          archPtsUpper[3].map((v, k) => (k === 0 ? v + ox : v)),
        ], 0.025, 6, '#a2aab2', 8);
      }
      // Curved perforated-metal mesh canopy band segments!
      for (let i = 0; i < segs; i++) {
        const p0 = archPtsUpper[i];
        const p1 = archPtsUpper[i + 1];
        const cz = (p0[2] + p1[2]) * 0.5;
        const cy = (p0[1] + p1[1]) * 0.5 + 0.02;
        const dz = p1[2] - p0[2];
        const dy = p1[1] - p0[1];
        const len = Math.hypot(dz, dy);
        const pitch = -Math.atan2(dy, dz);
        const pg = new THREE.PlaneGeometry(wHalf * 2.15, len + 0.02);
        _euler.set(Math.PI * 0.5 + pitch, 0, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _pos.set(xGate, cy, cz);
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);
        b._push('perf', pg, _mat4, null);
      }
    };

    buildWing(zNorth, 1, yN);
    buildWing(zSouth, -1, yS);

    // Single thin horizontal steel tension wire spanning the ~0.85m apex gap!
    const apexY = yBase + 6.72;
    b.cylCenter('metal', xGate, apexY, (zNorth + zSouth) * 0.5, 0.012, 0.012, 0.92, 6, '#d8dee4', Math.PI * 0.5, 0, 0);
  }

  // -------------------------------------------------------------------------
  // 4908: 魚菜（駅前一番街 北角, t05703.jpg, t05704.jpg）
  // -------------------------------------------------------------------------
  _buildGyosai(b) {
    const y0 = this._gy(-23.48, 76.19);
    // Warm ochre/mustard-tan 2F mortar walls
    b.box('matte', -23.48, y0 - SINK, 76.16, 6.2, 5.8 + SINK, 4.4, '#a88f64');
    // Dark charcoal 1F waist wall ('腰壁', #34373b lifted slightly to #3b3e42 so it never crushes pure black)
    b.box('matte', -23.48, y0 - SINK, 76.16, 6.3, 2.55 + SINK, 4.5, '#3b3e42');
    // Gabled roof (facing south alley)
    b.gableRoof('matte', -23.48, y0 + 5.75, 76.16, 6.2, 4.4, 1.65, '#a88f64', 'x', 0.04);
    b.gableRoof('tile', -23.48, y0 + 5.85, 76.16, 6.55, 4.85, 1.75, '#4e463e', 'x', 0.25);

    // Fine vertical wood-slat '面格子' screens on south alley 1F & 2F windows
    b.windowPane(-22.2, y0 + 4.4, 78.36, 2.1, 1.35, 's', '#2f2822', '#26282a');
    b.railing(-23.3, 78.48, -21.1, 78.48, y0 + 3.7, 1.45, '#544a42', 0.14);
    b.windowPane(-22.2, y0 + 1.45, 78.36, 2.3, 1.25, 's', '#2f2822', '#26282a');
    b.railing(-23.4, 78.48, -21.0, 78.48, y0 + 0.85, 1.35, '#544a42', 0.14);

    // --- EAST (+X) Ekimae-dori facade matching t05704.jpg right side ---
    // Wide 2F vertical grey-wood '縦格子' (tate-goshi) window grille ABOVE framed white 魚菜 sign
    b.boxCenter('matte', -20.34, y0 + 4.42, 76.16, 0.06, 1.48, 2.6, '#2e3136');
    for (const ry of [3.74, 4.42, 5.10]) {
      b.boxCenter('matte', -20.28, y0 + ry, 76.16, 0.06, 0.055, 2.66, '#5c5b58');
    }
    for (let z = 74.92; z <= 77.42; z += 0.145) {
      b.boxCenter('matte', -20.26, y0 + 4.42, z, 0.055, 1.50, 0.042, '#787672');
    }
    // Wide 1F vertical grey-wood '縦格子' (tate-goshi) grille BELOW framed white 魚菜 sign
    b.boxCenter('matte', -20.29, y0 + 1.58, 76.16, 0.06, 1.52, 2.48, '#2b2e32');
    for (const ry of [0.88, 1.58, 2.28]) {
      b.boxCenter('matte', -20.23, y0 + ry, 76.16, 0.06, 0.055, 2.54, '#5a5956');
    }
    for (let z = 74.96; z <= 77.36; z += 0.145) {
      b.boxCenter('matte', -20.21, y0 + 1.58, z, 0.055, 1.54, 0.042, '#767470');
    }
    // Two small white square exhaust hoods ('換気扇フード') on NE edge above grilles + utility box
    b.box('matte', -20.20, y0 + 5.12, 75.15, 0.24, 0.36, 0.36, '#e6e8ea');
    b.box('matte', -20.18, y0 + 2.34, 75.15, 0.22, 0.34, 0.34, '#e6e8ea');
    b.box('matte', -20.20, y0 + 1.72, 74.26, 0.18, 0.44, 0.26, '#dcdee0');

    // Crisp white framed '魚菜' signboard on BOTH south alley & east street walls!
    const gs = makeTextSign('#f2f0ea', '#1e1c1a', '魚 菜', { serif: true, border: '#2a2826', w: 384, h: 128 });
    b.sign('emis', gs, '#f2f0ea', -20.22, y0 + 3.06, 76.16, 2.35, 0.72, Math.PI * 0.5);
    b.sign('emis', gs, '#f2f0ea', -22.2, y0 + 3.0, 78.46, 2.1, 0.72, 0);

    // White AC condenser unit behind a low open green bamboo lattice fence ('四つ目垣') along bottom-right edge (clear of arch plinth!)
    b.box('matte', -20.06, y0 + 0.06, 75.88, 0.36, 0.64, 0.88, '#e4e6e2');
    b.cylCenter('metal', -19.87, y0 + 0.38, 75.88, 0.23, 0.23, 0.04, 12, '#3a3e42', 0, 0, Math.PI * 0.5);
    // Open green bamboo 四つ目垣 lattice fence (horizontal + vertical slender bamboo poles, NOT a solid slab)
    for (const pz of [74.25, 75.95, 77.65]) {
      b.cyl('matte', -19.66, y0, pz, 0.042, 0.045, 1.06, 6, '#6a5236');
    }
    for (const hy of [0.22, 0.46, 0.70, 0.94]) {
      b.cylCenter('matte', -19.66, y0 + hy, 75.95, 0.022, 0.022, 3.5, 6, '#849042', Math.PI * 0.5, 0, 0);
    }
    for (let z = 74.45; z <= 77.45; z += 0.28) {
      b.cyl('matte', -19.66, y0, z, 0.020, 0.022, 1.04, 6, '#8b9748');
    }

    // Projecting alley shop signs further west inside 駅前一番街 (authentic depth matching t05704.jpg!)
    const addAlleyBlade = (canvas, bg, x, cy, z, wallZ, w, h) => {
      // Bracket arm to alley wall + cleanly offset double-sided planes facing East & West
      const armZ = (z + wallZ) * 0.5;
      b.boxCenter('metal', x, cy + h * 0.32, armZ, 0.06, 0.06, Math.abs(z - wallZ), '#44484e');
      b.boxCenter('metal', x, cy - h * 0.32, armZ, 0.06, 0.06, Math.abs(z - wallZ), '#44484e');
      b.boxCenter('metal', x, cy, z, 0.08, h + 0.06, w + 0.06, '#3c3e42');
      b.sign('emis', canvas, bg, x + 0.055, cy, z, w, h, Math.PI * 0.5);
      b.sign('emis', canvas, bg, x - 0.055, cy, z, w, h, -Math.PI * 0.5);
    };
    // Right (north) alley side: 酒の店 せつ子 & 若葉
    addAlleyBlade(makeVerticalSign('#f2eee8', '#221c18', ['酒', 'の', '店', 'せ', 'つ', '子'], { serif: true, border: '#b83228', w: 128, h: 512 }), '#f2eee8', -29.2, y0 + 3.65, 79.12, 78.4, 0.56, 2.55);
    addAlleyBlade(makeVerticalSign('#dcd2b6', '#2c3d26', ['若', '葉'], { serif: true, border: '#4e643c', w: 112, h: 320 }), '#dcd2b6', -35.8, y0 + 3.25, 79.22, 78.4, 0.48, 1.85);
    // Left (south) alley side: 肉 & 居酒屋 一龍
    addAlleyBlade(makeTextSign('#f4f2ee', '#b82420', '肉', { border: '#b82420', borderW: 10, w: 128, h: 128 }), '#f4f2ee', -27.4, y0 + 2.25, 82.30, 82.9, 0.54, 0.54);
    addAlleyBlade(makeVerticalSign('#f2f0ea', '#222426', ['居', '酒', '屋', '一', '龍'], { serif: true, border: '#2e343a', w: 128, h: 480 }), '#f2f0ea', -39.6, y0 + 3.75, 81.98, 82.9, 0.54, 2.45);
  }

  // -------------------------------------------------------------------------
  // 2696: ホルモン魂（駅前一番街 南角, t05703.jpg, t05704.jpg）
  // -------------------------------------------------------------------------
  _buildHorumonDamashii(b) {
    const y0 = this._gy(-26.05, 86.59);
    // Upper 2F-3F light beige/tan-grey stucco body + pitched gable
    b.box('matte', -26.05, y0 - SINK, 86.6, 11.4, 8.2 + SINK, 7.4, '#c4b6a4');
    b.gableRoof('matte', -26.05, y0 + 8.15, 86.6, 11.4, 7.4, 1.85, '#c4b6a4', 'x', 0.04);
    b.gableRoof('tile', -26.05, y0 + 8.25, 86.6, 11.7, 7.75, 1.95, '#585654', 'x', 0.25);

    // 1F rusted vertical corrugated 'トタン' metal cladding wrapped around N + E faces!
    b.box('ribbed', -26.05, y0 - SINK, 86.6, 11.58, 4.95 + SINK, 7.58, '#6a4834');
    // Giant jagged red brush kanji 'ホルモン魂' on east street & north alley walls!
    const hSign = makeHorumonWallSign();
    b.sign('matte', hSign, '#624230', -20.22, y0 + 3.88, 86.6, 7.2, 2.15, Math.PI * 0.5);
    b.sign('matte', hSign, '#624230', -23.4, y0 + 3.72, 82.78, 5.8, 1.9, Math.PI);

    // --- EAST (+X) 1F storefront matching t05704.jpg left side ---
    // Projecting brown corrugated-metal 1F eave ('下屋庇') below ホルモン魂 lettering
    b.boxCenter('ribbed', -19.82, y0 + 2.66, 86.2, 1.05, 0.14, 6.95, '#5e3d2b', 0, 0, -0.32);
    b.boxCenter('matte', -19.34, y0 + 2.48, 86.2, 0.08, 0.16, 6.98, '#3f281b');
    // Warm medium-brown wooden posts, lintel, & waist rail framing 1F entrance
    b.box('matte', -20.24, y0, 86.2, 0.10, 2.52, 6.65, '#4b3322');
    b.box('matte', -20.12, y0 + 2.34, 86.2, 0.18, 0.20, 6.65, '#6b482e');
    b.box('matte', -20.12, y0, 86.2, 0.18, 0.36, 6.65, '#5c3c26');
    for (const pz of [83.0, 84.3, 86.1, 87.9, 89.3]) {
      b.box('matte', -20.12, y0, pz, 0.18, 2.48, 0.18, '#6b482e');
    }
    // Multi-pane wooden lattice sliding glass doors ('木製格子ガラス引戸')
    b.boxCenter('glass', -20.16, y0 + 1.32, 86.1, 0.06, 1.92, 5.2, '#344048');
    // Vertical '佐野ラーメン' banner visible inside glass sliding door!
    b.sign('matte', makeVerticalSign('#dfc9a2', '#9e1e18', ['佐', '野', 'ラ', 'ー', 'メ', 'ン'], { serif: true, w: 96, h: 320 }), '#dfc9a2', -20.122, y0 + 1.35, 84.88, 0.34, 1.38, Math.PI * 0.5);
    for (const ly of [0.85, 1.32, 1.80]) {
      b.boxCenter('matte', -20.10, y0 + ly, 86.1, 0.06, 0.055, 5.3, '#6e4c32');
    }
    for (let z = 83.65; z <= 88.65; z += 0.45) {
      b.boxCenter('matte', -20.10, y0 + 1.32, z, 0.06, 1.94, 0.05, '#6e4c32');
    }
    // Hanging crimson-red 'ちょうちん' lantern under right (NE) corner of eave (deep crimson matte body — no peach washout!)
    b.cyl('matte', -19.62, y0 + 2.34, 83.35, 0.014, 0.014, 0.24, 6, '#261e1a');
    b.cylCenter('matte', -19.62, y0 + 2.08, 83.35, 0.18, 0.18, 0.48, 12, '#b81e1a');
    b.cylCenter('matte', -19.62, y0 + 2.32, 83.35, 0.12, 0.16, 0.05, 12, '#241512');
    b.cylCenter('matte', -19.62, y0 + 1.84, 83.35, 0.16, 0.12, 0.05, 12, '#241512');

    // 3 small red gooseneck sign lamps above 'ホルモン魂' on East face (matching t05704.jpg!)
    for (const lz of [84.1, 86.2, 88.3]) {
      b.boxCenter('metal', -20.10, y0 + 5.18, lz, 0.46, 0.045, 0.045, '#b62c24', 0, 0, -0.35);
      b.cylCenter('metal', -19.88, y0 + 5.12, lz, 0.06, 0.12, 0.12, 8, '#c23228');
      b.sphere('lamp', -19.88, y0 + 5.05, lz, 0.045, '#fff4dc', 6);
    }

    // Corrugated rusty mini-eave + wooden lattice sliding doors on north alley entry (clean — no stray peach square!)
    b.box('ribbed', -23.4, y0 + 2.48, 82.32, 5.6, 0.16, 1.05, '#5c3c2a', 0, -0.32, 0);
    b.boxCenter('glass', -23.4, y0 + 1.2, 82.78, 3.6, 2.25, 0.12, '#3d3024');
    // Small crimson gooseneck lamps receding along north alley wall
    for (const lx of [-21.6, -23.4, -25.2]) {
      b.boxCenter('metal', lx, y0 + 4.78, 82.64, 0.04, 0.04, 0.36, '#b62c24', 0, 0.3, 0);
      b.cylCenter('metal', lx, y0 + 4.72, 82.46, 0.05, 0.10, 0.10, 8, '#c23228');
    }

    // Distinctive tall white vertical-ribbed **cylindrical stair tower** (~11.5m high, r=1.55m) at SE corner!
    b.cyl('ribbed', -21.6, y0 - SINK, 90.4, 1.55, 1.55, 11.5 + SINK, 18, '#e6e8ea');
    b.cyl('matte', -21.6, y0 + 11.5, 90.4, 1.62, 1.62, 0.28, 18, '#74787c');
    // 2F windows (raised slightly clear of the 3 gooseneck sign lamps!)
    b.windowPane(-20.32, y0 + 6.25, 85.4, 2.2, 1.35, 'e', '#2a2826', '#2e3842');
    b.windowPane(-22.2, y0 + 6.25, 82.88, 2.2, 1.35, 'n', '#2a2826', '#2e3842');
  }

  // -------------------------------------------------------------------------
  // 1400: 旧さのまるの家 / 白金属2F商店 (t05703.jpg, t05709.jpg)
  // -------------------------------------------------------------------------
  _buildOldSanomaruShop(b) {
    const y0 = this._gy(-29.95, 113.15);
    b.box('ribbed', -29.8, y0 - SINK, 113.5, 13.0, 6.8 + SINK, 9.4, '#dfe3e6');
    b.box('matte', -29.8, y0 + 6.8, 113.5, 13.4, 0.25, 9.8, '#606468');
    // Small square 2F windows on east facade
    b.windowPane(-23.26, y0 + 4.95, 111.4, 0.95, 0.95, 'e', '#585c60', '#384654');
    b.windowPane(-23.26, y0 + 4.95, 114.8, 0.95, 0.95, 'e', '#585c60', '#384654');
    b.boxCenter('glass', -23.28, y0 + 1.5, 113.5, 0.1, 2.6, 5.2, '#3a444e');
    // Yellow fascia sign (historical note: relocated to City Hall 1F)
    b.sign('emis', makeTextSign('#f0d43c', '#26201a', '駅前商店', { sub: '旧さのまるの家跡', w: 384, h: 112 }), '#f0d43c', -23.2, y0 + 3.2, 113.5, 4.4, 0.88, Math.PI * 0.5);
    b.vendingMachine(-22.85, y0, 116.8, 'e', '#f0f2f4', '#e07a24');
  }

  // -------------------------------------------------------------------------
  // 1314: TOKYODO（東京堂 宝石・メガネ・時計, t05707.jpg, t05709.jpg）
  // -------------------------------------------------------------------------
  _buildTokyodo(b) {
    const y0 = this._gy(-31.25, 123.77);
    // Grand symmetric 3F small-white-tile main body
    b.box('tile', -31.25, y0 - SINK, 123.77, 13.2, 8.6 + SINK, 9.4, '#eceae6');
    // Steep pointed gable facing East onto Ekimae-dori (~12.6m ridge!)
    b.gableRoof('tile', -31.25, y0 + 8.55, 123.77, 13.2, 9.4, 4.05, '#eceae6', 'x', 0.05);
    b.gableRoof('matte', -31.25, y0 + 8.65, 123.77, 13.6, 9.9, 4.2, '#6a6e72', 'x', 0.3);

    // Three deeply recessed tall vertical arched blue-glass bays!
    const buildArchedBay = (cz, topH, winW) => {
      // Blush/cream stucco arch surround piers
      b.box('matte', -24.55, y0 + 3.4, cz - winW * 0.58, 0.38, topH - 3.4, 0.32, '#d8c8bc');
      b.box('matte', -24.55, y0 + 3.4, cz + winW * 0.58, 0.38, topH - 3.4, 0.32, '#d8c8bc');
      // Arched top hood
      b.cylCenter('matte', -24.55, y0 + topH, cz, winW * 0.68, winW * 0.68, 0.38, 14, '#d8c8bc', 0, 0, Math.PI * 0.5);
      // Tall reflective blue-glass bay + rounded glass top
      b.boxCenter('glass', -24.62, y0 + 3.4 + (topH - 3.4) * 0.5, cz, 0.14, topH - 3.4, winW, '#4a7294');
      b.cylCenter('glass', -24.6, y0 + topH, cz, winW * 0.5, winW * 0.5, 0.14, 14, '#4a7294', 0, 0, Math.PI * 0.5);
    };
    buildArchedBay(123.77, 10.65, 1.55); // Center tall bay reaching into gable!
    buildArchedBay(120.75, 8.2, 0.92);   // North flanking arched bay
    buildArchedBay(126.79, 8.2, 0.92);   // South flanking arched bay

    // Broad convex blush-beige fascia canopy across 1F reading 'TOKYODO OO 東京堂'
    b.box('matte', -24.15, y0 + 2.85, 123.77, 1.35, 1.15, 9.5, '#d8c4b6');
    b.sign('emis', makeTokyodoSign(), '#d8c4b6', -23.44, y0 + 3.42, 123.77, 8.8, 1.05, Math.PI * 0.5);
    // Crisp white-framed showroom glass doors
    b.boxCenter('glass', -24.6, y0 + 1.45, 123.77, 0.12, 2.7, 7.6, '#344c62');
  }

  // -------------------------------------------------------------------------
  // 356: AIセミナー (NW corner Ekimae x Gion-dori, t05711.jpg, t05712.jpg)
  // -------------------------------------------------------------------------
  _buildAiSeminar(b) {
    const y0 = this._gy(-34.57, 152.06);
    const pts = [
      [-43.14, 147.09], [-21.84, 147.81], [-21.96, 151.65],
      [-28.94, 157.64], [-43.38, 157.16], [-44.82, 156.56], [-45.9, 147.57],
    ];
    // Smooth light-grey precast concrete 3F facade preserving SE 45° chamfered corner!
    b.polyPrism('matte', pts, y0 - SINK, y0 + 11.4, '#d4d6d9');
    b.polyPrism('matte', pts, y0 + 11.4, y0 + 11.75, '#767b80');
    // Arched barrel-vault skylight monitor protruding above roof
    b.cylCenter('glass', -34.2, y0 + 11.7, 152.4, 2.4, 2.4, 10.5, 14, '#7a98ae', 0, 0, Math.PI * 0.5);

    // Distinctive 2F & 3F windows with **square glass-block balustrades** on South (Gion-dori) + East!
    for (const x of [-39.0, -33.2]) {
      b.windowPane(x, y0 + 5.65, 157.42, 4.4, 1.85, 's', '#f2f4f5', '#3c4e60');
      b.boxCenter('gblock', x, y0 + 4.25, 157.48, 4.6, 1.02, 0.14, null);
      // 3F curved arched balcony opening
      b.boxCenter('matte', x, y0 + 9.2, 157.35, 4.4, 2.2, 0.4, '#3a4046');
      b.boxCenter('gblock', x, y0 + 7.75, 157.48, 4.6, 1.02, 0.14, null);
      b.cylCenter('matte', x, y0 + 9.75, 157.46, 2.2, 2.2, 0.25, 12, '#d4d6d9', Math.PI * 0.5, 0, 0);
    }
    // Bright green/yellow 'AIセミナー' wrap billboard spanning 2F-3F on south face
    b.sign('emis', makeAiSeminarBanner(), '#f5f6f4', -35.8, y0 + 7.25, 157.62, 11.2, 2.65, 0);
    // 1F streetfronts: dark glass bays 'エイジェックグループ' & 'Total Treat Realiz'
    b.boxCenter('glass', -39.2, y0 + 1.5, 157.42, 4.6, 2.75, 0.14, '#242e38');
    b.sign('matte', makeTextSign('#222830', '#dce4ec', 'エイジェックグループ', { w: 384, h: 96 }), '#222830', -39.2, y0 + 3.05, 157.5, 4.8, 0.62, 0);
    b.boxCenter('glass', -33.2, y0 + 1.5, 157.42, 4.6, 2.75, 0.14, '#242e38');
    b.sign('matte', makeTextSign('#e8eaec', '#22262a', 'Total Treat Realiz', { serif: true, w: 384, h: 96 }), '#e8eaec', -33.2, y0 + 3.05, 157.5, 4.8, 0.62, 0);
    // East face wrap banner & awning bay
    b.sign('emis', makeAiSeminarBanner(), '#f5f6f4', -21.82, y0 + 7.25, 149.7, 3.8, 1.45, Math.PI * 0.5);
    b.boxCenter('matte', -21.45, y0 + 2.75, 149.7, 1.0, 0.18, 3.6, '#e6e0d4', 0, 0, 0.3);
  }

  // -------------------------------------------------------------------------
  // 1492: 佐野警察署 佐野駅前交番 (t05601.jpg, facing NORTH onto Taisho-dori)
  // -------------------------------------------------------------------------
  _buildEkimaeKoban(b) {
    const y0 = this._gy(65.91, 39.53);
    // Pale warm-cream RC 2F body (recessed slightly at north front for 2F open covered loggia!)
    b.box('matte', 65.91, y0 - SINK, 40.9, 8.8, 6.2 + SINK, 10.2, '#dad0c2');
    // Ground floor front volume extending north under the 2F open loggia
    b.box('matte', 65.91, y0 - SINK, 34.4, 8.8, 3.25 + SINK, 3.0, '#dad0c2');
    // Pitched GABLE roof facing North (-Z) onto Taisho-dori!
    b.gableRoof('matte', 65.91, y0 + 6.18, 39.5, 8.8, 13.0, 1.45, '#dad0c2', 'z', 0.05);
    b.gableRoof('matte', 65.91, y0 + 6.28, 39.5, 9.2, 13.4, 1.55, '#5f6266', 'z', 0.28);
    // Open 2F covered front loggia supported by 3 square concrete columns & solid panel rail
    for (const x of [61.75, 65.91, 70.07]) {
      b.box('matte', x, y0 + 3.2, 33.15, 0.42, 3.05, 0.42, '#dad0c2');
    }
    b.box('matte', 65.91, y0 + 3.25, 33.15, 8.6, 1.05, 0.22, '#e2ddd4');
    // 1F wide white-framed sliding glass doors + '佐野駅前交番' lintel lettering
    b.boxCenter('glass', 65.91, y0 + 1.35, 32.88, 4.6, 2.35, 0.12, '#3a4854');
    b.sign('emis', makeTextSign('#f0eee8', '#1e2022', '佐野駅前交番', { border: '#464a50', w: 512, h: 112 }), '#f0eee8', 65.91, y0 + 2.86, 32.84, 5.2, 0.72, Math.PI);
    // Red koban globe light above door
    b.sphere('lamp', 65.91, y0 + 3.12, 32.55, 0.16, '#d93224', 10);
  }

  // -------------------------------------------------------------------------
  // 56 & 62: 加嶋屋 Bldg (5-6F dark reddish-brown brick block, t05801.jpg!)
  // -------------------------------------------------------------------------
  _buildKashimayaBldg(b) {
    const y0 = this._gy(-72.0, 344.0);
    // West wing id=56 (5F, h=16.0m)
    b.box('tile', -81.6, y0 - SINK, 337.2, 18.2, 16.0 + SINK, 34.4, '#6e342a');
    b.box('matte', -81.6, y0 + 16.0, 337.2, 18.4, 0.35, 34.6, '#52251d');
    // East wing id=62 (6F, h=18.2m)
    b.box('tile', -65.5, y0 - SINK, 345.0, 14.0, 18.2 + SINK, 44.2, '#6e342a');
    b.box('matte', -65.5, y0 + 18.2, 345.0, 14.2, 0.35, 44.4, '#52251d');
    // NE corner stair/elevator tower rising to 21.0m carrying white cursive '加嶋屋 Bldg'!
    b.box('tile', -61.8, y0 + 18.0, 327.0, 6.8, 3.2, 8.2, '#6e342a');
    b.box('matte', -61.8, y0 + 21.2, 327.0, 7.0, 0.3, 8.4, '#52251d');
    const km = makeKashimayaLogo();
    b.sign('emis', km, '#6e342a', -61.8, y0 + 19.65, 322.84, 5.4, 2.55, Math.PI);
    b.sign('emis', km, '#6e342a', -58.34, y0 + 19.65, 327.0, 5.8, 2.55, Math.PI * 0.5);

    // Open corridor balconies on North face (id=56) and East face (id=62)
    for (let fl = 1; fl <= 4; fl++) {
      const fy = y0 + fl * 3.15;
      // North corridor slabs & railings
      b.box('matte', -81.6, fy, 319.6, 17.6, 0.24, 1.2, '#5a2a22');
      b.railing(-90.2, 319.05, -72.8, 319.05, fy + 0.24, 1.05, '#3c201b', 0.38);
      // East corridor slabs & railings
      b.box('matte', -58.2, fy, 345.0, 1.2, 0.24, 34.0, '#5a2a22');
      b.railing(-57.65, 328.2, -57.65, 361.8, fy + 0.24, 1.05, '#3c201b', 0.38);
      for (const z of [332, 339, 346, 353, 360]) {
        b.windowPane(-58.5, fy + 1.55, z, 2.2, 1.65, 'e', '#2e2420', '#2b3a48');
      }
    }
  }

  // -------------------------------------------------------------------------
  // 166: まちなか活性化ビル 佐野未来館 (1F 田村耕一陶芸館, t05801.jpg, t05803.jpg)
  // -------------------------------------------------------------------------
  _buildSanoMiraikan(b) {
    const y0 = this._gy(-29.01, 335.25);
    const pts = [
      [-28.58, 321.8], [-21.96, 322.16], [-23.17, 347.1],
      [-36.52, 347.1], [-35.68, 328.28],
    ];
    // 3F warm beige/sandstone facade (~12.2m, fixed from wrong 15.0m!)
    b.polyPrism('matte', pts, y0 - SINK, y0 + 12.2, '#d7c8b6');
    b.polyPrism('matte', pts, y0 + 12.2, y0 + 12.55, '#8c8b88');
    // Dark slate-grey horizontal spandrel band above 1F wrapping corner
    b.box('matte', -25.4, y0 + 3.45, 321.92, 6.8, 0.9, 0.3, '#4a4e4e');
    b.box('matte', -32.2, y0 + 3.45, 325.0, 9.6, 0.9, 0.3, '#4a4e4e', 0.72);
    // Crisp white fascia sign 'まちなか活性化ビル 佐野未来館'
    b.sign('emis', makeTextSign('#f4f2ec', '#282c30', '佐野未来館', { sub: 'まちなか活性化ビル / 田村耕一陶芸館', border: '#4a4e4e', w: 512, h: 128 }), '#f4f2ec', -25.4, y0 + 3.9, 321.74, 5.8, 1.05, Math.PI);
    // 1F full-height white-framed glass lobby + 2F continuous dark ribbon window
    b.boxCenter('glass', -25.4, y0 + 1.65, 321.86, 5.8, 3.0, 0.12, '#3a4a54');
    b.boxCenter('glass', -25.4, y0 + 5.75, 321.84, 5.8, 1.9, 0.12, '#2e3e4c');
    // 3F discrete square dark-framed windows
    for (const z of [327.0, 333.5, 340.0]) {
      b.windowPane(-22.45, y0 + 9.4, z, 1.85, 1.75, 'e', '#323438', '#2f3d4b');
      b.windowPane(-22.45, y0 + 5.8, z, 2.2, 1.75, 'e', '#323438', '#2f3d4b');
    }
    b.windowPane(-26.5, y0 + 9.4, 321.88, 1.85, 1.75, 'n', '#323438', '#2f3d4b');
    b.windowPane(-31.8, y0 + 9.4, 324.6, 1.85, 1.75, 'n', '#323438', '#2f3d4b');
  }

  // -------------------------------------------------------------------------
  // 69: 栃木銀行 佐野支店 (preserving sweeping curved SW corner!)
  // -------------------------------------------------------------------------
  _buildTochigiBank(b) {
    const y0 = this._gy(-72.25, 385.46);
    const pts = [
      [-84.04, 373.72], [-60.34, 374.92], [-61.66, 399.74], [-69.6, 397.94],
      [-71.4, 397.11], [-74.41, 394.83], [-81.51, 394.47], [-84.4, 394.35],
    ];
    b.polyPrism('matte', pts, y0 - SINK, y0 + 15.5, '#dcd6c9');
    b.polyPrism('matte', pts, y0 + 15.5, y0 + 15.9, '#92928c');
    // Corporate Tochigin red-orange accent band wrapping north & east faces
    b.box('matte', -72.2, y0 + 3.6, 374.2, 23.6, 0.85, 0.35, '#b8322a');
    b.box('matte', -60.95, y0 + 3.6, 387.3, 0.35, 0.85, 24.8, '#b8322a');
    // Modernist ribbon windows on upper floors
    for (const fy of [6.4, 9.8, 13.0]) {
      b.boxCenter('glass', -72.2, y0 + fy, 374.24, 19.6, 1.75, 0.14, '#364d63');
      b.boxCenter('glass', -60.96, y0 + fy, 387.3, 0.14, 1.75, 19.6, '#364d63');
    }
    // Tall vertical Tochigi Bank red blade sign
    b.doubleSign('emis', makeTochigiBankSign(), '#b8322a', -59.8, y0 + 9.2, 374.8, 1.45, 5.2, 0);
  }

  // -------------------------------------------------------------------------
  // 1674: 相沢電機商会 (Art Deco rounded-corner 看板建築, t05801.jpg, t05803.jpg)
  // -------------------------------------------------------------------------
  _buildAizawaDenki(b) {
    const y0 = this._gy(-53.72, 323.84);
    b.box('matte', -53.72, y0 - SINK, 323.84, 8.6, 7.6 + SINK, 13.3, '#9ea3a8');
    b.box('matte', -53.72, y0 + 7.6, 323.84, 8.8, 0.24, 13.5, '#6a6d67');
    // Signature rounded cylindrical stepped Art Deco corner parapet drum facing NE!
    b.cyl('matte', -49.55, y0 - SINK, 317.4, 1.65, 1.65, 8.4 + SINK, 18, '#9ea3a8');
    b.cyl('matte', -49.55, y0 + 8.4, 317.4, 1.42, 1.42, 0.65, 18, '#8a8f94');
    // Cobalt-blue wrap-around fascia band '相沢電機商会 TEL22-0707'
    const az = makeTextSign('#1d4ea6', '#ffffff', '相沢電機商会', { sub: 'TEL 22-0707', w: 512, h: 128 });
    b.sign('emis', az, '#1d4ea6', -53.72, y0 + 3.45, 317.12, 7.8, 1.08, Math.PI);
    b.sign('emis', az, '#1d4ea6', -49.36, y0 + 3.45, 323.84, 11.4, 1.08, Math.PI * 0.5);
    b.cyl('matte', -49.55, y0 + 2.91, 317.4, 1.72, 1.72, 1.08, 18, '#1d4ea6');
    // Dark steel-framed shopfront windows + 'たばこ' window sign + white vending machine
    b.boxCenter('glass', -53.72, y0 + 1.45, 317.15, 6.2, 2.35, 0.12, '#2d3740');
    b.boxCenter('glass', -49.39, y0 + 1.45, 323.84, 0.12, 2.35, 8.2, '#2d3740');
    b.sign('matte', makeTextSign('#c82824', '#ffffff', 'たばこ', { w: 192, h: 96 }), '#c82824', -49.26, y0 + 1.65, 319.8, 0.9, 0.45, Math.PI * 0.5);
    b.vendingMachine(-48.75, y0, 328.2, 'e', '#f2f2f0', '#1d4ea6');
  }

  // -------------------------------------------------------------------------
  // 174: MARUMIYA Build（能開の個別指導 Axis, t05806.jpg, t05805.jpg）
  // -------------------------------------------------------------------------
  _buildMarumiyaAxis(b) {
    const y0 = this._gy(16.56, 290.17);
    // 3F warm grey commercial body (~10.2m + steep standing-seam mansard crown -> 13.4m)
    b.box('matte', 16.5, y0 - SINK, 290.3, 14.2, 10.2 + SINK, 21.8, '#c0b8ad');
    // Steep standing-seam light-grey mansard roof crown!
    b.cyl('ribbed', 16.5, y0 + 10.2, 290.3, 8.2, 12.2, 3.2, 4, '#8c8983', 0, Math.PI * 0.25, 0);
    // Circular porthole window on WEST facade facing 岬広場 obelisk!
    b.cylCenter('metal', 9.35, y0 + 8.15, 286.2, 1.15, 1.15, 0.22, 18, '#6e6a64', 0, 0, Math.PI * 0.5);
    b.cylCenter('glass', 9.32, y0 + 8.15, 286.2, 0.92, 0.92, 0.16, 18, '#364a5c', 0, 0, Math.PI * 0.5);
    // Square tan plaque 'MARUMIYA Build' on west facade facing obelisk
    b.sign('matte', makeTextSign('#d8cab6', '#3c342e', 'MARUMIYA', { sub: 'Build', serif: true, border: '#7a7064', w: 256, h: 192 }), '#d8cab6', 9.34, y0 + 5.15, 286.2, 1.85, 1.45, -Math.PI * 0.5);
    // 4×2 grid of blue-trimmed square windows on SOUTH facade
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 2; r++) {
        b.windowPane(11.6 + c * 3.1, y0 + 5.2 + r * 3.1, 301.24, 1.45, 1.45, 's', '#2e5888', '#344c62');
      }
    }
    // Blue-and-white 1F fascia sign '能開の個別指導 Axis' (south + west corner)
    const ax = makeAxisSign();
    b.sign('emis', ax, '#eef2f6', 16.5, y0 + 3.15, 301.28, 7.6, 1.65, 0);
    b.sign('emis', ax, '#eef2f6', 9.32, y0 + 3.35, 286.2, 2.25, 0.85, -Math.PI * 0.5);
  }

  // -------------------------------------------------------------------------
  // 岬広場（Pocket Park & Obelisk Monument, t05801.jpg, t05806.jpg）
  // -------------------------------------------------------------------------
  _buildMisakiHiroba(b) {
    const y0 = this._gy(-14.5, 286.0);
    // Light grey concrete plaza deck + dark slate crazy-paving diamond pad under obelisk
    const parkPts = [[-22.5, 297.0], [-2.5, 298.0], [-2.5, 254.0], [-13.5, 260.0], [-19.5, 276.0]];
    b.polyPrism('matte', parkPts, y0 - 0.15, y0 + 0.06, '#c6c6c2', 0.25);
    b.box('matte', -14.5, y0 + 0.04, 286.0, 5.2, 0.05, 5.2, '#42464a', Math.PI * 0.25);

    // Signature 6.8m Obelisk Monument at (-14.5, 286.0)!
    // Tapered dark grey-black stone plinth (2.0m tall)
    b.cyl('matte', -14.5, y0, 286.0, 0.62, 0.84, 2.05, 4, '#44464a', 0, Math.PI * 0.25, 0);
    // Weathered green-bronze relief lattice wrap around midsection
    b.cyl('metal', -14.5, y0 + 1.95, 286.0, 0.56, 0.64, 1.35, 4, '#4c7a6e', 0, Math.PI * 0.25, 0);
    // Tapered translucent teal-blue/grey glass-and-steel obelisk blade rising to 6.8m!
    b.cyl('obelisk', -14.5, y0 + 2.05, 286.0, 0.18, 0.55, 4.35, 4, '#467486', 0, Math.PI * 0.25, 0);
    b.cyl('obelisk', -14.5, y0 + 6.4, 286.0, 0.02, 0.18, 0.45, 4, '#5e8fa2', 0, Math.PI * 0.25, 0);

    // Low curved architectural concrete bench walls + black square-grid illuminated corner bollards!
    const wallPts = [[-22.2, 293.0], [-18.2, 284.0], [-14.0, 274.0], [-8.8, 263.5]];
    for (let i = 0; i < wallPts.length - 1; i++) {
      const [x1, z1] = wallPts[i];
      const [x2, z2] = wallPts[i + 1];
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const len = Math.hypot(x2 - x1, z2 - z1);
      const yaw = Math.atan2(x2 - x1, z2 - z1);
      const wy = this._gy(mx, mz);
      b.box('matte', mx, wy, mz, 0.52, 0.66, len * 0.72, '#b5b4ae', yaw);
      // Clipped evergreen boxwood hedge backing street side
      b.box('matte', mx - 0.75, wy, mz, 0.78, 0.62, len * 0.68, '#4f6132', yaw);
      // Black square-grid illuminated corner bollard block
      b.box('metal', x1, wy, z1, 0.48, 0.72, 0.48, '#25272a');
      b.boxCenter('lamp', x1, wy + 0.52, z1, 0.36, 0.24, 0.5, '#fff3d4');
    }
    // Rough-hewn dark granite cube stools (~0.48m³)
    for (const [sx, sz] of [[-11.2, 289.2], [-9.4, 284.0], [-16.6, 291.5], [-10.0, 279.0], [-6.8, 283.5]]) {
      b.box('matte', sx, this._gy(sx, sz), sz, 0.48, 0.48, 0.48, '#58595b', 0.2);
    }
  }

  /**
   * Updates emissive backlit signboards, window night glow, and >420m distance culling.
   */
  update(dt, nightMix = 0, playerPos = null) {
    if (playerPos) {
      const { xMin, xMax, zMin, zMax } = this._bounds;
      const dx = Math.max(xMin - playerPos.x, 0, playerPos.x - xMax);
      const dz = Math.max(zMin - playerPos.z, 0, playerPos.z - zMax);
      const d2 = dx * dx + dz * dz;
      this.group.visible = d2 <= this._cullDist * this._cullDist;
      const nearShadow = d2 <= 55 * 55;
      if (this._lastShadowState !== nearShadow) {
        this._lastShadowState = nearShadow;
        for (const ch of this.group.children) {
          if (ch.isMesh) {
            if (ch.userData._origCast === undefined) ch.userData._origCast = ch.castShadow;
            ch.castShadow = nearShadow && ch.userData._origCast;
          }
        }
      }
    }

    const nm = THREE.MathUtils.clamp(nightMix, 0, 1);
    if (Math.abs(nm - this._nightMix) > 0.005) {
      this._nightMix = nm;
      if (this.stats.emisSignMat) {
        this.stats.emisSignMat.emissiveIntensity = THREE.MathUtils.lerp(0.08, 0.95, nm);
      }
      if (this.stats.glassMat) {
        this.stats.glassMat.emissiveIntensity = THREE.MathUtils.lerp(0.0, 0.55, nm);
      }
      if (this.stats.lampMat) {
        this.stats.lampMat.emissiveIntensity = THREE.MathUtils.lerp(0.28, 1.45, nm);
      }
    }
  }

  dispose() {
    this.scene.remove(this.group);
    for (const g of this.stats.geometries) g.dispose();
    for (const m of this.stats.materials) m.dispose();
    for (const t of this.stats.textures) t.dispose();
  }
}
