import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Mutually-exclusive hero building IDs owned by EkimaeCorridorHeroes.
 * Does NOT include City Hall (1), NTT (10), Station/Palport (6/135/4432),
 * Ashikaga Bank, or Gunma Bank (67). Disjoint from STATION_PLAZA_HERO_IDS,
 * HONCHO_CORRIDOR_HERO_IDS, and REIHEISHI_CORRIDOR_HERO_IDS.
 * Includes deduped/paired polygon IDs (2912 -> 1236, 1772 -> 3539, 4069 -> 2696)
 * so cityManager suppresses both cleanly.
 */
export const EKIMAE_CORRIDOR_HERO_IDS = [
  // Station plaza edge / Taisho-dori (loc_fix_01)
  1009, // KAIRIN予備校 佐野校（1F 飯野商店）
  3171, // てら岡不動産（有）駅前物件情報センター
  // East side of Ekimae-dori & Gion-dori (loc_fix_02 & loc_fix_03)
  1862, // 手打ちそば くりた
  2676, // ライオン堂 Ki-re-i
  160, // W早稲田ゼミ 佐野校
  4292, // B.c ベリーカフェ
  3394, // 松葉食堂
  427, // LANCE 白塗り1Fカフェ・レンガテラス塀
  1236, // こみやビル（青竹手打ち麺 藤谷）
  2912, // こみやビル 重複ポリゴン（suppress）
  3539, // 優華
  1772, // 優華 南側ウィング（suppress / integrated into 3539 hero）
  3574, // 白色切妻2階建店舗・住宅（岩上酒店北隣）
  1228, // Fruits & Wine 岩上酒店
  2153, // タニ薬局
  3634, // 白シャッター2階建店舗（タニ薬局南隣）
  4058, // 洋品の小野屋
  1291, // 共和証券 佐野支店
  730, // 東進衛星予備校 佐野駅前校
  2837, // 欧州切妻オフィス
  1469, // 黄土色3階建店舗ビル（開倫塾北隣）
  3042, // 開倫塾 佐野校（2014写真位置）
  3114, // CHINA RESTAURANT TSURU
  3259, // タピオカのお店EMMA 佐野店（白切妻3階建）
  4315, // 薄茶3階建狭小ビル（EMMA南隣）
  4191, // 白3階建角地店舗・住宅（岬広場北東角）
  2097, // 養老乃瀧 佐野市役所前店（高砂町69）
  3337, // 餃子太郎分店（ギオン通り）
  // West side of Ekimae-dori & Ekimae Koban (loc_fix_01 & loc_fix_03)
  1804, // 佐野市営 佐野駅前レンタサイクル
  555, // セブン-イレブン 佐野駅前店 (+ 7&i pole sign)
  4908, // 魚菜（駅前一番街 北角）
  2696, // ホルモン魂（駅前一番街 南角）
  4069, // ホルモン魂 南側棟（円筒階段塔と干渉抑制・統合）
  1400, // 旧さのまるの家 / 白金属2F商店
  1314, // TOKYODO（東京堂 宝石・メガネ・時計）
  356, // AIセミナー（角切3Fアールバルコニー）
  1492, // 佐野警察署 佐野駅前交番
  // City Hall front / Takasago-cho Chuo-dori (loc_fix_04)
  56, // 加嶋屋 Bldg（西翼）
  62, // 加嶋屋 Bldg（東棟・塔屋ロゴ）
  166, // まちなか活性化ビル 佐野未来館（1F 田村耕一陶芸館）
  336, // 鈴木〇〇店（白2F看板建築、未来館東隣）
  1605, // くすり 小菅薬局（岬広場正面）
  4, // ライフケアマンション / サン・クリニック
  69, // 栃木銀行 佐野支店
  1674, // 相沢電機商会
  174, // MARUMIYA Build（能開の個別指導 Axis）
  3305, // 岬広場 東側エプロン低塀置換（ghost, collider disabled via EKIMAE_SUPPRESSED_GHOST_IDS）
];

/**
 * Confirmed ghost polygons (absent in ortho18 & street photos) suppressed
 * with keepFootprintCollider: false so open plazas/parking remain walkable.
 */
export const EKIMAE_SUPPRESSED_GHOST_IDS = [
  3305, // Open 岬広場 plaza SW of MARUMIYA Build (loc_fix_02/04)
  3929, // Open KAIRIN NW forecourt (loc_fix_01)
  4074, // Open KAIRIN east parking lot (loc_fix_01)
  6131, // Open KAIRIN east parking lot (loc_fix_01)
  6234, // Tiny ghost canopy on east rotary curb (loc_fix_01)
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

function makeKairinBillboard() {
  return drawCanvas(512, 160, (ctx, w, h) => {
    ctx.fillStyle = '#1b6f3f';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f2f7f3';
    ctx.fillRect(0, 0, w, 10);
    ctx.fillRect(0, h - 10, w, 10);
    // Stylized white bird/wing crest on left
    ctx.fillStyle = '#f6f8f6';
    ctx.beginPath();
    ctx.moveTo(32, h * 0.68);
    ctx.quadraticCurveTo(56, h * 0.24, 96, h * 0.36);
    ctx.quadraticCurveTo(72, h * 0.56, 104, h * 0.72);
    ctx.quadraticCurveTo(64, h * 0.62, 32, h * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 72px "Arial", sans-serif';
    ctx.fillText('KAIRIN', 118, h * 0.44, 235);
    ctx.font = '900 54px "Noto Sans JP", sans-serif';
    ctx.fillText('予備校', 348, h * 0.52, 150);
    ctx.fillStyle = '#d7eee0';
    ctx.font = '700 22px "Noto Sans JP", sans-serif';
    ctx.fillText('佐野校  現役合格専門', 124, h * 0.8, 320);
  });
}

function makeYoroFascia() {
  return drawCanvas(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#e3d6be';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2a221c';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    // Red gourd emblem on LEFT (East) side matching t05715.jpg
    ctx.fillStyle = '#c02822';
    ctx.beginPath();
    ctx.arc(68, 44, 16, 0, Math.PI * 2);
    ctx.arc(68, 76, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#221c18';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 74px "Hiragino Mincho ProN", "Noto Serif JP", serif';
    ctx.fillText('養老乃瀧', w * 0.49, h * 0.52, 290);
    ctx.font = '700 18px "Hiragino Mincho ProN", "Noto Serif JP", serif';
    ctx.textAlign = 'right';
    ctx.fillText('創業昭和三十一年', w - 20, h * 0.78, 160);
  });
}

function makeKobanFascia() {
  return drawCanvas(512, 96, (ctx, w, h) => {
    // Unframed lettering painted directly on cream spandrel band (t05601.jpg):
    // East/left half (viewer left when looking south): '佐野駅前交番'
    // West/right half (viewer right): smaller '佐野警察署'
    ctx.fillStyle = '#e2ddd4';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1e2022';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 48px "Noto Sans JP", sans-serif';
    ctx.fillText('佐野駅前交番', 22, h * 0.52, 295);
    ctx.textAlign = 'right';
    ctx.font = '800 28px "Noto Sans JP", sans-serif';
    ctx.fillText('佐野警察署', w - 22, h * 0.54, 160);
  });
}

function makeKosugeSign() {
  return drawCanvas(512, 160, (ctx, w, h) => {
    ctx.fillStyle = '#f4f2ec';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#3c3630';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = '#24201c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 38px "Noto Sans JP", sans-serif';
    ctx.fillText('く す り', w * 0.5, h * 0.28, w - 40);
    ctx.font = '900 76px "Hiragino Mincho ProN", "Noto Serif JP", serif';
    ctx.fillText('小菅薬局', w * 0.5, h * 0.68, w - 36);
  });
}

function makeSuzukiSign() {
  return drawCanvas(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f0eee8';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#4c4238';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#3d2c22';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 66px "Hiragino Mincho ProN", "Noto Serif JP", serif';
    ctx.fillText('鈴木寝具店', w * 0.5, h * 0.54, w - 36);
  });
}

function makeBerryCafeSign() {
  return drawCanvas(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f4f2ee';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#a82232';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = '#b42032';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 74px "Georgia", serif';
    ctx.fillText('B.c', 28, h * 0.54);
    ctx.fillStyle = '#362a28';
    ctx.font = '900 48px "Noto Sans JP", sans-serif';
    ctx.fillText('ベリーカフェ', 176, h * 0.54, 310);
  });
}

function makeEmmaSign() {
  return drawCanvas(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f6eff1';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d86d88';
    ctx.fillRect(0, 0, w, 16);
    ctx.fillRect(0, h - 16, w, 16);
    ctx.fillStyle = '#2d2428';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 58px "Georgia", serif';
    ctx.fillText('EMMA', w * 0.5, h * 0.44);
    ctx.fillStyle = '#b84262';
    ctx.font = '700 22px "Noto Sans JP", sans-serif';
    ctx.fillText('タピオカのお店 佐野店', w * 0.5, h * 0.78);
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
      matte: [], // walls, stucco, concrete, wood, roofs
      tile: [], // brick & ceramic tile facades (bumpMap)
      ribbed: [], // ribbed siding, corrugated iron, mansard roof (bumpMap)
      metal: [], // brushed silver, dark iron railings, mullions, poles
      perf: [], // perforated metal mesh canopy (alphaTest)
      glass: [], // reflective architectural windows
      gblock: [], // glass block balustrades (AI seminar)
      obelisk: [], // translucent teal glass obelisk blade (Misaki Hiroba)
      lamp: [], // emissive lanterns, spotlights, bollard lamps
      signMatte: [], // matte CanvasAtlas signs/noren/awnings/flags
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

  _applyBoxWorldUv(g, sx, sy, sz, bucket) {
    if (bucket !== 'tile' && bucket !== 'ribbed') return;
    const uv = g.attributes.uv;
    const norm = g.attributes.normal;
    if (!uv || !norm) return;
    const s = bucket === 'tile' ? 0.32 : 0.28;
    for (let i = 0; i < uv.count; i++) {
      const ax = Math.abs(norm.getX(i));
      const ay = Math.abs(norm.getY(i));
      const az = Math.abs(norm.getZ(i));
      let su = sx;
      let sv = sy;
      if (ax > ay && ax > az) {
        su = sz;
        sv = sy;
      } else if (ay > ax && ay > az) {
        su = sx;
        sv = sz;
      }
      uv.setXY(i, uv.getX(i) * su * s, uv.getY(i) * sv * s);
    }
    uv.needsUpdate = true;
  }

  box(bucket, cx, y0, cz, sx, sy, sz, color, rotY = 0, rotX = 0, rotZ = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    this._applyBoxWorldUv(g, sx, sy, sz, bucket);
    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _pos.set(cx, y0 + sy * 0.5, cz);
    _scale.set(1, 1, 1);
    _mat4.compose(_pos, _quat, _scale);
    this._push(bucket, g, _mat4, color);
  }

  boxCenter(bucket, cx, cy, cz, sx, sy, sz, color, rotY = 0, rotX = 0, rotZ = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    this._applyBoxWorldUv(g, sx, sy, sz, bucket);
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

  /**
   * Builds a rectangular frustum (e.g. mansard roof crown or hipped pyramid)
   * with strictly outward-facing CCW triangle winding and world-space UVs.
   */
  mansardFrustum(bucket, cx, y0, cz, bw, bd, tw, td, h, color, uvScale = 0.35) {
    const hbw = bw * 0.5;
    const hbd = bd * 0.5;
    const htw = tw * 0.5;
    const htd = td * 0.5;
    const y1 = y0 + h;
    // CCW when viewed from +Y: SW(0), SE(1), NE(2), NW(3)
    const b = [
      [cx - hbw, y0, cz + hbd],
      [cx + hbw, y0, cz + hbd],
      [cx + hbw, y0, cz - hbd],
      [cx - hbw, y0, cz - hbd],
    ];
    const t = [
      [cx - htw, y1, cz + htd],
      [cx + htw, y1, cz + htd],
      [cx + htw, y1, cz - htd],
      [cx - htw, y1, cz - htd],
    ];
    const pos = [];
    const uvs = [];
    const pushTri = (p0, p1, p2, u0, u1, u2) => {
      pos.push(...p0, ...p1, ...p2);
      uvs.push(...u0, ...u1, ...u2);
    };
    // 4 side slopes
    const sideLens = [bw, bd, bw, bd];
    for (let i = 0; i < 4; i++) {
      const ni = (i + 1) % 4;
      const su = sideLens[i] * uvScale;
      const sv = Math.hypot(h, Math.max(0, (i % 2 === 0 ? bd - td : bw - tw) * 0.5)) * uvScale;
      pushTri(b[i], b[ni], t[ni], [0, 0], [su, 0], [su, sv]);
      pushTri(b[i], t[ni], t[i], [0, 0], [su, sv], [0, sv]);
    }
    // Top cap (+Y outward)
    if (tw > 0.02 && td > 0.02) {
      pushTri(t[0], t[1], t[2], [0, 0], [tw * uvScale, 0], [tw * uvScale, td * uvScale]);
      pushTri(t[0], t[2], t[3], [0, 0], [tw * uvScale, td * uvScale], [0, td * uvScale]);
    }
    // Bottom cap (-Y outward)
    pushTri(b[0], b[2], b[1], [0, 0], [bw * uvScale, bd * uvScale], [bw * uvScale, 0]);
    pushTri(b[0], b[3], b[2], [0, 0], [0, bd * uvScale], [bw * uvScale, bd * uvScale]);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.computeVertexNormals();
    this._push(bucket, g, null, color);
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

  orientedWindowPane(cx, cy, cz, w, h, rotY, frameCol = '#343638', glassCol = '#3c566d') {
    const nx = Math.sin(rotY);
    const nz = Math.cos(rotY);
    this.boxCenter('metal', cx + nx * 0.015, cy, cz + nz * 0.015, w + 0.14, h + 0.14, 0.08, frameCol, rotY);
    this.boxCenter('glass', cx + nx * 0.04, cy, cz + nz * 0.04, w, h, 0.04, glassCol, rotY);
    this.boxCenter('metal', cx + nx * 0.058, cy, cz + nz * 0.058, 0.04, h, 0.025, frameCol, rotY);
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
    const rot =
      facing === 'e' ? Math.PI * 0.5 : facing === 'w' ? -Math.PI * 0.5 : facing === 'n' ? Math.PI : 0;
    const dx = facing === 'e' ? 0.38 : facing === 'w' ? -0.38 : 0;
    const dz = facing === 's' ? 0.38 : facing === 'n' ? -0.38 : 0;
    this.box('matte', x, y0, z, 0.72, 1.82, 0.96, bodyCol, rot);
    this.boxCenter('lamp', x + dx * 0.94, y0 + 1.24, z + dz * 0.94, 0.04, 0.68, 0.8, '#eef4ff', rot);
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
      {
        key: 'matte',
        mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02 }),
        cast: true,
        recv: true,
      },
      {
        key: 'tile',
        mat: new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.78,
          metalness: 0.04,
          bumpMap: brickBump,
          bumpScale: 0.038,
        }),
        cast: true,
        recv: true,
      },
      {
        key: 'ribbed',
        mat: new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.48,
          metalness: 0.34,
          bumpMap: ribBump,
          bumpScale: 0.032,
        }),
        cast: true,
        recv: true,
      },
      {
        key: 'metal',
        mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.72 }),
        cast: true,
        recv: true,
      },
      {
        key: 'perf',
        mat: new THREE.MeshStandardMaterial({
          map: perfMap,
          alphaTest: 0.35,
          side: THREE.DoubleSide,
          roughness: 0.35,
          metalness: 0.65,
        }),
        cast: true,
        recv: true,
      },
      { key: 'glass', mat: glassMat, cast: false, recv: true },
      {
        key: 'gblock',
        mat: new THREE.MeshStandardMaterial({ map: gblockMap, roughness: 0.24, metalness: 0.16 }),
        cast: false,
        recv: true,
      },
      {
        key: 'obelisk',
        mat: new THREE.MeshStandardMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.78,
          roughness: 0.15,
          metalness: 0.48,
        }),
        cast: true,
        recv: true,
      },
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
    // Suppress confirmed ghost polygons WITHOUT footprint colliders
    this.cityManager?.registerCustomHeroIds?.(EKIMAE_SUPPRESSED_GHOST_IDS, {
      keepFootprintCollider: false,
    });

    // Corridor bounding box for >420m distance culling & <=55m shadow culling
    this._bounds = { xMin: -96, xMax: 74, zMin: 8, zMax: 404 };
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
    // --- Station plaza edge / Taisho-dori ---
    this._buildKairinYobiko(b); // 1009
    this._buildTeraokaRealEstate(b); // 3171

    // --- East side of Ekimae-dori & Gion-dori ---
    this._buildSobaKurita(b); // 1862 + NE parking lot
    this._buildLiondoKirei(b); // 2676
    this._buildWasedaZemi(b); // 160 (N-side 3F wing, S-side 2F rear wing)
    this._buildBerryCafe(b); // 4292
    this._buildMatsubaShokudo(b); // 3394
    this._buildLanceTerrace(b); // 427
    this._buildKomiyaFujiya(b); // 1236 (+2912)
    this._buildYuka(b); // 3539 (+1772)
    this._buildWhiteGableSetback(b); // 3574
    this._buildIwakamiSaketen(b); // 1228
    this._buildTaniYakkyoku(b); // 2153
    this._buildTaniSouthShutter(b); // 3634
    this._buildOnoyaApparel(b); // 4058
    this._buildKyowaShoken(b); // 1291
    this._buildToshinYobiko(b); // 730
    this._buildEuroGableOffice(b); // 2837
    this._buildOchreCommercial3F(b); // 1469
    this._buildKairinjuku2014(b); // 3042
    this._buildRestaurantTsuru(b); // 3114
    this._buildEmmaBuilding3F(b); // 3259 (upgraded 2F->3F)
    this._buildPeachTower3F(b); // 4315 (upgraded 2F->3F)
    this._buildWhiteCornerBox3F(b); // 4191 (upgraded 2F->3F)
    this._buildYoroNoTaki(b); // 2097 (Gion-dori, 市役所前店)
    this._buildGyozaTaroBunten(b); // 3337 (Gion-dori)

    // --- West side of Ekimae-dori + Gateway Arch + Koban ---
    this._buildRentacycle(b); // 1804 + tan brick screen wall + bikes + post box
    this._buildSevenEleven(b); // 555 + towering 7&i pole at (-25.8, 43.0)
    this._buildEkimaeIchibangaiArch(b); // Split twin-cantilever perforated-metal arch
    this._buildGyosai(b); // 4908
    this._buildHorumonDamashii(b); // 2696 (+4069) + white cylindrical stair tower
    this._buildOldSanomaruShop(b); // 1400 (L-shaped)
    this._buildTokyodo(b); // 1314
    this._buildAiSeminar(b); // 356
    this._buildEkimaeKoban(b); // 1492

    // --- City Hall front / Takasago-cho Chuo-dori ---
    this._buildKashimayaBldg(b); // 56 & 62
    this._buildSanoMiraikan(b); // 166 (4F, 14.8m)
    this._buildSuzukiShop(b); // 336 (白2F看板建築, 未来館東隣)
    this._buildKosugeYakkyoku(b); // 1605 (くすり 小菅薬局, 岬広場正面)
    this._buildLifecareSunClinic(b); // 4 (ライフケアマンション / サン・クリニック)
    this._buildTochigiBank(b); // 69
    this._buildAizawaDenki(b); // 1674
    this._buildMarumiyaAxis(b); // 174
    this._buildMisakiHiroba(b); // Pocket park + obelisk + 3305 ghost apron replacement
  }

  // -------------------------------------------------------------------------
  // 1009: KAIRIN予備校 佐野校（1F 飯野商店, t05502, t05602, t05616）
  // -------------------------------------------------------------------------
  _buildKairinYobiko(b) {
    const y0 = this._gy(26.27, 51.34);
    const pts = [
      [33.37, 46.48],
      [33.49, 56.08],
      [19.18, 56.2],
      [19.06, 46.6],
    ];
    // 4F dusty-mauve grid-tiled landmark (h=14.2m)
    b.polyPrism('tile', pts, y0 - SINK, y0 + 14.2, '#b88fa0', 0.34);
    b.polyPrism('matte', pts, y0 + 14.2, y0 + 14.55, '#7c747a', 0.25);

    // Subtle recessed floor spandrel bands & 4 floors of windows on N, W, E, S faces
    for (let fl = 1; fl <= 3; fl++) {
      const fy = y0 + fl * 3.35 + 1.45;
      for (const x of [21.6, 24.8, 28.0, 31.2]) {
        b.windowPane(x, fy, 46.5, 1.55, 1.45, 'n', '#4a3d42', '#34485a');
        b.windowPane(x, fy, 56.14, 1.55, 1.45, 's', '#4a3d42', '#34485a');
      }
      for (const z of [49.0, 52.8]) {
        b.windowPane(19.12, fy, z, 1.75, 1.45, 'w', '#4a3d42', '#34485a');
        b.windowPane(33.42, fy, z, 1.75, 1.45, 'e', '#4a3d42', '#34485a');
      }
    }
    // 1F entrance glass & 飯野商店 lintel facing north onto Taisho-dori
    b.boxCenter('glass', 26.27, y0 + 1.55, 46.46, 10.6, 2.8, 0.14, '#2d3b46');
    b.box('matte', 26.27, y0 + 2.95, 46.42, 11.4, 0.52, 0.32, '#e2dce0');
    b.sign(
      'emis',
      makeTextSign('#f0ecee', '#2c4a38', '飯野商店 / KAIRIN予備校', { border: '#1b6f3f', w: 512, h: 96 }),
      '#f0ecee',
      26.27,
      y0 + 3.22,
      46.24,
      6.2,
      0.68,
      Math.PI,
    );

    // Wraparound bright forest-green rooftop billboard 'KAIRIN予備校' (+3.0m)
    const bb = makeKairinBillboard();
    b.box('matte', 26.27, y0 + 14.55, 51.34, 14.3, 3.0, 9.6, '#1b6f3f');
    b.box('matte', 26.27, y0 + 17.55, 51.34, 14.5, 0.2, 9.8, '#134e2c');
    b.sign('emis', bb, '#1b6f3f', 26.27, y0 + 16.05, 46.48, 13.9, 2.75, Math.PI);
    b.sign('emis', bb, '#1b6f3f', 26.27, y0 + 16.05, 56.2, 13.9, 2.75, 0);
    b.sign('emis', bb, '#1b6f3f', 19.06, y0 + 16.05, 51.34, 9.3, 2.75, -Math.PI * 0.5);
    b.sign('emis', bb, '#1b6f3f', 33.49, y0 + 16.05, 51.34, 9.3, 2.75, Math.PI * 0.5);

    // NE vertical projecting green blade sign '開倫塾'
    b.boxCenter('metal', 33.62, y0 + 9.4, 46.18, 0.45, 0.08, 0.08, '#464a4e');
    b.boxCenter('metal', 33.62, y0 + 12.6, 46.18, 0.45, 0.08, 0.08, '#464a4e');
    b.boxCenter('metal', 34.05, y0 + 11.0, 46.18, 0.92, 4.4, 0.24, '#1b6f3f');
    const kjSign = makeVerticalSign('#1b6f3f', '#f4f8f4', ['開', '倫', '塾'], {
      border: '#d7eee0',
      w: 128,
      h: 384,
    });
    b.sign('emis', kjSign, '#1b6f3f', 34.05, y0 + 11.0, 46.04, 0.88, 4.2, Math.PI);
    b.sign('emis', kjSign, '#1b6f3f', 34.05, y0 + 11.0, 46.32, 0.88, 4.2, 0);
  }

  // -------------------------------------------------------------------------
  // 3171: てら岡不動産（有）駅前物件情報センター (t05502, t05601, t05602, t05616)
  // -------------------------------------------------------------------------
  _buildTeraokaRealEstate(b) {
    const y0 = this._gy(58.45, 13.75);
    // Main 2F E-W body (x=52.4..64.2, z=10.55..16.85, h=6.9m)
    // Dusty-rose south/east/north cladding + white/light-grey WEST gable wall facing fountain!
    b.box('tile', 58.45, y0 - SINK, 13.75, 11.9, 6.9 + SINK, 6.2, '#c26a6d');
    // White/light-grey west gable end wall panel (x≈52.44)
    b.box('matte', 52.46, y0 - SINK, 13.75, 0.24, 6.9 + SINK, 6.25, '#e8eaec');
    // E-W gabled roof (roofH=2.15m, dark slate) with white gable triangle on west
    b.gableRoof('matte', 58.45, y0 + 6.88, 13.75, 11.9, 6.2, 2.1, '#c26a6d', 'x', 0.04);
    b.gableRoof('matte', 52.52, y0 + 6.88, 13.75, 0.26, 6.22, 2.1, '#e8eaec', 'x', 0.04);
    b.gableRoof('matte', 58.45, y0 + 6.98, 13.75, 12.2, 6.65, 2.2, '#4e5256', 'x', 0.36);

    // WEST gable wall facing fountain (-X): blue-on-white 'てら岡不動産' + red ground sign
    b.sign(
      'emis',
      makeTextSign('#f4f6f8', '#1c4c96', 'てら岡不動産', { border: '#1c4c96', w: 512, h: 128 }),
      '#f4f6f8',
      52.31,
      y0 + 5.25,
      13.75,
      5.2,
      1.25,
      -Math.PI * 0.5,
    );
    b.sign(
      'matte',
      makeTextSign('#c82824', '#ffffff', 'てら岡不動産へ', { w: 384, h: 96 }),
      '#c82824',
      52.31,
      y0 + 1.95,
      13.75,
      2.8,
      0.72,
      -Math.PI * 0.5,
    );
    b.windowPane(52.36, y0 + 3.45, 12.2, 1.2, 1.15, 'w', '#7a8086', '#384856');

    // SOUTH dusty-rose facade facing Taisho-dori (+Z, z≈16.85)
    b.sign(
      'emis',
      makeTextSign('#1b3d72', '#f4f6f8', '駅前物件情報センター', {
        sub: '賃貸・売買・管理',
        border: '#e4e8ec',
        w: 512,
        h: 128,
      }),
      '#1b3d72',
      58.45,
      y0 + 3.42,
      16.92,
      9.6,
      1.08,
      0,
    );
    // Red entrance awning
    b.boxCenter('matte', 56.2, y0 + 2.65, 17.32, 4.4, 0.14, 1.05, '#b82824', 0, 0.36, 0);
    // Projecting blue/white sleeve sign 'てら岡'
    b.doubleSign(
      'emis',
      makeVerticalSign('#1c4c96', '#ffffff', ['て', 'ら', '岡'], { border: '#f4f6f8', w: 128, h: 320 }),
      '#1c4c96',
      53.6,
      y0 + 5.1,
      17.45,
      0.62,
      1.95,
      Math.PI * 0.5,
    );
    // Illuminated property display board on sidewalk
    b.box('metal', 61.6, y0, 17.28, 2.4, 1.75, 0.16, '#d8dde2');
    b.boxCenter('lamp', 61.6, y0 + 1.02, 17.38, 2.15, 1.15, 0.04, '#f8f8f0');
    // Ground floor glazing & 2F aluminum windows
    b.boxCenter('glass', 57.6, y0 + 1.35, 16.88, 7.6, 2.35, 0.12, '#344654');
    for (const x of [55.2, 58.6, 62.0]) {
      b.windowPane(x, y0 + 5.35, 16.86, 1.85, 1.32, 's', '#848a90', '#364858');
      b.windowPane(x, y0 + 5.35, 10.64, 1.65, 1.25, 'n', '#848a90', '#364858');
    }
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
      b.railing(
        bowPts[i][0],
        bowPts[i][1],
        bowPts[i + 1][0],
        bowPts[i + 1][1],
        y0 + 7.63,
        0.92,
        '#1f2124',
        0.22,
      );
      b.railing(
        bowPts[i][0],
        bowPts[i][1],
        bowPts[i + 1][0],
        bowPts[i + 1][1],
        y0 + 3.92,
        0.82,
        '#1f2124',
        0.22,
      );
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
    b.box('tile', 5.4, y0 + 10.72, 44.2, 3.7, 0.36, 0.28, '#9e7c80');
    b.box('matte', 11.4, y0 + 10.7, 44.22, 12.6, 0.28, 0.24, '#7d8388');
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
    b.doubleSign(
      'matte',
      makeNorenCanvas('#f2f0ea', '#201c1a', 4, '手打そば'),
      '#f2f0ea',
      2.86,
      y0 + 2.18,
      48.2,
      2.55,
      0.78,
      -Math.PI * 0.5,
    );
    // Calligraphic dark-wood 'くりた' sign on 2F pink fascia
    b.sign(
      'emis',
      makeTextSign('#2f241e', '#e8dcc4', 'くりた', {
        sub: '手打ちそば',
        serif: true,
        border: '#b69872',
        w: 384,
        h: 160,
      }),
      '#2f241e',
      2.74,
      y0 + 3.6,
      49.55,
      2.35,
      0.96,
      -Math.PI * 0.5,
    );
    // White box wall sign on SW corner
    b.sign(
      'emis',
      makeTextSign('#f4f2ec', '#22201e', 'くりた', { border: '#44403c', w: 256, h: 128 }),
      '#f4f2ec',
      2.95,
      y0 + 2.65,
      51.35,
      0.72,
      0.52,
      -Math.PI * 0.5,
    );
    // Yellow stand banner 'カレー南蛮 くりた'
    b.noboriFlag(
      2.55,
      y0,
      49.9,
      makeVerticalSign('#e6be24', '#261e14', ['カ', 'レ', 'ー', '南', '蛮'], {
        border: '#a8281c',
        w: 128,
        h: 384,
      }),
      '#e6be24',
      -Math.PI * 0.5,
    );

    // Adjacent NE corner lot: white pipe-fenced 'くりた専用駐車場' + clipped hedge (x=3.5..17.5, z=36.0..44.0)
    const py = this._gy(10.0, 40.0);
    b.railing(3.6, 36.2, 17.2, 36.2, py, 0.92, '#eaeced', 1.2);
    b.railing(3.6, 36.2, 3.6, 40.4, py, 0.92, '#eaeced', 1.2);
    b.railing(3.6, 41.8, 3.6, 44.0, py, 0.92, '#eaeced', 1.0);
    // Low clipped evergreen hedge tucked behind white steel fence edge
    b.box('matte', 10.6, py, 36.75, 11.4, 0.68, 0.72, '#3d5c32');
    // Green-and-white 'おそば・手打ちうどん くりた専用駐車場' sign facing NORTH onto plaza
    const parkSign = makeTextSign('#eef5f0', '#185e3a', 'おそば・手打ちうどん', {
      sub: 'くりた専用駐車場',
      border: '#185e3a',
      w: 512,
      h: 144,
    });
    b.sign('matte', parkSign, '#eef5f0', 7.6, py + 1.15, 36.1, 4.1, 1.05, Math.PI);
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
    b.sign(
      'emis',
      makeTextSign('#7d6c5f', '#f4f0ea', 'ki・re・i', { sub: 'ライオン堂', serif: true, w: 512, h: 144 }),
      '#7d6c5f',
      3.39,
      y0 + 3.68,
      55.24,
      3.8,
      0.96,
      -Math.PI * 0.5,
    );
  }

  // -------------------------------------------------------------------------
  // 160: W早稲田ゼミ 佐野校 (t05703.jpg, t05706.jpg) — FIXED N<->S reversal!
  // North 3F tower wing (z=67.0..82.2), South 2F rear wing (x>=9.2, clear of 4292!)
  // -------------------------------------------------------------------------
  _buildWasedaZemi(b) {
    const y0 = this._gy(12.6, 74.6);
    // North taller 3F parapet tower wing (x=5.2..20.0, z=67.0..82.2, h=10.6m)
    b.box('tile', 12.6, y0 - SINK, 74.6, 14.8, 10.6 + SINK, 15.2, '#766960');
    // Light beige/tan tile accent band on north cheek
    b.box('tile', 12.6, y0 + 6.9, 67.06, 14.6, 3.1, 0.25, '#b7a28c');
    // South lower 2F rear wing (x=9.2..19.5, z=82.3..92.0, h=7.4m) — STRICTLY x>=9.2 clear of 4292!
    b.box('tile', 14.35, y0 - SINK, 87.15, 10.3, 7.4 + SINK, 9.7, '#766960');
    // Flat roof caps
    b.box('matte', 12.6, y0 + 10.6, 74.6, 15.0, 0.28, 15.4, '#6a6966');
    b.box('matte', 14.35, y0 + 7.4, 87.15, 10.5, 0.25, 9.9, '#6a6966');

    // 2F dark-framed horizontal windows on north 3F wing above piloti portico
    for (const z of [76.0, 79.8]) {
      b.windowPane(5.18, y0 + 5.1, z, 2.8, 1.55, 'w', '#36322f', '#324454');
    }
    b.windowPane(5.18, y0 + 5.1, 70.2, 2.6, 1.55, 'w', '#36322f', '#324454');
    // Recessed dark shadowed 1F piloti entrance along z=75..81
    b.box('matte', 5.25, y0 - 0.1, 78.0, 1.4, 3.2, 6.4, '#282422');
    b.boxCenter('glass', 5.8, y0 + 1.5, 78.0, 0.1, 2.8, 5.4, '#3a4652');
    for (const z of [75.0, 78.0, 81.0]) {
      b.box('tile', 4.95, y0 - 0.1, z, 0.48, 3.4, 0.48, '#766960');
    }
    // Large royal-blue 'W' + silver '早稲田ゼミ' sign on tall 3F north wing west face
    b.sign('emis', makeWasedaLogoSign(), '#766960', 5.15, y0 + 8.65, 73.5, 7.2, 2.6, -Math.PI * 0.5);
    // Vertical blue/red 'W 絶対合格' banner
    b.noboriFlag(
      4.6,
      y0,
      80.5,
      makeVerticalSign('#1b4a9c', '#f4f4f0', ['絶', '対', '合', '格'], { border: '#c82a24', w: 128, h: 384 }),
      '#1b4a9c',
      -Math.PI * 0.5,
    );
  }

  // -------------------------------------------------------------------------
  // 4292: B.c ベリーカフェ (t05706.jpg)
  // -------------------------------------------------------------------------
  _buildBerryCafe(b) {
    const y0 = this._gy(5.56, 89.12);
    // 2F dusty-blush gabled cafe volume (x=2.36..8.76, z=85.62..92.62, h=7.0m)
    b.box('matte', 5.56, y0 - SINK, 89.12, 6.4, 5.5 + SINK, 7.0, '#e2cbc2');
    b.gableRoof('matte', 5.56, y0 + 5.45, 89.12, 6.4, 7.0, 1.55, '#e2cbc2', 'x', 0.04);
    b.gableRoof('tile', 5.56, y0 + 5.55, 89.12, 6.65, 7.35, 1.65, '#685b56', 'x', 0.24);
    // Dark wood 1F cafe entrance + warm glass
    b.box('matte', 2.38, y0 - 0.1, 89.12, 0.34, 2.95, 5.9, '#3a2b24');
    b.boxCenter('glass', 2.19, y0 + 1.45, 89.12, 0.08, 2.25, 4.4, '#44362a');
    // 2F sliding window facing west
    b.windowPane(2.34, y0 + 4.45, 89.12, 2.6, 1.28, 'w', '#6e6460', '#384652');
    // White fascia signboard with crimson 'B.c' + 'ベリーカフェ'
    b.sign('emis', makeBerryCafeSign(), '#f4f2ee', 2.16, y0 + 3.15, 89.12, 5.2, 1.05, -Math.PI * 0.5);
    // '珈琲' cloth banner flag
    b.noboriFlag(
      1.85,
      y0,
      86.2,
      makeVerticalSign('#4a2a24', '#f4ece4', ['珈', '琲'], { border: '#c4a47c', w: 128, h: 320 }),
      '#4a2a24',
      -Math.PI * 0.5,
    );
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
    b.doubleSign(
      'matte',
      makeNorenCanvas('#f4f2ec', '#201b18', 4, '松葉食堂'),
      '#f4f2ec',
      2.72,
      y0 + 1.95,
      95.65,
      2.7,
      0.78,
      -Math.PI * 0.5,
    );
    // Pink '佐野ラーメン' nobori flag
    b.noboriFlag(
      2.25,
      y0,
      93.4,
      makeVerticalSign('#d9526c', '#ffffff', ['佐', '野', 'ラ', 'ー', 'メ', 'ン'], { w: 128, h: 384 }),
      '#d9526c',
      -Math.PI * 0.5,
    );
  }

  // -------------------------------------------------------------------------
  // 427: LANCE 白塗り1Fカフェ・レンガテラス塀 (t05708.jpg)
  // -------------------------------------------------------------------------
  _buildLanceTerrace(b) {
    const y0 = this._gy(8.2, 102.2);
    // Rear low flat utility roof volume matching 427.pts
    const pts = [
      [21.1, 90.49],
      [27.24, 90.73],
      [26.63, 105.24],
      [20.14, 105],
      [20.14, 105.84],
      [9.07, 105.36],
      [9.07, 105.96],
      [5.94, 105.84],
      [6.67, 98.65],
      [18.09, 99.24],
      [18.33, 93.37],
      [20.98, 93.49],
    ];
    b.polyPrism('matte', pts, y0 - SINK, y0 + 4.1, '#c8c6c0', 0.25);
    b.polyPrism('matte', pts, y0 + 4.1, y0 + 4.3, '#7e8082', 0.25);
    // Front weathered off-white 1F box (cx=8.2, cz=102.2, wX=5.4, dZ=6.6, h=4.2m)
    b.box('matte', 8.2, y0 - SINK, 102.2, 5.4, 4.2 + SINK, 6.6, '#e8e8e4');
    b.box('matte', 8.2, y0 + 4.2, 102.2, 5.6, 0.22, 6.8, '#8a8c8a');
    b.boxCenter('glass', 5.46, y0 + 1.45, 102.2, 0.1, 2.4, 3.8, '#36444e');
    // Dark rectangular 'LANCE' plaque
    b.sign(
      'emis',
      makeTextSign('#2a2c30', '#f4f2ee', 'LANCE', { w: 256, h: 96 }),
      '#2a2c30',
      5.42,
      y0 + 3.25,
      102.2,
      2.6,
      0.85,
      -Math.PI * 0.5,
    );
    // Front low brick-and-sandstone terrace wall (x=4.6..6.2) + wrought-iron rail + shrub
    b.box('tile', 4.65, y0 - 0.1, 102.2, 0.42, 0.95, 6.4, '#a66e56');
    b.box('matte', 4.65, y0 + 0.85, 102.2, 0.52, 0.12, 6.5, '#d6cab8');
    b.railing(4.65, 99.1, 4.65, 105.3, y0 + 0.97, 0.55, '#26282c', 0.26);
    b.box('matte', 4.15, y0, 99.8, 0.65, 0.45, 0.65, '#9e6a50');
    b.sphere('matte', 4.15, y0 + 0.72, 99.8, 0.42, '#4a6b38', 8);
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
    // North-side 1F rolled shutter detail (t05708.jpg)
    b.boxCenter('ribbed', 5.2, y0 + 1.35, 106.44, 3.8, 2.45, 0.14, '#c4c6c8');
    // NW-corner '美容室 エステ Men's 凛' teal vertical blade sign (t05708.jpg)
    b.boxCenter('metal', 1.35, y0 + 3.6, 106.42, 0.96, 1.9, 0.16, '#2d5c66');
    b.sign(
      'emis',
      makeVerticalSign('#3c7c88', '#f2f7f8', ['美', '容', '室', '凛'], { border: '#d4eaee', w: 128, h: 256 }),
      '#3c7c88',
      1.35,
      y0 + 3.6,
      106.32,
      0.92,
      1.85,
      Math.PI,
    );
    b.sign(
      'emis',
      makeVerticalSign('#3c7c88', '#f2f7f8', ['美', '容', '室', '凛'], { border: '#d4eaee', w: 128, h: 256 }),
      '#3c7c88',
      1.35,
      y0 + 3.6,
      106.52,
      0.92,
      1.85,
      0,
    );
    // 1F bright lemon-yellow 2024+ fascia sign '青竹手打ち麺 藤谷'
    b.boxCenter('glass', 1.9, y0 + 1.45, 110.88, 0.14, 2.6, 7.2, '#3a342a');
    b.sign(
      'emis',
      makeTextSign('#f2cf2c', '#1e1b18', '青竹手打ち麺 藤谷', {
        sub: '佐野ラーメン',
        border: '#c48f10',
        w: 512,
        h: 128,
      }),
      '#f2cf2c',
      1.26,
      y0 + 3.05,
      110.88,
      7.6,
      1.08,
      -Math.PI * 0.5,
    );
    // Vertical illuminated white projecting sign '佐野囲碁クラブ' on SW corner
    b.doubleSign(
      'emis',
      makeVerticalSign('#f2f2ee', '#222428', ['佐', '野', '囲', '碁', 'ク', 'ラ', 'ブ'], {
        border: '#464a50',
        w: 128,
        h: 512,
      }),
      '#f2f2ee',
      0.85,
      y0 + 5.75,
      114.65,
      0.62,
      2.95,
      0,
    );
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
    // 1F dark wood arched transom doorway surround + yellow fascia sign (t05713.jpg)
    b.boxCenter('matte', 1.88, y0 + 1.35, 126.2, 0.16, 2.35, 4.4, '#443228');
    b.cylCenter('matte', 1.88, y0 + 2.35, 126.2, 1.25, 1.25, 0.18, 14, '#443228', 0, 0, Math.PI * 0.5);
    b.boxCenter('glass', 1.8, y0 + 1.25, 126.2, 0.08, 2.05, 2.4, '#362e26');
    b.cylCenter('glass', 1.8, y0 + 2.25, 126.2, 0.95, 0.95, 0.1, 14, '#362e26', 0, 0, Math.PI * 0.5);
    b.sign(
      'emis',
      makeTextSign('#e6d242', '#a8221c', '優華', {
        sub: 'ラーメン・中華料理',
        border: '#c48f10',
        w: 512,
        h: 128,
      }),
      '#e6d242',
      1.82,
      y0 + 3.55,
      126.2,
      4.8,
      1.12,
      -Math.PI * 0.5,
    );
    // White vertical signboard '優華' on SW corner
    b.doubleSign(
      'emis',
      makeVerticalSign('#f4f2ec', '#28221e', ['優', '華'], { border: '#a8221c', w: 128, h: 320 }),
      '#f4f2ec',
      1.45,
      y0 + 2.65,
      128.95,
      0.52,
      1.75,
      0,
    );
    // Striped barber pole at SW corner (z=129.35)
    b.cyl('lamp', 1.45, y0 + 0.9, 129.35, 0.11, 0.11, 0.9, 10, '#e8eef8');
    b.cyl('matte', 1.45, y0 + 1.2, 129.35, 0.115, 0.115, 0.18, 10, '#b82824');
    b.cyl('matte', 1.45, y0 + 1.5, 129.35, 0.115, 0.115, 0.18, 10, '#1d5aa6');
  }

  // -------------------------------------------------------------------------
  // 3574: 白色切妻2階建店舗・住宅（岩上酒店北隣, t05713.jpg）
  // -------------------------------------------------------------------------
  _buildWhiteGableSetback(b) {
    const y0 = this._gy(10.27, 136.12);
    // Concrete parking apron in setback (x=2.0..5.2)
    b.box('matte', 3.6, y0 - 0.1, 136.12, 3.4, 0.16, 6.8, '#b8b8b4');
    // Crisp white siding 2F E-W gable set back ~3.5m east of road edge
    b.box('ribbed', 10.27, y0 - SINK, 136.12, 10.0, 5.5 + SINK, 6.6, '#e2e2df');
    b.gableRoof('ribbed', 10.27, y0 + 5.45, 136.12, 10.0, 6.6, 1.75, '#e2e2df', 'x', 0.04);
    b.gableRoof('tile', 10.27, y0 + 5.55, 136.12, 10.3, 6.95, 1.85, '#4c5258', 'x', 0.28);
    // Dark window sashes on west gable face & 1F entrance
    b.windowPane(5.25, y0 + 4.35, 134.8, 1.4, 1.2, 'w', '#2f3236', '#324250');
    b.windowPane(5.25, y0 + 4.35, 137.4, 1.4, 1.2, 'w', '#2f3236', '#324250');
    b.windowPane(5.25, y0 + 1.55, 136.12, 2.8, 2.1, 'w', '#2f3236', '#2e3a46');
  }

  // -------------------------------------------------------------------------
  // 1228: Fruits & Wine 岩上酒店 (t05712.jpg, t05713.jpg, t05714.jpg)
  // ROTATED 90 deg so asymmetric sawtooth gable & '酒 果実 乾物' face SOUTH (+Z, z=157.9)!
  // -------------------------------------------------------------------------
  _buildIwakamiSaketen(b) {
    const y0 = this._gy(8.0, 153.0);
    // 3F pale icy-blue horizontal lap-siding main box (x=0.9..15.1, z=148.2..157.8)
    b.box('ribbed', 8.0, y0 - SINK, 153.0, 14.2, 7.6 + SINK, 9.6, '#d9e3eb');

    // Asymmetric sawtooth gable facing SOUTH (+Z, ridge running N-S parallel to 駅前通り!)
    // Tall sharp peak near west edge (x=1.5..3.2, +2.6m above eave), sloping down east to x=15.0
    const gShape = new THREE.Shape();
    gShape.moveTo(-7.1, 0);
    gShape.lineTo(-7.1, 0.55);
    gShape.lineTo(-5.0, 2.65);
    gShape.lineTo(7.1, 0.35);
    gShape.lineTo(7.1, 0);
    gShape.closePath();
    b.extrude('ribbed', gShape, 9.6, 8.0, y0 + 7.55, 148.2, '#d9e3eb', 0, 0, 0, 0.32);
    // Dark slate roof planes matching E-W slope
    b.boxCenter('matte', 1.95, y0 + 9.25, 153.0, 2.45, 0.22, 10.1, '#545b61', 0, 0, 0.78);
    b.boxCenter('matte', 9.05, y0 + 9.15, 153.0, 12.6, 0.22, 10.1, '#545b61', 0, 0, -0.19);

    // Projecting white 1F wraparound canopy (west + south faces)
    b.box('matte', 0.45, y0 + 2.85, 153.0, 1.25, 0.85, 10.4, '#f2f4f6');
    b.box('matte', 8.0, y0 + 2.85, 158.05, 15.6, 0.85, 1.3, '#f2f4f6');
    // Sea-green canvas awnings
    b.boxCenter('matte', -0.1, y0 + 2.62, 153.2, 1.2, 0.14, 5.4, '#2c8a72', 0, 0, -0.35);
    b.boxCenter('matte', 9.2, y0 + 2.62, 158.65, 6.8, 0.14, 1.25, '#2c8a72', 0, 0.35, 0);

    // Orange 'Fruits & Wine' over teal '岩上酒店' fascia on SOUTH face + WEST wrap!
    const iwFascia = makeIwakamiFascia();
    b.sign('emis', iwFascia, '#f0f3f5', 9.2, y0 + 3.32, 158.72, 6.6, 1.48, 0);
    b.sign('emis', iwFascia, '#f0f3f5', 0.08, y0 + 3.32, 153.2, 5.4, 1.32, -Math.PI * 0.5);

    // Tall vertical lettering '酒 果実 乾物' on SOUTH wall (+Z, z=157.94, rotY=0)
    b.sign(
      'matte',
      makeVerticalSign('#d9e3eb', '#2a2a2e', ['酒', '果', '実', '乾', '物'], { serif: true, w: 128, h: 480 }),
      '#d9e3eb',
      4.2,
      y0 + 6.5,
      157.94,
      1.15,
      3.9,
      0,
    );

    // 2F & 3F wide recessed open balcony galleries on east 2/3 of south wall (x=6.8..14.6)
    b.boxCenter('matte', 10.7, y0 + 5.35, 157.76, 7.6, 1.9, 0.35, '#2c3640');
    b.boxCenter('matte', 10.7, y0 + 7.4, 157.76, 7.6, 1.5, 0.35, '#2c3640');
    b.railing(6.8, 157.92, 14.6, 157.92, y0 + 4.45, 0.85, '#f0f2f4', 0.32);
    b.railing(6.8, 157.92, 14.6, 157.92, y0 + 6.72, 0.8, '#f0f2f4', 0.32);

    // White windows on west face & south vertical slots
    b.windowPane(0.88, y0 + 5.7, 151.6, 1.3, 1.85, 'w', '#f0f2f4', '#384c5e');
    b.windowPane(2.1, y0 + 6.1, 157.82, 0.85, 2.2, 's', '#f0f2f4', '#2e4050');

    // Vending machine & colorful fruit crate stacks at SOUTH-WEST corner apron (x=2.0..5.2, z=158.3)
    b.vendingMachine(2.4, y0, 158.3, 's', '#f0f2f4', '#1d5aa6');
    b.box('matte', 4.1, y0, 158.35, 1.2, 0.85, 0.65, '#e68c28');
    b.box('matte', 4.1, y0 + 0.85, 158.35, 1.0, 0.45, 0.62, '#d8b42c');
  }

  // -------------------------------------------------------------------------
  // 2153: タニ薬局 (t05710.jpg, t05714.jpg) — ALIGNED TO NW CHAMFER edge 4!
  // -------------------------------------------------------------------------
  _buildTaniYakkyoku(b) {
    const y0 = this._gy(6.63, 179.87);
    const pts = [
      [7.51, 173.59],
      [11.6, 173.71],
      [11.24, 184.74],
      [-0.07, 184.26],
      [0.05, 180.66],
    ];
    b.polyPrism('matte', pts, y0 - SINK, y0 + 9.4, '#cca89b');
    // Shallow hipped standing-seam metal roof pyramid (not flat slab!)
    b.mansardFrustum('ribbed', 5.9, y0 + 9.4, 179.2, 11.4, 10.9, 3.8, 3.4, 1.05, '#767c80', 0.35);

    // Projecting horizontal belt bands
    b.box('matte', 5.8, y0 + 3.45, 184.55, 11.4, 0.25, 0.3, '#b89486');
    // Projecting rectangular bay window column on west flank (x=-0.18, z=182.2)
    b.box('matte', -0.18, y0 + 0.4, 182.2, 0.65, 8.8, 3.2, '#c09c8f');
    b.windowPane(-0.51, y0 + 5.65, 182.2, 1.85, 1.65, 'w', '#3c3632', '#324250');
    b.windowPane(-0.51, y0 + 8.15, 182.2, 1.85, 1.65, 'w', '#3c3632', '#324250');

    // NW chamfer edge 4: [0.05, 180.66] -> [7.51, 173.59], mid [3.78, 177.125], outward rotY=-2.382 rad
    const rotChamf = -2.382;
    const nx = Math.sin(rotChamf); // -0.6888
    const nz = Math.cos(rotChamf); // -0.7249
    const tx = Math.cos(rotChamf); // tangent along chamfer
    const tz = -Math.sin(rotChamf);
    // Two pairs of wide dark-brown windows on 2F & 3F flush along chamfer
    for (const fy of [5.65, 8.15]) {
      for (const off of [-2.1, 2.1]) {
        b.orientedWindowPane(
          3.78 + tx * off + nx * 0.04,
          y0 + fy,
          177.125 + tz * off + nz * 0.04,
          1.95,
          1.55,
          rotChamf,
          '#3c3632',
          '#324250',
        );
      }
    }
    // Flush 'タニ薬局' signage & sliding glass entrance rotated -2.382 rad
    b.sign(
      'emis',
      makeTextSign('#cca89b', '#3a2c26', 'タニ薬局', { w: 480, h: 128 }),
      '#cca89b',
      3.72,
      y0 + 3.55,
      177.07,
      4.6,
      1.15,
      rotChamf,
    );
    b.boxCenter('glass', 3.74, y0 + 1.45, 177.09, 4.2, 2.5, 0.14, '#2c363e', rotChamf);
    // Small yellow '漢方相談' stand sign
    b.box('matte', 1.4, y0, 178.4, 0.48, 1.15, 0.42, '#e8c42c');
  }

  // -------------------------------------------------------------------------
  // 3634: 白シャッター2階建店舗（タニ薬局南隣, t05717.jpg）
  // -------------------------------------------------------------------------
  _buildTaniSouthShutter(b) {
    const y0 = this._gy(5.04, 188.28);
    b.box('tile', 5.04, y0 - SINK, 188.28, 9.5, 7.2 + SINK, 6.8, '#dbd8d2');
    b.box('matte', 5.04, y0 + 7.2, 188.28, 9.7, 0.25, 7.0, '#7c7e80');
    // Wide 1F dark steel shutter garage + flat metal canopy
    b.boxCenter('ribbed', 0.26, y0 + 1.45, 188.28, 0.14, 2.75, 5.6, '#484c50');
    b.box('metal', -0.22, y0 + 2.95, 188.28, 1.1, 0.18, 6.4, '#62666a');
    // Asymmetric 2F windows
    b.windowPane(0.28, y0 + 5.25, 186.6, 1.85, 1.4, 'w', '#36383a', '#30404e');
    b.windowPane(0.28, y0 + 5.25, 190.1, 1.15, 1.4, 'w', '#36383a', '#30404e');
  }

  // -------------------------------------------------------------------------
  // 4058: 洋品の小野屋 (t05710.jpg, t05717.jpg)
  // -------------------------------------------------------------------------
  _buildOnoyaApparel(b) {
    const y0 = this._gy(4.92, 194.57);
    b.box('tile', 4.92, y0 - SINK, 194.57, 9.5, 7.6 + SINK, 5.5, '#e2ddd4');
    // Distinctive stepped-peak west parapet
    b.box('tile', 0.42, y0 + 7.6, 194.57, 0.55, 0.72, 4.4, '#e2ddd4');
    b.box('tile', 0.42, y0 + 8.32, 194.57, 0.55, 0.48, 2.2, '#e2ddd4');
    // 1F beige shutters
    b.boxCenter('ribbed', 0.15, y0 + 1.35, 194.57, 0.14, 2.55, 4.7, '#d4cbb8');
    // Emerald-green & yellow-green striped scalloped awning
    b.sign(
      'matte',
      makeStripedAwning('#1c844c', '#88c444', 256, 128, 10),
      '#1c844c',
      -0.45,
      y0 + 2.55,
      194.57,
      5.1,
      0.96,
      -Math.PI * 0.5,
      -0.52,
    );
    // Cream fascia sign '洋品の小野屋'
    b.sign(
      'emis',
      makeTextSign('#f4f2ea', '#262422', '洋品の小野屋', { serif: true, border: '#7a746c', w: 512, h: 112 }),
      '#f4f2ea',
      0.12,
      y0 + 3.45,
      194.57,
      5.1,
      0.92,
      -Math.PI * 0.5,
    );
    // 2F sliding window + iron railing + AC unit
    b.windowPane(0.16, y0 + 5.45, 194.57, 2.8, 1.45, 'w', '#5a5652', '#344452');
    b.railing(0.0, 193.0, 0.0, 196.1, y0 + 4.72, 0.72, '#3a3836', 0.24);
    b.box('matte', -0.04, y0 + 4.75, 196.65, 0.32, 0.54, 0.72, '#e2e4e6');
  }

  // -------------------------------------------------------------------------
  // 1291: 共和証券 佐野支店 (t05703.jpg, t05710.jpg, t05717.jpg, t05802.jpg)
  // Respects NW cutout notch so ZERO overlap with 4058 洋品の小野屋!
  // -------------------------------------------------------------------------
  _buildKyowaShoken(b) {
    const y0 = this._gy(7.28, 201.71);
    const bodyPts = [
      [14.24, 195.89],
      [14.0, 206.2],
      [-0.55, 205.84],
      [-0.31, 198.05],
      [9.91, 198.29],
      [10.03, 195.89],
    ];
    // Main 4F dark chocolate-brown ceramic brick-tile tower honoring NW cutout notch
    b.polyPrism('tile', bodyPts, y0 - SINK, y0 + 12.2, '#4a3833', 0.35);
    // Light grey/cream granite 1F lobby base (inset cleanly along notched west body)
    b.polyPrism('matte', bodyPts, y0 - SINK, y0 + 3.45, '#d9d8d4', 0.25);
    // Rear cream service wing (east side)
    b.box('matte', 12.4, y0 - SINK, 200.8, 3.8, 13.8 + SINK, 7.6, '#d6d0c4');
    // Tightened overhanging 4F parapet crown (crown_west_x=-1.45, wX=15.4, cx=6.25, z=197.4..206.2)
    b.box('tile', 6.25, y0 + 11.4, 201.8, 15.4, 3.4, 8.8, '#4a3833');
    b.box('matte', 6.25, y0 + 14.8, 201.8, 15.6, 0.25, 9.0, '#3b2c28');
    // Subtle shallow gable overhang relief framing west-facing '共和証券' lettering
    b.gableRoof('matte', -1.25, y0 + 14.8, 201.8, 0.65, 8.9, 0.52, '#3b2c28', 'x', 0.05);
    // 4 small white floodlight arms along top west edge
    for (const z of [198.4, 200.6, 202.9, 205.2]) {
      b.boxCenter('lamp', -1.62, y0 + 15.05, z, 0.28, 0.16, 0.22, '#fff8e8');
    }
    // Crisp white bold '共和証券' lettering on North, West, and South faces of crown
    const kwSign = makeTextSign('#4a3833', '#f4f2ee', '共和証券', { w: 512, h: 144 });
    b.sign('emis', kwSign, '#4a3833', -1.49, y0 + 13.1, 201.8, 7.8, 2.2, -Math.PI * 0.5);
    b.sign('emis', kwSign, '#4a3833', 6.25, y0 + 13.1, 197.36, 7.4, 2.1, Math.PI);
    b.sign('emis', kwSign, '#4a3833', 6.25, y0 + 13.1, 206.24, 7.4, 2.1, 0);

    // Wide dark-framed reflective windows on 2F & 3F west face
    for (const fy of [5.45, 8.95]) {
      for (const z of [199.6, 204.0]) {
        b.windowPane(-0.43, y0 + fy, z, 2.8, 2.05, 'w', '#2c2624', '#30485e');
      }
      b.windowPane(4.6, y0 + fy, 198.18, 2.2, 1.8, 'n', '#2c2624', '#30485e');
      b.windowPane(4.6, y0 + fy, 206.02, 2.2, 1.8, 's', '#2c2624', '#30485e');
    }
    // 1F entrance glass & blue plaque
    b.boxCenter('glass', -0.45, y0 + 1.65, 201.9, 0.14, 2.9, 4.8, '#2d4052');
    b.sign(
      'matte',
      makeTextSign('#1b4a9c', '#ffffff', '共和証券', { w: 256, h: 96 }),
      '#1b4a9c',
      -0.5,
      y0 + 1.7,
      204.9,
      1.4,
      0.55,
      -Math.PI * 0.5,
    );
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
    // Three white/mint-green trimmed peaked entrance canopies!
    for (const z of [209.1, 212.1, 215.1]) {
      b.gableRoof('matte', -1.25, y0 + 2.82, z, 1.65, 2.55, 0.85, '#dceae2', 'x', 0.06);
      b.box('matte', -2.02, y0 + 2.78, z, 0.12, 0.16, 2.66, '#2e845c');
      b.boxCenter('glass', -1.9, y0 + 3.05, z, 0.08, 0.55, 2.0, '#c8e0d8');
    }
    // Large emerald-green horizontal billboard on 2F west wall
    b.sign(
      'emis',
      makeTextSign('#2e845c', '#f6f8f4', '東進衛星予備校', {
        sub: '佐野駅前校',
        border: '#1d5a3e',
        w: 512,
        h: 144,
      }),
      '#2e845c',
      -0.58,
      y0 + 6.3,
      212.1,
      6.2,
      1.85,
      -Math.PI * 0.5,
    );
    // Vertical green projecting blade sign on SW corner
    b.doubleSign(
      'emis',
      makeVerticalSign('#2e845c', '#ffffff', ['東', '進', '衛', '星', '予', '備', '校'], { w: 128, h: 512 }),
      '#2e845c',
      -1.05,
      y0 + 6.2,
      217.0,
      0.65,
      3.2,
      0,
    );
  }

  // -------------------------------------------------------------------------
  // 2837: 欧州切妻オフィス (t05717.jpg, t05719.jpg) — twin-stepped gable + lancet window
  // -------------------------------------------------------------------------
  _buildEuroGableOffice(b) {
    const y0 = this._gy(3.25, 223.32);
    // Main north wing + slightly stepped south turret wing
    b.box('matte', 3.25, y0 - SINK, 221.9, 8.2, 8.5 + SINK, 7.1, '#dddad6');
    b.gableRoof('matte', 3.25, y0 + 8.45, 221.9, 8.2, 7.1, 2.85, '#dddad6', 'x', 0.05);
    b.gableRoof('matte', 3.25, y0 + 8.55, 221.9, 8.5, 7.5, 2.95, '#6a6c6f', 'x', 0.28);
    // Shorter stepped south gable turret
    b.box('matte', 3.25, y0 - SINK, 226.85, 8.0, 7.3 + SINK, 2.9, '#d6d3ce');
    b.gableRoof('matte', 3.25, y0 + 7.25, 226.85, 8.0, 2.9, 1.9, '#d6d3ce', 'x', 0.04);
    b.gableRoof('matte', 3.25, y0 + 7.35, 226.85, 8.3, 3.2, 2.0, '#6a6c6f', 'x', 0.22);
    // Deep dark chocolate-brown 1F cantilevered fascia canopy
    b.box('matte', -1.25, y0 + 2.95, 223.32, 1.2, 0.72, 10.2, '#332a25');
    b.boxCenter('ribbed', -0.9, y0 + 1.45, 223.32, 0.14, 2.8, 8.6, '#b8b4ae');
    // Tall narrow white-framed 2F windows + pointed lancet 3F gable window
    for (const z of [220.4, 223.3, 226.2]) {
      b.windowPane(-0.88, y0 + 5.7, z, 1.15, 2.15, 'w', '#f0f0ec', '#32404e');
    }
    b.windowPane(-0.88, y0 + 9.25, 221.9, 1.25, 1.75, 'w', '#f0f0ec', '#2e3c4a');
    b.gableRoof('metal', -0.92, y0 + 10.05, 221.9, 0.16, 1.4, 0.65, '#f0f0ec', 'x', 0.02);
    b.railing(-1.08, 224.8, -1.08, 227.6, y0 + 4.45, 0.85, '#242426', 0.22);
    // Office lettering plaque
    b.sign(
      'matte',
      makeTextSign('#f4f2ee', '#332a25', 'STATION OFFICE', { w: 256, h: 64 }),
      '#f4f2ee',
      -1.86,
      y0 + 3.31,
      221.9,
      2.4,
      0.44,
      -Math.PI * 0.5,
    );
    // Red-and-white vending machine at SW corner
    b.vendingMachine(-1.25, y0, 227.6, 'w', '#f2f0ec', '#c82422');
  }

  // -------------------------------------------------------------------------
  // 1469: 黄土色3階建店舗ビル（開倫塾北隣, t05718.jpg, t05802.jpg）
  // -------------------------------------------------------------------------
  _buildOchreCommercial3F(b) {
    const y0 = this._gy(4.08, 241.51);
    const pts = [
      [4.02, 235.58],
      [9.43, 235.7],
      [9.19, 247.45],
      [-1.27, 247.21],
      [-1.15, 240.38],
      [-0.67, 240.38],
      [-0.55, 236.3],
      [4.02, 236.3],
    ];
    b.polyPrism('matte', pts, y0 - SINK, y0 + 9.8, '#d4bc96', 0.25);
    b.polyPrism('matte', pts, y0 + 9.8, y0 + 10.12, '#8b7d66', 0.25);
    // Stepped parapet accent corner on NW
    b.box('matte', 1.4, y0 + 10.12, 237.8, 3.8, 0.65, 2.6, '#d4bc96');
    // 1F grey rolled shutter + glass door
    b.boxCenter('ribbed', -1.24, y0 + 1.45, 243.8, 0.14, 2.75, 4.8, '#7a7d80');
    b.boxCenter('glass', -0.62, y0 + 1.45, 238.4, 0.12, 2.55, 2.4, '#34424e');
    // 2F dark bronze balcony rail + windows
    b.windowPane(-1.21, y0 + 5.15, 243.6, 3.6, 1.55, 'w', '#3c342e', '#324250');
    b.railing(-1.42, 241.6, -1.42, 245.6, y0 + 4.35, 0.92, '#483b32', 0.24);
    b.windowPane(-1.21, y0 + 8.15, 243.6, 3.6, 1.45, 'w', '#3c342e', '#324250');
    // Small red rectangular wall plaque
    b.boxCenter('matte', -1.3, y0 + 3.45, 246.2, 0.08, 0.48, 0.95, '#b82824');
  }

  // -------------------------------------------------------------------------
  // 3042: 開倫塾 佐野校（2014写真位置, t05718.jpg, t05802.jpg, t05806.jpg）
  // -------------------------------------------------------------------------
  _buildKairinjuku2014(b) {
    const y0 = this._gy(5.94, 250.63);
    // Dark cool-grey 2F E-W gabled building (14.3 x 5.6 x 7.6m)
    b.box('matte', 5.94, y0 - SINK, 250.63, 14.3, 6.2 + SINK, 5.6, '#525558');
    b.gableRoof('matte', 5.94, y0 + 6.15, 250.63, 14.3, 5.6, 1.45, '#525558', 'x', 0.04);
    b.gableRoof('tile', 5.94, y0 + 6.25, 250.63, 14.6, 5.9, 1.55, '#3c4044', 'x', 0.24);
    // Twin small square gable windows on west facade
    b.windowPane(-1.24, y0 + 5.1, 249.4, 0.95, 0.95, 'w', '#2c2e30', '#384858');
    b.windowPane(-1.24, y0 + 5.1, 251.9, 0.95, 0.95, 'w', '#2c2e30', '#384858');
    // Dark green/charcoal 'KAIRINJUKU' 1F fascia & glass storefront
    b.boxCenter('glass', -1.24, y0 + 1.45, 250.63, 0.12, 2.5, 4.4, '#2d3a36');
    b.sign(
      'emis',
      makeTextSign('#1b4a34', '#f2f7f3', 'KAIRINJUKU', {
        sub: '開倫塾 佐野校',
        border: '#2e845c',
        w: 512,
        h: 128,
      }),
      '#1b4a34',
      -1.32,
      y0 + 3.2,
      250.63,
      5.1,
      0.96,
      -Math.PI * 0.5,
    );
    // Giant vertical emerald-green projecting blade sign '開倫塾' on SW corner
    b.boxCenter('metal', -1.85, y0 + 4.8, 253.25, 0.92, 3.85, 0.24, '#1b6f3f');
    const kj = makeVerticalSign('#1b6f3f', '#f6faf6', ['開', '倫', '塾'], {
      border: '#d4eee0',
      w: 128,
      h: 384,
    });
    b.sign('emis', kj, '#1b6f3f', -1.85, y0 + 4.8, 253.11, 0.88, 3.7, Math.PI);
    b.sign('emis', kj, '#1b6f3f', -1.85, y0 + 4.8, 253.39, 0.88, 3.7, 0);
  }

  // -------------------------------------------------------------------------
  // 3114: CHINA RESTAURANT TSURU (t05802.jpg) — solid brick parapet + 3x2 attic window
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
    // 3x2 attic mullioned window directly beneath semicircular fanlight arch
    b.windowPane(-1.62, y0 + 7.95, 261.52, 2.0, 1.55, 'w', '#f2f0ea', '#4a6070');
    b.boxCenter('metal', -1.69, y0 + 7.95, 261.52, 0.03, 0.05, 2.0, '#f2f0ea');
    b.boxCenter('metal', -1.69, y0 + 7.95, 260.86, 0.03, 1.55, 0.04, '#f2f0ea');
    b.boxCenter('metal', -1.69, y0 + 7.95, 262.18, 0.03, 1.55, 0.04, '#f2f0ea');
    b.cylCenter('metal', -1.66, y0 + 8.75, 261.52, 1.0, 1.0, 0.14, 14, '#f2f0ea', 0, 0, Math.PI * 0.5);
    b.cylCenter('glass', -1.7, y0 + 8.75, 261.52, 0.86, 0.86, 0.08, 14, '#4a6070', 0, 0, Math.PI * 0.5);
    // 2F mullioned windows & SOLID red-brown brick balcony parapet wall (t05802.jpg)
    b.windowPane(-1.62, y0 + 5.05, 259.6, 1.65, 1.45, 'w', '#f2f0ea', '#384654');
    b.windowPane(-1.62, y0 + 5.05, 263.4, 1.65, 1.45, 'w', '#f2f0ea', '#384654');
    b.box('matte', -2.05, y0 + 3.35, 261.52, 0.9, 0.24, 6.4, '#4a382c');
    b.box('tile', -2.42, y0 + 3.59, 261.52, 0.22, 1.02, 6.2, '#8c574a');
    b.box('matte', -2.42, y0 + 4.61, 261.52, 0.28, 0.1, 6.3, '#5a3a2c');
    // Oval crest plaque 'CHINA RESTAURANT TSURU' flush on solid brick parapet center
    b.sign('emis', makeTsuruCrest(), '#285e68', -2.56, y0 + 4.1, 261.52, 2.35, 1.38, -Math.PI * 0.5);
    // 1F entrance
    b.windowPane(-1.62, y0 + 1.55, 261.52, 2.8, 2.1, 'w', '#4a382c', '#3c342c');
  }

  // -------------------------------------------------------------------------
  // 3259: タピオカのお店EMMA 佐野店 (UPGRADED 2F->3F, h=9.8m, t05806.jpg)
  // -------------------------------------------------------------------------
  _buildEmmaBuilding3F(b) {
    const y0 = this._gy(3.39, 269.51);
    // Cream/white 3F steep E-W gable with brown bargeboards
    b.box('matte', 3.39, y0 - SINK, 269.51, 10.4, 8.0 + SINK, 7.2, '#eae6de');
    b.gableRoof('matte', 3.39, y0 + 7.95, 269.51, 10.4, 7.2, 1.85, '#eae6de', 'x', 0.04);
    b.gableRoof('tile', 3.39, y0 + 8.05, 269.51, 10.7, 7.55, 1.95, '#6a4c3e', 'x', 0.28);
    // Flat white projecting 1F awning canopy over pink-accented 'EMMA' storefront
    b.box('matte', -2.18, y0 + 3.05, 269.51, 0.85, 0.22, 6.8, '#f4f4f2');
    b.boxCenter('glass', -1.84, y0 + 1.45, 269.51, 0.12, 2.6, 5.4, '#3a3438');
    b.sign('emis', makeEmmaSign(), '#f6eff1', -2.62, y0 + 3.22, 269.51, 4.8, 0.88, -Math.PI * 0.5);
    // Recessed 2F & 3F dark-rail balconies
    for (const fy of [4.1, 6.6]) {
      b.boxCenter('matte', -1.78, y0 + fy + 0.9, 269.51, 0.25, 1.65, 5.2, '#3c3e42');
      b.railing(-1.92, 266.9, -1.92, 272.1, y0 + fy, 0.92, '#2a2c30', 0.24);
    }
  }

  // -------------------------------------------------------------------------
  // 4315: 薄茶3階建狭小ビル（EMMA南隣, UPGRADED 2F->3F, h=10.2m, t05806.jpg）
  // -------------------------------------------------------------------------
  _buildPeachTower3F(b) {
    const y0 = this._gy(3.09, 275.7);
    // Narrow warm peach-beige 3F box + low west-sloping shed roof
    b.box('matte', 3.09, y0 - SINK, 275.7, 10.2, 9.7 + SINK, 4.4, '#d9c5b4');
    b.boxCenter('matte', 3.09, y0 + 9.95, 275.7, 10.5, 0.24, 4.7, '#6c6e72', 0, 0, 0.05);
    // Recessed dark 1F storefront + twin dark windows on 2F & 3F
    b.boxCenter('glass', -2.04, y0 + 1.45, 275.7, 0.14, 2.55, 3.2, '#2e343c');
    for (const fy of [5.1, 8.0]) {
      b.windowPane(-2.03, y0 + fy, 274.7, 1.25, 1.38, 'w', '#323438', '#2f3d4b');
      b.windowPane(-2.03, y0 + fy, 276.7, 1.25, 1.38, 'w', '#323438', '#2f3d4b');
    }
  }

  // -------------------------------------------------------------------------
  // 4191: 白3階建角地店舗・住宅（岬広場北東角, UPGRADED 2F->3F, h=9.6m, t05806.jpg）
  // -------------------------------------------------------------------------
  _buildWhiteCornerBox3F(b) {
    const y0 = this._gy(2.88, 280.52);
    b.box('matte', 2.88, y0 - SINK, 280.52, 10.1, 9.6 + SINK, 4.7, '#f2f3f5');
    b.box('matte', 2.88, y0 + 9.6, 280.52, 10.3, 0.22, 4.9, '#9a9fa4');
    // Dark glass 1F storefront
    b.boxCenter('glass', -2.19, y0 + 1.45, 280.52, 0.12, 2.55, 3.8, '#2d3740');
    // Projecting white balcony boxes on 2F/3F west face overlooking 岬広場
    for (const fy of [3.7, 6.6]) {
      b.box('matte', -2.48, y0 + fy, 280.52, 0.72, 1.15, 4.2, '#f2f3f5');
      b.windowPane(-2.19, y0 + fy + 1.45, 280.52, 2.8, 1.45, 'w', '#44484e', '#324456');
      // Dark-framed horizontal windows along south flank
      b.windowPane(1.6, y0 + fy + 1.45, 282.89, 2.6, 1.15, 's', '#44484e', '#324456');
      b.windowPane(5.4, y0 + fy + 1.45, 282.89, 2.6, 1.15, 's', '#44484e', '#324456');
    }
  }

  // -------------------------------------------------------------------------
  // 2097: 養老乃瀧 佐野市役所前店 (高砂町69, Gion-dori south side, t05715.jpg)
  // -------------------------------------------------------------------------
  _buildYoroNoTaki(b) {
    const y0 = this._gy(40.31, 180.83);
    // White 3F izakaya building facing North (-Z) onto Gion-dori
    b.box('matte', 40.3, y0 - SINK, 180.8, 9.0, 10.4 + SINK, 11.4, '#e8eaed');
    b.box('matte', 40.3, y0 + 10.4, 180.8, 9.2, 0.28, 11.6, '#54585c');
    // Recessed 3F terrace openings with curved concrete arch spandrels (t05715.jpg)
    b.boxCenter('matte', 40.3, y0 + 8.35, 175.05, 7.6, 2.55, 0.35, '#4a4c50');
    const archSpandrel = new THREE.Shape();
    archSpandrel.moveTo(-4.4, 0);
    archSpandrel.lineTo(-4.4, 3.4);
    archSpandrel.lineTo(4.4, 3.4);
    archSpandrel.lineTo(4.4, 0);
    archSpandrel.lineTo(3.85, 0);
    archSpandrel.lineTo(3.85, 1.4);
    archSpandrel.absarc(2.1, 1.4, 1.75, 0, Math.PI, false);
    archSpandrel.lineTo(0.35, 0);
    archSpandrel.lineTo(-0.35, 0);
    archSpandrel.lineTo(-0.35, 1.4);
    archSpandrel.absarc(-2.1, 1.4, 1.75, 0, Math.PI, false);
    archSpandrel.lineTo(-3.85, 0);
    archSpandrel.closePath();
    b.extrude('matte', archSpandrel, 0.42, 40.3, y0 + 6.95, 174.75, '#e8eaed', 0, 0, 0, 0.25);
    b.railing(36.7, 174.9, 43.9, 174.9, y0 + 6.98, 0.95, '#282a2e', 0.22);
    // 2F windows with iron rails
    for (const x of [38.2, 42.4]) {
      b.windowPane(x, y0 + 5.15, 175.08, 2.1, 1.55, 'n', '#2c2e32', '#344250');
      b.railing(x - 1.15, 174.82, x + 1.15, 174.82, y0 + 4.35, 0.72, '#242629', 0.2);
    }
    // 1F dark wood trim + tiled mini-eave + cream horizontal fascia with left gourd emblem
    b.box('matte', 40.3, y0 - 0.1, 175.0, 8.6, 3.0, 0.35, '#2d241e');
    b.box('matte', 40.3, y0 + 2.85, 174.55, 9.1, 0.24, 1.15, '#3b3e42', 0, -0.25, 0);
    b.sign('emis', makeYoroFascia(), '#e3d6be', 40.3, y0 + 3.62, 174.82, 7.8, 1.35, Math.PI);
    // Tall vertical illuminated white blade sign with red gourd icon
    b.doubleSign(
      'emis',
      makeVerticalSign('#f4f2ee', '#221c18', ['養', '老', '乃', '瀧'], {
        icon: 'gourd',
        serif: true,
        border: '#44484e',
        w: 128,
        h: 512,
      }),
      '#f4f2ee',
      35.85,
      y0 + 6.95,
      174.15,
      0.92,
      4.1,
      Math.PI * 0.5,
    );
  }

  // -------------------------------------------------------------------------
  // 3337: 餃子太郎分店 (Gion-dori, directly east of 2097, t05715.jpg)
  // -------------------------------------------------------------------------
  _buildGyozaTaroBunten(b) {
    const y0 = this._gy(47.98, 181.32);
    const pts = [
      [45.28, 175.39],
      [51.29, 175.75],
      [50.69, 187.26],
      [44.68, 187.02],
    ];
    // 2F cream/beige shophouse facing North (-Z)
    b.polyPrism('matte', pts, y0 - SINK, y0 + 7.0, '#dfd8c8', 0.25);
    b.polyPrism('matte', pts, y0 + 7.0, y0 + 7.28, '#666460', 0.25);
    // Tiled 1F eave + low dark wood fence
    b.boxCenter('tile', 48.28, y0 + 2.75, 175.1, 6.1, 0.22, 0.95, '#3b3e42', 0, -0.28, 0);
    b.box('matte', 48.28, y0, 174.82, 5.4, 0.95, 0.16, '#3c2e24');
    // 2F sliding aluminum window
    b.windowPane(48.28, y0 + 5.15, 175.56, 3.2, 1.4, 'n', '#8a8e92', '#344452');
    // Projecting vertical black sign '餃子太郎分店'
    b.boxCenter('metal', 45.22, y0 + 4.85, 174.6, 0.16, 2.8, 0.62, '#242426');
    const gz = makeVerticalSign('#242426', '#f4f2ec', ['餃', '子', '太', '郎', '分', '店'], {
      border: '#c4a862',
      w: 128,
      h: 480,
    });
    b.sign('emis', gz, '#242426', 45.12, y0 + 4.85, 174.6, 0.6, 2.7, -Math.PI * 0.5);
    b.sign('emis', gz, '#242426', 45.32, y0 + 4.85, 174.6, 0.6, 2.7, Math.PI * 0.5);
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
    b.sign(
      'emis',
      makeTextSign('#ebeef0', '#1d3a68', '駐輪場・レンタサイクル', { border: '#7a828a', w: 512, h: 96 }),
      '#ebeef0',
      -19.0,
      y0 + 3.45,
      49.6,
      6.2,
      0.78,
      Math.PI * 0.5,
    );
    // Bold cobalt-blue lettering 'レンタサイクル' on NORTH 2F white ribbed wall (shifted east so pole at -25.8 never blocks it!)
    b.sign(
      'matte',
      makeTextSign('#ebeef0', '#1d4b8c', 'レンタサイクル', { w: 512, h: 128 }),
      '#ebeef0',
      -22.5,
      y0 + 5.75,
      45.0,
      5.8,
      1.32,
      Math.PI,
    );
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
    // Bright red Japan Post mailbox ('〒') shifted east to x=-20.6, z=43.05 (t05701.jpg right edge)
    b.box('matte', -20.6, y0, 43.05, 0.48, 1.38, 0.48, '#c82622');
    b.box('matte', -20.6, y0 + 1.38, 43.05, 0.54, 0.14, 0.54, '#a61c1a');
    // Rows of parked bicycles along north front & inside east garage bay
    for (let i = 0; i < 5; i++) {
      b.bicycle(-25.4 + i * 1.12, y0, 42.95, 0.12, i % 2 === 0 ? '#2a5a9a' : '#7a7e82');
    }
    for (let i = 0; i < 4; i++) {
      b.bicycle(-19.65, y0, 46.8 + i * 1.45, Math.PI * 0.5, i % 2 === 0 ? '#b8322a' : '#32724c');
    }
  }

  // -------------------------------------------------------------------------
  // 555: セブン-イレブン 佐野駅前店 + Towering 7&i Pole Sign (t05508, t05701, t05702)
  // Primary storefront faces NORTH (-Z, onto 昇栄通り/rotary) & wraps NE chamfer (frontEdge=12)!
  // -------------------------------------------------------------------------
  _buildSevenEleven(b) {
    const y0 = this._gy(-30.62, 40.77);
    const pts = [
      [-26.29, 34.61],
      [-21.48, 38.69],
      [-21.96, 39.17],
      [-19.8, 41.45],
      [-19.68, 43.97],
      [-34.11, 44.21],
      [-33.99, 50.2],
      [-37.6, 50.32],
      [-37.6, 48.16],
      [-37.96, 48.16],
      [-38.2, 36.41],
      [-37.0, 36.41],
      [-37.0, 34.85],
    ];
    // Exact 13-vertex polygon mass with h=4.3m flat tan parapet
    b.polyPrism('tile', pts, y0 - SINK, y0 + 4.3, '#9e826c', 0.34);
    b.polyPrism('matte', pts, y0 + 4.3, y0 + 4.54, '#b4ada6', 0.25);

    const f7 = make7ElevenFascia();
    // PRIMARY orange-green-red 7-ELEVEN fascia & sliding glass entrance on NORTH (-Z) face!
    b.sign('emis', f7, '#f2eee6', -31.65, y0 + 3.55, 34.65, 10.6, 1.15, Math.PI);
    b.boxCenter('glass', -31.65, y0 + 1.5, 34.72, 7.6, 2.55, 0.14, '#32404a');
    b.boxCenter('metal', -31.65, y0 + 1.5, 34.66, 0.08, 2.55, 0.1, '#d8dde2');

    // Wrap 7-ELEVEN fascia & corner glass along NE chamfer edge ([-26.29,34.61] -> [-21.48,38.69])
    const cDx = -21.48 - -26.29;
    const cDz = 38.69 - 34.61;
    const cLen = Math.hypot(cDx, cDz);
    const cMx = (-26.29 + -21.48) * 0.5;
    const cMz = (34.61 + 38.69) * 0.5;
    const cNx = cDz / cLen;
    const cNz = -cDx / cLen;
    const cRot = Math.atan2(cNx, cNz);
    b.sign('emis', f7, '#f2eee6', cMx + cNx * 0.1, y0 + 3.55, cMz + cNz * 0.1, cLen - 0.15, 1.15, cRot);
    b.boxCenter(
      'glass',
      cMx + cNx * 0.06,
      y0 + 1.5,
      cMz + cNz * 0.06,
      cLen * 0.68,
      2.5,
      0.14,
      '#32404a',
      cRot,
    );

    // Wrap fascia along West face (x=-38.26), keeping East wall behind 1804 plain tan brick
    b.sign('emis', f7, '#f2eee6', -38.18, y0 + 3.55, 42.3, 11.4, 1.12, -Math.PI * 0.5);
    b.boxCenter('glass', -38.12, y0 + 1.5, 42.3, 0.12, 2.45, 7.6, '#32404a');

    // Towering White Single-Pole '7&i HOLDINGS' Pylon Sign at (-25.8, 43.0), height 13.8m
    const py = this._gy(-25.8, 43.0);
    b.cyl('metal', -25.8, py - SINK, 43.0, 0.22, 0.26, 13.8 + SINK, 12, '#eef0f2');
    b.box('metal', -24.65, py + 13.65, 43.0, 2.5, 0.24, 0.24, '#eef0f2');
    const f7Logo = make7iPylonLogo();
    b.box('metal', -24.55, py + 10.95, 43.0, 2.1, 2.1, 0.42, '#dcdfe2');
    b.sign('emis', f7Logo, '#f4f5f6', -24.55, py + 12.0, 43.23, 2.02, 2.02, 0);
    b.sign('emis', f7Logo, '#f4f5f6', -24.55, py + 12.0, 42.77, 2.02, 2.02, Math.PI);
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
      b.cyl(
        'matte',
        xGate,
        yGround - SINK,
        zPlinth,
        0.24,
        0.33,
        1.65 + SINK,
        8,
        '#727578',
        0,
        Math.PI / 8,
        0,
      );
      // Dark bronze vertical name plaque '駅前一番街' facing EAST onto Ekimae-dori
      b.sign(
        'emis',
        makeVerticalSign('#383430', '#e4d8c0', ['駅', '前', '一', '番', '街'], {
          serif: true,
          border: '#9c8664',
          w: 96,
          h: 320,
        }),
        '#383430',
        xGate + 0.3,
        yGround + 0.92,
        zPlinth,
        0.22,
        0.72,
        Math.PI * 0.5,
      );
      // Round brushed-silver steel pole (1.65m -> 4.90m) with flared conical capital collar
      b.cyl('metal', xGate, yGround + 1.65, zPlinth, 0.11, 0.11, 3.25, 12, '#8c9298');
      b.cyl('metal', xGate, yGround + 4.78, zPlinth, 0.3, 0.13, 0.32, 12, '#9ca2a8');
      // Twin small red/orange spot bulbs mounted near the capital base (t05704.jpg)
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
        const yL = yBase + 4.72 + Math.sin(t * Math.PI * 0.5) * 1.72;
        archPtsUpper.push([xGate, yU, z]);
        archPtsLower.push([xGate, yL, z]);
      }
      // Twin brushed-silver truss ribs flanking canopy width (+X / -X)
      const wHalf = 0.36;
      for (const ox of [-wHalf, wHalf]) {
        b.tube(
          'metal',
          archPtsUpper.map((p) => [p[0] + ox, p[1], p[2]]),
          0.032,
          6,
          '#aeb6be',
          14,
        );
        b.tube(
          'metal',
          archPtsLower.map((p) => [p[0] + ox, p[1], p[2]]),
          0.026,
          6,
          '#9098a0',
          14,
        );
        // Outward diagonal back-brace knee from capital
        b.tube(
          'metal',
          [
            [xGate + ox * 0.45, yBase + 4.86, zPlinth],
            [xGate + ox, yBase + 5.42, zPlinth - dirZ * 0.28],
            archPtsUpper[3].map((v, k) => (k === 0 ? v + ox : v)),
          ],
          0.025,
          6,
          '#a2aab2',
          8,
        );
      }
      // End tie bar connecting twin upper rib tips at apex
      const tip = archPtsUpper[segs];
      b.cylCenter(
        'metal',
        xGate,
        tip[1],
        tip[2],
        0.022,
        0.022,
        wHalf * 2.02,
        6,
        '#aeb6be',
        0,
        0,
        Math.PI * 0.5,
      );
      // Curved perforated-metal mesh canopy band segments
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
      return tip;
    };

    const tipN = buildWing(zNorth, 1, yN);
    const tipS = buildWing(zSouth, -1, yS);

    // Connected twin horizontal steel tension wires spanning EXACTLY between north/south wing tips!
    const wHalf = 0.36;
    const wireLen = Math.abs(tipS[2] - tipN[2]);
    const midZ = (tipN[2] + tipS[2]) * 0.5;
    for (const ox of [-wHalf, wHalf]) {
      b.cylCenter(
        'metal',
        xGate + ox,
        tipN[1],
        midZ,
        0.014,
        0.014,
        wireLen,
        6,
        '#d8dee4',
        Math.PI * 0.5,
        0,
        0,
      );
    }
  }

  // -------------------------------------------------------------------------
  // 4908: 魚菜（駅前一番街 北角, t05703.jpg, t05704.jpg）
  // -------------------------------------------------------------------------
  _buildGyosai(b) {
    const y0 = this._gy(-23.48, 76.19);
    // Warm ochre/mustard-tan 2F mortar walls
    b.box('matte', -23.48, y0 - SINK, 76.16, 6.2, 5.8 + SINK, 4.4, '#a88f64');
    // Dark charcoal 1F waist wall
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
    b.boxCenter('matte', -20.34, y0 + 4.42, 76.16, 0.06, 1.48, 2.6, '#2e3136');
    for (const ry of [3.74, 4.42, 5.1]) {
      b.boxCenter('matte', -20.28, y0 + ry, 76.16, 0.06, 0.055, 2.66, '#5c5b58');
    }
    for (let z = 74.92; z <= 77.42; z += 0.145) {
      b.boxCenter('matte', -20.26, y0 + 4.42, z, 0.055, 1.5, 0.042, '#787672');
    }
    b.boxCenter('matte', -20.29, y0 + 1.58, 76.16, 0.06, 1.52, 2.48, '#2b2e32');
    for (const ry of [0.88, 1.58, 2.28]) {
      b.boxCenter('matte', -20.23, y0 + ry, 76.16, 0.06, 0.055, 2.54, '#5a5956');
    }
    for (let z = 74.96; z <= 77.36; z += 0.145) {
      b.boxCenter('matte', -20.21, y0 + 1.58, z, 0.055, 1.54, 0.042, '#767470');
    }
    b.box('matte', -20.2, y0 + 5.12, 75.15, 0.24, 0.36, 0.36, '#e6e8ea');
    b.box('matte', -20.18, y0 + 2.34, 75.15, 0.22, 0.34, 0.34, '#e6e8ea');
    b.box('matte', -20.2, y0 + 1.72, 74.26, 0.18, 0.44, 0.26, '#dcdee0');

    const gs = makeTextSign('#f2f0ea', '#1e1c1a', '魚 菜', {
      serif: true,
      border: '#2a2826',
      w: 384,
      h: 128,
    });
    b.sign('emis', gs, '#f2f0ea', -20.22, y0 + 3.06, 76.16, 2.35, 0.72, Math.PI * 0.5);
    b.sign('emis', gs, '#f2f0ea', -22.2, y0 + 3.0, 78.46, 2.1, 0.72, 0);

    b.box('matte', -20.06, y0 + 0.06, 75.88, 0.36, 0.64, 0.88, '#e4e6e2');
    b.cylCenter('metal', -19.87, y0 + 0.38, 75.88, 0.23, 0.23, 0.04, 12, '#3a3e42', 0, 0, Math.PI * 0.5);
    for (const pz of [74.25, 75.95, 77.65]) {
      b.cyl('matte', -19.66, y0, pz, 0.042, 0.045, 1.06, 6, '#6a5236');
    }
    for (const hy of [0.22, 0.46, 0.7, 0.94]) {
      b.cylCenter('matte', -19.66, y0 + hy, 75.95, 0.022, 0.022, 3.5, 6, '#849042', Math.PI * 0.5, 0, 0);
    }
    for (let z = 74.45; z <= 77.45; z += 0.28) {
      b.cyl('matte', -19.66, y0, z, 0.02, 0.022, 1.04, 6, '#8b9748');
    }

    // Projecting alley shop signs anchored flush to exact building walls (loc_fix_03!)
    const addAlleyBlade = (canvas, bg, x, cy, z, wallZ, w, h) => {
      const armZ = (z + wallZ) * 0.5;
      b.boxCenter('metal', x, cy + h * 0.32, armZ, 0.06, 0.06, Math.abs(z - wallZ), '#44484e');
      b.boxCenter('metal', x, cy - h * 0.32, armZ, 0.06, 0.06, Math.abs(z - wallZ), '#44484e');
      b.boxCenter('metal', x, cy, z, 0.08, h + 0.06, w + 0.06, '#3c3e42');
      b.sign('emis', canvas, bg, x + 0.055, cy, z, w, h, Math.PI * 0.5);
      b.sign('emis', canvas, bg, x - 0.055, cy, z, w, h, -Math.PI * 0.5);
    };
    // Right (north) alley side: 酒の店 せつ子 (attached to 5029 south wall) & 若葉 (attached to 4389!)
    addAlleyBlade(
      makeVerticalSign('#f2eee8', '#221c18', ['酒', 'の', '店', 'せ', 'つ', '子'], {
        serif: true,
        border: '#b83228',
        w: 128,
        h: 512,
      }),
      '#f2eee8',
      -29.5,
      y0 + 3.65,
      78.48,
      77.82,
      0.56,
      2.55,
    );
    addAlleyBlade(
      makeVerticalSign('#dcd2b6', '#2c3d26', ['若', '葉'], {
        serif: true,
        border: '#4e643c',
        w: 112,
        h: 320,
      }),
      '#dcd2b6',
      -49.2,
      y0 + 3.25,
      78.2,
      77.54,
      0.48,
      1.85,
    );
    // Left (south) alley side: 肉, 居酒屋 一龍 (flush to 1420 north wall), and 鉄板屋 BAR stand sign
    addAlleyBlade(
      makeTextSign('#f4f2ee', '#b82420', '肉', { border: '#b82420', borderW: 10, w: 128, h: 128 }),
      '#f4f2ee',
      -27.4,
      y0 + 2.25,
      82.3,
      82.9,
      0.54,
      0.54,
    );
    addAlleyBlade(
      makeVerticalSign('#f2f0ea', '#222426', ['居', '酒', '屋', '一', '龍'], {
        serif: true,
        border: '#2e343a',
        w: 128,
        h: 480,
      }),
      '#f2f0ea',
      -39.6,
      y0 + 3.75,
      81.94,
      82.48,
      0.54,
      2.45,
    );
    b.box('metal', -26.0, y0, 82.35, 0.52, 0.98, 0.36, '#383a3e');
    b.doubleSign(
      'matte',
      makeTextSign('#f4f2ee', '#242220', '鉄板屋', { sub: 'BAR', border: '#242220', w: 256, h: 160 }),
      '#f4f2ee',
      -26.0,
      y0 + 0.58,
      82.35,
      0.48,
      0.78,
      Math.PI * 0.5,
    );
  }

  // -------------------------------------------------------------------------
  // 2696 (+4069 suppressed): ホルモン魂（駅前一番街 南角, t05703.jpg, t05704.jpg）
  // -------------------------------------------------------------------------
  _buildHorumonDamashii(b) {
    const y0 = this._gy(-26.05, 86.59);
    // Upper 2F-3F light beige/tan-grey stucco body + pitched gable
    b.box('matte', -26.05, y0 - SINK, 86.6, 11.4, 8.2 + SINK, 7.4, '#c4b6a4');
    b.gableRoof('matte', -26.05, y0 + 8.15, 86.6, 11.4, 7.4, 1.85, '#c4b6a4', 'x', 0.04);
    b.gableRoof('tile', -26.05, y0 + 8.25, 86.6, 11.7, 7.75, 1.95, '#585654', 'x', 0.25);

    // 4069 recessed beige 3F south wing (x=-31.83..-20.76, z=90.97..95.77, h=10.0m) clear of stair tower!
    b.box('matte', -26.85, y0 - SINK, 93.4, 10.0, 8.4 + SINK, 4.7, '#d2c6b4');
    b.gableRoof('matte', -26.85, y0 + 8.35, 93.4, 10.0, 4.7, 1.55, '#d2c6b4', 'x', 0.04);
    b.gableRoof('tile', -26.85, y0 + 8.45, 93.4, 10.3, 5.0, 1.65, '#585654', 'x', 0.22);
    b.windowPane(-21.84, y0 + 5.6, 93.5, 1.8, 1.3, 'e', '#3a3632', '#32404c');
    b.windowPane(-21.84, y0 + 7.6, 93.5, 1.8, 1.2, 'e', '#3a3632', '#32404c');

    // 1F rusted vertical corrugated metal cladding wrapped around N + E faces
    b.box('ribbed', -26.05, y0 - SINK, 86.6, 11.58, 4.95 + SINK, 7.58, '#6a4834');
    const hSign = makeHorumonWallSign();
    b.sign('matte', hSign, '#624230', -20.22, y0 + 3.88, 86.6, 7.2, 2.15, Math.PI * 0.5);
    b.sign('matte', hSign, '#624230', -23.4, y0 + 3.72, 82.78, 5.8, 1.9, Math.PI);

    // --- EAST (+X) 1F storefront ---
    b.boxCenter('ribbed', -19.82, y0 + 2.66, 86.2, 1.05, 0.14, 6.95, '#5e3d2b', 0, 0, -0.32);
    b.boxCenter('matte', -19.34, y0 + 2.48, 86.2, 0.08, 0.16, 6.98, '#3f281b');
    b.box('matte', -20.24, y0, 86.2, 0.1, 2.52, 6.65, '#4b3322');
    b.box('matte', -20.12, y0 + 2.34, 86.2, 0.18, 0.2, 6.65, '#6b482e');
    b.box('matte', -20.12, y0, 86.2, 0.18, 0.36, 6.65, '#5c3c26');
    for (const pz of [83.0, 84.3, 86.1, 87.9, 89.3]) {
      b.box('matte', -20.12, y0, pz, 0.18, 2.48, 0.18, '#6b482e');
    }
    b.boxCenter('glass', -20.16, y0 + 1.32, 86.1, 0.06, 1.92, 5.2, '#344048');
    b.sign(
      'matte',
      makeVerticalSign('#dfc9a2', '#9e1e18', ['佐', '野', 'ラ', 'ー', 'メ', 'ン'], {
        serif: true,
        w: 96,
        h: 320,
      }),
      '#dfc9a2',
      -20.122,
      y0 + 1.35,
      84.88,
      0.34,
      1.38,
      Math.PI * 0.5,
    );
    for (const ly of [0.85, 1.32, 1.8]) {
      b.boxCenter('matte', -20.1, y0 + ly, 86.1, 0.06, 0.055, 5.3, '#6e4c32');
    }
    for (let z = 83.65; z <= 88.65; z += 0.45) {
      b.boxCenter('matte', -20.1, y0 + 1.32, z, 0.06, 1.94, 0.05, '#6e4c32');
    }
    b.cyl('matte', -19.62, y0 + 2.34, 83.35, 0.014, 0.014, 0.24, 6, '#261e1a');
    b.cylCenter('matte', -19.62, y0 + 2.08, 83.35, 0.18, 0.18, 0.48, 12, '#b81e1a');
    b.cylCenter('matte', -19.62, y0 + 2.32, 83.35, 0.12, 0.16, 0.05, 12, '#241512');
    b.cylCenter('matte', -19.62, y0 + 1.84, 83.35, 0.16, 0.12, 0.05, 12, '#241512');

    for (const lz of [84.1, 86.2, 88.3]) {
      b.boxCenter('metal', -20.1, y0 + 5.18, lz, 0.46, 0.045, 0.045, '#b62c24', 0, 0, -0.35);
      b.cylCenter('metal', -19.88, y0 + 5.12, lz, 0.06, 0.12, 0.12, 8, '#c23228');
      b.sphere('lamp', -19.88, y0 + 5.05, lz, 0.045, '#fff4dc', 6);
    }

    b.box('ribbed', -23.4, y0 + 2.48, 82.32, 5.6, 0.16, 1.05, '#5c3c2a', 0, -0.32, 0);
    b.boxCenter('glass', -23.4, y0 + 1.2, 82.78, 3.6, 2.25, 0.12, '#3d3024');
    for (const lx of [-21.6, -23.4, -25.2]) {
      b.boxCenter('metal', lx, y0 + 4.78, 82.64, 0.04, 0.04, 0.36, '#b62c24', 0, 0.3, 0);
      b.cylCenter('metal', lx, y0 + 4.72, 82.46, 0.05, 0.1, 0.1, 8, '#c23228');
    }

    // Distinctive tall white vertical-ribbed cylindrical stair tower (r=1.55m, h=11.5m)
    b.cyl('ribbed', -21.6, y0 - SINK, 90.4, 1.55, 1.55, 11.5 + SINK, 18, '#e6e8ea');
    b.cyl('matte', -21.6, y0 + 11.5, 90.4, 1.62, 1.62, 0.28, 18, '#74787c');
    b.windowPane(-20.32, y0 + 6.25, 85.4, 2.2, 1.35, 'e', '#2a2826', '#2e3842');
    b.windowPane(-22.2, y0 + 6.25, 82.88, 2.2, 1.35, 'n', '#2a2826', '#2e3842');
  }

  // -------------------------------------------------------------------------
  // 1400: 旧さのまるの家 / 白サイディングL字2F商店 (t05703.jpg, t05709.jpg)
  // -------------------------------------------------------------------------
  _buildOldSanomaruShop(b) {
    const y0 = this._gy(-29.95, 113.15);
    // North wing projecting to sidewalk (x=-36.4..-21.15, z=108.6..113.0, h=7.4m)
    b.box('ribbed', -28.78, y0 - SINK, 110.8, 15.25, 7.0 + SINK, 4.4, '#e4e7ea');
    b.gableRoof('ribbed', -28.78, y0 + 6.95, 110.8, 15.25, 4.4, 0.55, '#e4e7ea', 'x', 0.04);
    b.gableRoof('matte', -28.78, y0 + 7.05, 110.8, 15.5, 4.65, 0.6, '#64686c', 'x', 0.2);
    // South wing recessed 4.6m west (x=-36.5..-25.81, z=112.9..118.4, h=6.4m)
    b.box('ribbed', -31.16, y0 - SINK, 115.65, 10.69, 6.4 + SINK, 5.5, '#dfe3e6');
    b.box('matte', -31.16, y0 + 6.4, 115.65, 10.9, 0.22, 5.7, '#606468');
    // 2 small square 2F windows + recessed glass storefront on south wing east face
    b.windowPane(-25.8, y0 + 4.85, 114.4, 0.95, 0.95, 'e', '#585c60', '#384654');
    b.windowPane(-25.8, y0 + 4.85, 116.9, 0.95, 0.95, 'e', '#585c60', '#384654');
    b.boxCenter('glass', -25.82, y0 + 1.45, 115.65, 0.1, 2.5, 4.4, '#3a444e');
    // Yellow banner 'さのまるの家' across recessed east face (x=-25.75)
    b.sign(
      'emis',
      makeTextSign('#f0d43c', '#26201a', 'さのまるの家', { sub: '旧跡地・駅前商店', w: 384, h: 112 }),
      '#f0d43c',
      -25.75,
      y0 + 3.05,
      115.65,
      4.4,
      0.88,
      Math.PI * 0.5,
    );
    // Orange vending machine tucked back against recessed door wall
    b.vendingMachine(-25.35, y0, 116.85, 'e', '#f0f2f4', '#e07a24');
  }

  // -------------------------------------------------------------------------
  // 1314: TOKYODO（東京堂 宝石・メガネ・時計, t05707.jpg, t05709.jpg）
  // -------------------------------------------------------------------------
  _buildTokyodo(b) {
    const y0 = this._gy(-31.25, 123.77);
    // Grand symmetric 3F small-white-tile main body
    b.box('tile', -31.25, y0 - SINK, 123.77, 13.2, 8.6 + SINK, 9.4, '#eceae6');
    b.gableRoof('tile', -31.25, y0 + 8.55, 123.77, 13.2, 9.4, 4.05, '#eceae6', 'x', 0.05);
    b.gableRoof('matte', -31.25, y0 + 8.65, 123.77, 13.6, 9.9, 4.2, '#6a6e72', 'x', 0.3);

    const buildArchedBay = (cz, topH, winW, mullions = 0) => {
      b.box('matte', -24.55, y0 + 3.4, cz - winW * 0.58, 0.38, topH - 3.4, 0.32, '#d8c8bc');
      b.box('matte', -24.55, y0 + 3.4, cz + winW * 0.58, 0.38, topH - 3.4, 0.32, '#d8c8bc');
      b.cylCenter(
        'matte',
        -24.55,
        y0 + topH,
        cz,
        winW * 0.68,
        winW * 0.68,
        0.38,
        14,
        '#d8c8bc',
        0,
        0,
        Math.PI * 0.5,
      );
      b.boxCenter('glass', -24.62, y0 + 3.4 + (topH - 3.4) * 0.5, cz, 0.14, topH - 3.4, winW, '#4a7294');
      b.cylCenter(
        'glass',
        -24.6,
        y0 + topH,
        cz,
        winW * 0.5,
        winW * 0.5,
        0.14,
        14,
        '#4a7294',
        0,
        0,
        Math.PI * 0.5,
      );
      if (mullions > 0) {
        const seg = (topH - 3.4) / (mullions + 1);
        for (let m = 1; m <= mullions; m++) {
          b.boxCenter('metal', -24.52, y0 + 3.4 + m * seg, cz, 0.06, 0.08, winW + 0.06, '#e6e4e0');
        }
      }
    };
    buildArchedBay(123.77, 10.65, 1.55, 2); // Center tall bay split into 3 stacked panes + arch head!
    buildArchedBay(120.75, 8.2, 0.92);
    buildArchedBay(126.79, 8.2, 0.92);

    // Convex curved blush-beige arch pediment across 1F reading 'TOKYODO OO 宝石 メガネ 時計'
    const pedShape = new THREE.Shape();
    pedShape.moveTo(-4.75, 0);
    pedShape.quadraticCurveTo(0, 1.45, 4.75, 0);
    pedShape.lineTo(4.75, -0.55);
    pedShape.lineTo(-4.75, -0.55);
    pedShape.closePath();
    b.extrude('matte', pedShape, 1.25, -24.65, y0 + 3.4, 123.77, '#d8c4b6', 0, Math.PI * 0.5, 0, 0.25);
    b.sign('emis', makeTokyodoSign(), '#d8c4b6', -23.36, y0 + 3.42, 123.77, 8.8, 1.05, Math.PI * 0.5);
    b.boxCenter('glass', -24.6, y0 + 1.45, 123.77, 0.12, 2.7, 7.6, '#344c62');
    // Vertical blue 'SEIKO' blade sign north of 1314
    b.boxCenter('metal', -24.6, y0 + 3.4, 118.65, 0.22, 1.9, 0.58, '#1b4a9c');
    const seiko = makeVerticalSign('#1b4a9c', '#ffffff', ['S', 'E', 'I', 'K', 'O'], { w: 112, h: 384 });
    b.sign('emis', seiko, '#1b4a9c', -24.48, y0 + 3.4, 118.65, 0.54, 1.82, Math.PI * 0.5);
    b.sign('emis', seiko, '#1b4a9c', -24.72, y0 + 3.4, 118.65, 0.54, 1.82, -Math.PI * 0.5);
    // Green utility transformer box near curb (-19.2, y0, 118.5)
    b.box('metal', -19.2, y0, 118.5, 0.72, 1.05, 0.92, '#3d5e48');
  }

  // -------------------------------------------------------------------------
  // 356: AIセミナー (NW corner Ekimae x Gion-dori, t05711.jpg, t05712.jpg, t05719.jpg)
  // Removed fake east banner; south facade tilted along true edge [-43.38,157.16]->[-28.94,157.64]!
  // -------------------------------------------------------------------------
  _buildAiSeminar(b) {
    const y0 = this._gy(-34.57, 152.06);
    const pts = [
      [-43.14, 147.09],
      [-21.84, 147.81],
      [-21.96, 151.65],
      [-28.94, 157.64],
      [-43.38, 157.16],
      [-44.82, 156.56],
      [-45.9, 147.57],
    ];
    // Smooth light-grey precast concrete 3F facade preserving SE 45° chamfered corner
    b.polyPrism('matte', pts, y0 - SINK, y0 + 11.4, '#d4d6d9');
    b.polyPrism('matte', pts, y0 + 11.4, y0 + 11.75, '#767b80');
    // Lowered shallow barrel-vault skylight monitor (r=1.8, apex ~12.8m) shifted west (-37.0)
    b.cylCenter('glass', -37.0, y0 + 11.0, 152.4, 1.8, 1.8, 9.2, 14, '#7a98ae', 0, 0, Math.PI * 0.5);

    // True tilted south edge: [-43.38, 157.16] -> [-28.94, 157.64]
    const sRot = Math.atan2(-0.48, 14.44); // ≈ -0.0332 rad (outward south normal)
    const sNx = Math.sin(sRot);
    const sNz = Math.cos(sRot);
    const edgePt = (t, out = 0) => [-43.38 + t * 14.44 + sNx * out, 157.16 + t * 0.48 + sNz * out];
    for (const t of [0.3, 0.7]) {
      const [wx, wz] = edgePt(t, 0.04);
      const [gx, gz] = edgePt(t, 0.08);
      b.orientedWindowPane(wx, y0 + 5.65, wz, 4.4, 1.85, sRot, '#f2f4f5', '#3c4e60');
      b.boxCenter('gblock', gx, y0 + 4.25, gz, 4.6, 1.02, 0.14, null, sRot);
      // 3F curved arched balcony opening
      b.boxCenter('matte', wx, y0 + 9.2, wz - 0.18, 4.4, 2.2, 0.4, '#3a4046', sRot);
      b.boxCenter('gblock', gx, y0 + 7.75, gz, 4.6, 1.02, 0.14, null, sRot);
      b.cylCenter('matte', wx, y0 + 9.75, wz, 2.2, 2.2, 0.25, 12, '#d4d6d9', Math.PI * 0.5, sRot, 0);
    }
    // Bright green/yellow 'AIセミナー' banner along tilted south face ONLY (NO fake east banner!)
    const [bx, bz] = edgePt(0.52, 0.22);
    b.sign('emis', makeAiSeminarBanner(), '#f5f6f4', bx, y0 + 7.25, bz, 11.2, 2.65, sRot);
    // 1F streetfronts: 'エイジェックグループ' & 'Total Treat Realize'
    const [sx1, sz1] = edgePt(0.28, 0.06);
    b.boxCenter('glass', sx1, y0 + 1.5, sz1, 4.6, 2.75, 0.14, '#242e38', sRot);
    b.sign(
      'matte',
      makeTextSign('#222830', '#dce4ec', 'エイジェックグループ', { w: 384, h: 96 }),
      '#222830',
      sx1 + sNx * 0.09,
      y0 + 3.05,
      sz1 + sNz * 0.09,
      4.8,
      0.62,
      sRot,
    );
    const [sx2, sz2] = edgePt(0.72, 0.06);
    b.boxCenter('glass', sx2, y0 + 1.5, sz2, 4.6, 2.75, 0.14, '#242e38', sRot);
    b.sign(
      'matte',
      makeTextSign('#e8eaec', '#22262a', 'Total Treat Realize', { serif: true, w: 384, h: 96 }),
      '#e8eaec',
      sx2 + sNx * 0.09,
      y0 + 3.05,
      sz2 + sNz * 0.09,
      4.8,
      0.62,
      sRot,
    );
    // Dark triangular corner window high on SE chamfered wall (t05712.jpg)
    const chDx = -28.94 - -21.96;
    const chDz = 157.64 - 151.65;
    const chLen = Math.hypot(chDx, chDz);
    const chRot = Math.atan2(chDz / chLen, -chDx / chLen);
    b.orientedWindowPane(-25.45, y0 + 9.2, 154.65, 2.4, 1.85, chRot, '#2c3034', '#263440');
  }

  // -------------------------------------------------------------------------
  // 1492: 佐野警察署 佐野駅前交番 (t05601.jpg, facing NORTH onto Taisho-dori)
  // Full windows/doors/frames, unframed dual fascia, west lattice fence, scooter & beacon!
  // -------------------------------------------------------------------------
  _buildEkimaeKoban(b) {
    const y0 = this._gy(65.91, 39.53);
    // Pale warm-cream RC 2F body (recessed slightly at north front for 2F open covered loggia)
    b.box('matte', 65.91, y0 - SINK, 40.9, 8.8, 6.2 + SINK, 10.2, '#dad0c2');
    // Ground floor front volume extending north under the 2F open loggia
    b.box('matte', 65.91, y0 - SINK, 34.4, 8.8, 3.25 + SINK, 3.0, '#dad0c2');
    // Pitched GABLE roof facing North (-Z) onto Taisho-dori
    b.gableRoof('matte', 65.91, y0 + 6.18, 39.5, 8.8, 13.0, 1.45, '#dad0c2', 'z', 0.05);
    b.gableRoof('matte', 65.91, y0 + 6.28, 39.5, 9.2, 13.4, 1.55, '#5f6266', 'z', 0.28);
    // Open 2F covered front loggia supported by 3 square concrete columns & slightly recessed rail
    for (const x of [61.75, 65.91, 70.07]) {
      b.box('matte', x, y0 + 3.2, 33.15, 0.42, 3.05, 0.42, '#dad0c2');
    }
    b.box('matte', 65.91, y0 + 3.25, 33.26, 8.3, 1.02, 0.2, '#e2ddd4');
    // 2F recessed wall windows inside loggia + flank windows (no blank white box!)
    b.windowPane(63.9, y0 + 4.75, 35.78, 2.2, 1.55, 'n', '#484c50', '#324250');
    b.windowPane(67.9, y0 + 4.75, 35.78, 2.2, 1.55, 'n', '#484c50', '#324250');
    for (const z of [37.5, 41.5, 44.5]) {
      b.windowPane(61.5, y0 + 4.85, z, 1.45, 1.25, 'w', '#54585c', '#324250');
      b.windowPane(70.32, y0 + 4.85, z, 1.45, 1.25, 'e', '#54585c', '#324250');
      b.windowPane(61.5, y0 + 1.65, z, 1.45, 1.25, 'w', '#54585c', '#324250');
      b.windowPane(70.32, y0 + 1.65, z, 1.45, 1.25, 'e', '#54585c', '#324250');
    }
    // 1F wide white-framed sliding glass doors + mullions + concrete step
    b.box('matte', 65.91, y0, 32.72, 5.2, 0.14, 0.52, '#b4b2ac');
    b.boxCenter('metal', 65.91, y0 + 1.38, 32.89, 4.9, 2.52, 0.12, '#e8e6e2');
    b.boxCenter('glass', 65.91, y0 + 1.35, 32.86, 4.6, 2.35, 0.08, '#3a4854');
    b.boxCenter('metal', 64.75, y0 + 1.35, 32.82, 0.07, 2.35, 0.08, '#e8e6e2');
    b.boxCenter('metal', 65.91, y0 + 1.35, 32.82, 0.09, 2.35, 0.08, '#e8e6e2');
    b.boxCenter('metal', 67.07, y0 + 1.35, 32.82, 0.07, 2.35, 0.08, '#e8e6e2');
    // Unframed fascia lettering on cream spandrel band ('佐野駅前交番' east/left + '佐野警察署' west/right)
    b.sign('emis', makeKobanFascia(), '#e2ddd4', 65.91, y0 + 2.95, 32.84, 7.6, 0.62, Math.PI);
    // Red koban globe light above door + roadside red beacon pole
    b.sphere('lamp', 65.91, y0 + 3.12, 32.55, 0.18, '#d93224', 10);
    b.cyl('metal', 69.5, y0 - SINK, 32.25, 0.055, 0.065, 2.55 + SINK, 8, '#dce0e4');
    b.sphere('lamp', 69.5, y0 + 2.65, 32.25, 0.16, '#d93224', 10);
    // West-corner white metal lattice fence (t05601.jpg)
    b.railing(61.35, 32.75, 61.35, 36.2, y0, 1.05, '#eaeced', 0.24);
    b.railing(61.35, 32.75, 63.2, 32.75, y0, 1.05, '#eaeced', 0.24);
    // Parked white police scooter in front of entrance
    b.cylCenter('metal', 64.1, y0 + 0.24, 31.95, 0.22, 0.22, 0.09, 10, '#242628', Math.PI * 0.5, 0.4, 0);
    b.cylCenter('metal', 64.85, y0 + 0.24, 32.28, 0.22, 0.22, 0.09, 10, '#242628', Math.PI * 0.5, 0.4, 0);
    b.boxCenter('matte', 64.48, y0 + 0.62, 32.12, 0.92, 0.46, 0.36, '#f2f4f6', 0.4);
    b.boxCenter('matte', 64.22, y0 + 0.96, 32.02, 0.24, 0.42, 0.42, '#f2f4f6', 0.4);
    b.boxCenter('matte', 64.72, y0 + 0.86, 32.22, 0.34, 0.28, 0.32, '#d8dde2', 0.4);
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
  // Raised 12.2m -> 14.8m (4F) + 4th floor window row + dark-brown vertical sign!
  // -------------------------------------------------------------------------
  _buildSanoMiraikan(b) {
    const y0 = this._gy(-29.01, 335.25);
    const pts = [
      [-28.58, 321.8],
      [-21.96, 322.16],
      [-23.17, 347.1],
      [-36.52, 347.1],
      [-35.68, 328.28],
    ];
    // 4F warm beige/sandstone facade (h=14.8m matching t05801 & t05803!)
    b.polyPrism('matte', pts, y0 - SINK, y0 + 14.8, '#d7c8b6');
    b.polyPrism('matte', pts, y0 + 14.8, y0 + 15.18, '#8c8b88');
    // Dark slate-grey horizontal spandrel band above 1F wrapping corner
    b.box('matte', -25.4, y0 + 3.45, 321.92, 6.8, 0.9, 0.3, '#4a4e4e');
    b.box('matte', -32.2, y0 + 3.45, 325.0, 9.6, 0.9, 0.3, '#4a4e4e', 0.72);
    // Crisp white fascia sign 'まちなか活性化ビル 佐野未来館'
    b.sign(
      'emis',
      makeTextSign('#f4f2ec', '#282c30', '佐野未来館', {
        sub: 'まちなか活性化ビル / 田村耕一陶芸館',
        border: '#4a4e4e',
        w: 512,
        h: 128,
      }),
      '#f4f2ec',
      -25.4,
      y0 + 3.9,
      321.74,
      5.8,
      1.05,
      Math.PI,
    );
    // 1F full-height white-framed glass lobby + 2F continuous dark ribbon window
    b.boxCenter('glass', -25.4, y0 + 1.65, 321.86, 5.8, 3.0, 0.12, '#3a4a54');
    b.boxCenter('glass', -25.4, y0 + 5.75, 321.84, 5.8, 1.9, 0.12, '#2e3e4c');
    // 2F, 3F, AND 4F discrete square dark-framed windows on E, N, and NW faces
    for (const z of [327.0, 333.5, 340.0]) {
      b.windowPane(-22.45, y0 + 5.8, z, 2.2, 1.75, 'e', '#323438', '#2f3d4b');
      b.windowPane(-22.45, y0 + 9.1, z, 1.85, 1.75, 'e', '#323438', '#2f3d4b');
      b.windowPane(-22.45, y0 + 12.35, z, 1.85, 1.75, 'e', '#323438', '#2f3d4b');
    }
    for (const fy of [9.1, 12.35]) {
      b.windowPane(-26.5, y0 + fy, 321.88, 1.85, 1.75, 'n', '#323438', '#2f3d4b');
      b.windowPane(-31.8, y0 + fy, 324.6, 1.85, 1.75, 'n', '#323438', '#2f3d4b');
    }
    // Dark-brown vertical red-lettered wall sign on upper north/west facade (t05801 / t05811)
    const mrSign = makeVerticalSign('#443026', '#d83a2c', ['佐', '野', '未', '来', '館'], {
      serif: true,
      border: '#8a6c58',
      w: 128,
      h: 480,
    });
    b.boxCenter('matte', -23.15, y0 + 10.6, 321.68, 0.92, 4.9, 0.16, '#38261e');
    b.sign('emis', mrSign, '#443026', -23.15, y0 + 10.6, 321.58, 0.86, 4.7, Math.PI);
  }

  // -------------------------------------------------------------------------
  // 336: 鈴木〇〇店 (white 2F kanban-kenchiku, immediately east of 166, t05801/t05811)
  // Per loc_fix_04 photo proof: chunks_core swapped 336 & 1605!
  // -------------------------------------------------------------------------
  _buildSuzukiShop(b) {
    const y0 = this._gy(-17.52, 333.19);
    const pts = [
      [-20.64, 318.08],
      [-12.46, 318.56],
      [-12.94, 328.4],
      [-13.66, 328.28],
      [-14.39, 334.27],
      [-12.82, 334.39],
      [-13.18, 340.39],
      [-16.31, 340.15],
      [-16.19, 337.27],
      [-17.03, 337.27],
      [-17.63, 348.3],
      [-22.57, 348.06],
      [-21.0, 319.4],
      [-20.76, 319.52],
    ];
    b.polyPrism('matte', pts, y0 - SINK, y0 + 7.4, '#ecebe7', 0.25);
    // Flat white kanban parapet facing North (-Z) + tiled gabled roof behind
    b.box('matte', -16.55, y0 + 7.4, 318.4, 8.2, 0.55, 0.45, '#e8e6e2');
    b.gableRoof('tile', -16.8, y0 + 7.35, 325.0, 7.6, 12.2, 1.55, '#525458', 'z', 0.22);
    // Dark rectangular 2F signboard/shutter panel + white fascia with dark brown kanji
    b.boxCenter('matte', -16.55, y0 + 5.55, 318.24, 5.4, 1.85, 0.14, '#3e3832');
    b.sign('emis', makeSuzukiSign(), '#f0eee8', -16.55, y0 + 3.45, 318.18, 6.8, 1.05, Math.PI);
    // Grey 1F rolled shutters
    b.boxCenter('ribbed', -16.55, y0 + 1.45, 318.26, 6.2, 2.55, 0.14, '#92969a');
  }

  // -------------------------------------------------------------------------
  // 1605: くすり 小菅薬局 (directly facing 岬広場 north -Z, t05801/t05811)
  // Per loc_fix_04 photo proof: exact south sightline landmark opposite obelisk!
  // -------------------------------------------------------------------------
  _buildKosugeYakkyoku(b) {
    const y0 = this._gy(-8.31, 328.46);
    const pts = [
      [-11.86, 318.68],
      [-3.92, 319.16],
      [-5.0, 338.23],
      [-8.01, 338.11],
      [-7.41, 328.99],
      [-10.42, 328.75],
      [-10.54, 331.51],
      [-12.7, 331.39],
    ];
    b.polyPrism('matte', pts, y0 - SINK, y0 + 7.2, '#d8cfbe', 0.25);
    b.gableRoof('tile', -8.0, y0 + 7.15, 324.2, 8.2, 10.6, 1.75, '#4c4640', 'z', 0.25);
    // Bold full-width white signboard 'くすり / 小菅薬局' across 2F north lintel
    b.sign('emis', makeKosugeSign(), '#f4f2ec', -7.89, y0 + 4.35, 318.78, 7.6, 1.95, Math.PI);
    // Dark brown lower eave + shaded dark wood 1F shopfront
    b.boxCenter('tile', -7.89, y0 + 2.88, 318.35, 8.0, 0.22, 1.05, '#4a3d34', 0, -0.25, 0);
    b.box('matte', -7.89, y0 - 0.1, 318.88, 7.2, 2.8, 0.24, '#3a2c22');
    b.boxCenter('glass', -7.89, y0 + 1.35, 318.74, 5.2, 2.25, 0.1, '#2e3438');
  }

  // -------------------------------------------------------------------------
  // 4: ライフケアマンション / サン・クリニック (Sun Clinic, t05811, t05812, t05813)
  // -------------------------------------------------------------------------
  _buildLifecareSunClinic(b) {
    const y0 = this._gy(36.74, 351.9);
    const pts = [
      [17.73, 324.68],
      [52.02, 326.6],
      [49.97, 362.33],
      [58.63, 362.81],
      [58.39, 368.21],
      [52.38, 367.85],
      [52.14, 372.76],
      [49.85, 372.64],
      [49.49, 379.12],
      [39.75, 378.52],
      [39.87, 377.2],
      [32.29, 376.72],
      [32.17, 379],
      [23.15, 378.52],
      [23.27, 376.48],
      [14.85, 376],
    ];
    // 5F grey ribbed-metal / concrete main volume (h=20.5m)
    b.polyPrism('ribbed', pts, y0 - SINK, y0 + 20.5, '#b6bbc0', 0.28);
    b.polyPrism('matte', pts, y0 + 20.5, y0 + 20.9, '#6e7276', 0.25);

    // West/NW face: coral/salmon vertical corner columns + open recessed 2F-4F balconies + 5F blue ribbon window
    b.box('matte', 17.55, y0 - SINK, 325.1, 1.35, 20.6 + SINK, 1.35, '#d68276');
    b.box('matte', 14.95, y0 - SINK, 375.5, 1.35, 20.6 + SINK, 1.35, '#d68276');
    for (const fy of [4.2, 8.2, 12.2]) {
      b.boxCenter('matte', 16.2, y0 + fy + 1.15, 350.0, 0.45, 2.2, 42.0, '#5a6066', 0.056);
      b.boxCenter('matte', 16.05, y0 + fy + 0.45, 350.0, 0.35, 1.05, 42.4, '#d0d2d0', 0.056);
    }
    b.boxCenter('glass', 16.1, y0 + 17.4, 350.0, 0.22, 2.2, 42.0, '#446888', 0.056);

    // North face (高砂町中央通り): stone 1F arcade + 'Sun Clinic' script sign + dark-green carport
    const nRot = Math.atan2(-1.92, 34.29); // slight outward north tilt
    b.boxCenter('tile', 34.88, y0 + 1.9, 325.64, 33.8, 3.8, 0.55, '#a89f92', nRot);
    b.boxCenter('matte', 29.0, y0 + 3.25, 323.5, 11.5, 0.24, 3.6, '#264c3a', nRot);
    b.sign(
      'emis',
      makeTextSign('#f4f2ee', '#265c44', 'Sun Clinic', {
        sub: 'サン・クリニック / ライフケアマンション',
        serif: true,
        border: '#265c44',
        w: 512,
        h: 128,
      }),
      '#f4f2ee',
      34.88,
      y0 + 3.9,
      325.25,
      9.6,
      1.25,
      Math.PI + nRot,
    );
    // Green- & pink-framed recessed windows on 2F-5F north facade
    for (let fl = 0; fl < 4; fl++) {
      const fy = y0 + 6.2 + fl * 3.8;
      for (const t of [0.22, 0.42, 0.62, 0.8]) {
        const wx = 17.73 + t * 34.29;
        const wz = 324.68 + t * 1.92 - 0.14;
        const fCol = (fl + Math.round(t * 10)) % 2 === 0 ? '#3d8a64' : '#c97888';
        b.orientedWindowPane(wx, fy, wz, 2.6, 1.85, Math.PI + nRot, fCol, '#364a5c');
      }
    }
    // NE roadside pole sign 'ライフケアマンション / ゆうゆう' (t05813.jpg)
    b.cyl('metal', 53.2, y0 - SINK, 326.0, 0.16, 0.18, 6.2 + SINK, 10, '#e2e6ea');
    b.boxCenter('metal', 53.2, y0 + 5.1, 326.0, 1.55, 2.8, 0.26, '#e8ecea');
    const yuyu = makeVerticalSign('#f2f6f2', '#205c40', ['ラ', 'イ', 'フ', 'ケ', 'ア', 'ゆ', 'う'], {
      border: '#d68276',
      w: 128,
      h: 384,
    });
    b.sign('emis', yuyu, '#f2f6f2', 53.2, y0 + 5.1, 325.85, 1.48, 2.65, Math.PI);
    b.sign('emis', yuyu, '#f2f6f2', 53.2, y0 + 5.1, 326.15, 1.48, 2.65, 0);
  }

  // -------------------------------------------------------------------------
  // 69: 栃木銀行 佐野支店 (preserving sweeping curved SE corner!)
  // -------------------------------------------------------------------------
  _buildTochigiBank(b) {
    const y0 = this._gy(-72.25, 385.46);
    const pts = [
      [-84.04, 373.72],
      [-60.34, 374.92],
      [-61.66, 399.74],
      [-69.6, 397.94],
      [-71.4, 397.11],
      [-74.41, 394.83],
      [-81.51, 394.47],
      [-84.4, 394.35],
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
    b.sign(
      'matte',
      makeTextSign('#c82824', '#ffffff', 'たばこ', { w: 192, h: 96 }),
      '#c82824',
      -49.26,
      y0 + 1.65,
      319.8,
      0.9,
      0.45,
      Math.PI * 0.5,
    );
    b.vendingMachine(-48.75, y0, 328.2, 'e', '#f2f2f0', '#1d4ea6');
  }

  // -------------------------------------------------------------------------
  // 174: MARUMIYA Build（能開の個別指導 Axis, t05806.jpg, t05805.jpg）
  // Rectangular 14.2x21.8m mansard crown & SW corner porthole/plaque/Axis at z=296.8!
  // -------------------------------------------------------------------------
  _buildMarumiyaAxis(b) {
    const y0 = this._gy(16.56, 290.17);
    // 3F warm grey commercial body (14.2 x 21.8m, 10.2m + 3.2m mansard -> 13.4m)
    b.box('matte', 16.5, y0 - SINK, 290.3, 14.2, 10.2 + SINK, 21.8, '#c0b8ad');
    // Exact rectangular standing-seam mansard crown (base 14.2x21.8 -> top 10.6x17.8, h=3.2m)
    b.mansardFrustum('ribbed', 16.5, y0 + 10.2, 290.3, 14.2, 21.8, 10.6, 17.8, 3.2, '#8c8983', 0.35);
    // Circular porthole window on WEST SW corner bay (z=296.8) facing 岬広場 obelisk!
    b.cylCenter('metal', 9.35, y0 + 8.15, 296.8, 1.15, 1.15, 0.22, 18, '#6e6a64', 0, 0, Math.PI * 0.5);
    b.cylCenter('glass', 9.32, y0 + 8.15, 296.8, 0.92, 0.92, 0.16, 18, '#364a5c', 0, 0, Math.PI * 0.5);
    // Square tan plaque 'MARUMIYA Build' on west SW corner bay (z=296.8)
    b.sign(
      'matte',
      makeTextSign('#d8cab6', '#3c342e', 'MARUMIYA', {
        sub: 'Build',
        serif: true,
        border: '#7a7064',
        w: 256,
        h: 192,
      }),
      '#d8cab6',
      9.34,
      y0 + 5.15,
      296.8,
      1.85,
      1.45,
      -Math.PI * 0.5,
    );
    // 4×2 grid of blue-trimmed square windows on SOUTH facade
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 2; r++) {
        b.windowPane(11.6 + c * 3.1, y0 + 5.2 + r * 3.1, 301.24, 1.45, 1.45, 's', '#2e5888', '#344c62');
      }
    }
    // Blue-and-white 1F fascia sign '能開の個別指導 Axis' (south + SW west corner z=296.8)
    const ax = makeAxisSign();
    b.sign('emis', ax, '#eef2f6', 16.5, y0 + 3.15, 301.28, 7.6, 1.65, 0);
    b.sign('emis', ax, '#eef2f6', 9.32, y0 + 3.35, 296.8, 2.25, 0.85, -Math.PI * 0.5);
  }

  // -------------------------------------------------------------------------
  // 岬広場（Pocket Park & Obelisk Monument + ghost 3305 replacement, t05801/t05805/t05806）
  // -------------------------------------------------------------------------
  _buildMisakiHiroba(b) {
    const y0 = this._gy(-14.5, 286.0);
    // Light grey concrete plaza deck + dark slate crazy-paving diamond pad under obelisk
    const parkPts = [
      [-22.5, 297.0],
      [-2.5, 298.0],
      [-2.5, 254.0],
      [-13.5, 260.0],
      [-19.5, 276.0],
    ];
    b.polyPrism('matte', parkPts, y0 - 0.15, y0 + 0.06, '#c6c6c2', 0.25);
    b.box('matte', -14.5, y0 + 0.04, 286.0, 5.2, 0.05, 5.2, '#42464a', Math.PI * 0.25);

    // Signature 6.8m Obelisk Monument at (-14.5, 286.0)
    b.cyl('matte', -14.5, y0, 286.0, 0.62, 0.84, 2.05, 4, '#44464a', 0, Math.PI * 0.25, 0);
    b.cyl('metal', -14.5, y0 + 1.95, 286.0, 0.56, 0.64, 1.35, 4, '#4c7a6e', 0, Math.PI * 0.25, 0);
    b.cyl('obelisk', -14.5, y0 + 2.05, 286.0, 0.18, 0.55, 4.35, 4, '#467486', 0, Math.PI * 0.25, 0);
    b.cyl('obelisk', -14.5, y0 + 6.4, 286.0, 0.02, 0.18, 0.45, 4, '#5e8fa2', 0, Math.PI * 0.25, 0);

    // Low curved architectural concrete bench walls + black square-grid illuminated corner bollards
    const wallPts = [
      [-22.2, 293.0],
      [-18.2, 284.0],
      [-14.0, 274.0],
      [-8.8, 263.5],
    ];
    for (let i = 0; i < wallPts.length - 1; i++) {
      const [x1, z1] = wallPts[i];
      const [x2, z2] = wallPts[i + 1];
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const len = Math.hypot(x2 - x1, z2 - z1);
      const yaw = Math.atan2(x2 - x1, z2 - z1);
      const wy = this._gy(mx, mz);
      b.box('matte', mx, wy, mz, 0.52, 0.66, len * 0.72, '#b5b4ae', yaw);
      b.box('matte', mx - 0.75, wy, mz, 0.78, 0.62, len * 0.68, '#4f6132', yaw);
      b.box('metal', x1, wy, z1, 0.48, 0.72, 0.48, '#25272a');
      b.boxCenter('lamp', x1, wy + 0.52, z1, 0.36, 0.24, 0.5, '#fff3d4');
    }
    // Rough-hewn dark granite cube stools (~0.48m³)
    for (const [sx, sz] of [
      [-11.2, 289.2],
      [-9.4, 284.0],
      [-16.6, 291.5],
      [-10.0, 279.0],
      [-6.8, 283.5],
    ]) {
      b.box('matte', sx, this._gy(sx, sz), sz, 0.48, 0.48, 0.48, '#58595b', 0.2);
    }

    // Ghost 3305 replacement (t05805.jpg right edge): low ~1.35m curved white/grey stone fin-screen
    // & 4 dark granite bollards on east apron of 岬広場 — keeps MARUMIYA Build (174) unobstructed!
    const fy = this._gy(2.6, 297.8);
    const finPts = [
      [0.2, 295.4],
      [1.6, 297.2],
      [3.4, 298.8],
      [5.4, 299.6],
    ];
    for (let i = 0; i < finPts.length - 1; i++) {
      const [x1, z1] = finPts[i];
      const [x2, z2] = finPts[i + 1];
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const len = Math.hypot(x2 - x1, z2 - z1);
      const yaw = Math.atan2(x2 - x1, z2 - z1);
      b.box('matte', mx, fy - 0.1, mz, 0.34, 1.35 + 0.1, len + 0.08, '#e2e2de', yaw);
      b.box('matte', mx, fy + 1.35, mz, 0.42, 0.1, len + 0.12, '#a8aaa6', yaw);
    }
    for (const [bx, bz] of [
      [-0.6, 294.6],
      [1.4, 298.4],
      [3.6, 300.0],
      [5.9, 300.6],
    ]) {
      b.cyl('matte', bx, fy - 0.08, bz, 0.14, 0.16, 0.88, 10, '#3e4246');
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
