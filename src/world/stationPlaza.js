import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const STATION_PLAZA_HERO_IDS = [6, 135, 4432, 5246, 6183, 6381, 6427, 6460];

/**
 * Packs multiple non-repeating CanvasTextures into a single power-of-two GPU atlas
 * with extruded padding gutters to prevent bilinear/mipmap bleeding.
 */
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

// =========================================================================
// Procedural Canvas Texture Factories (1:1 with Townphoto & Wikimedia refs)
// =========================================================================

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

/** Diagonal-striped white signboard used identically at South Exit & North Exit */
function makeFreedomPassageSignCanvas(exitLabel, w = 768, h = 112) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f2f4f5';
  ctx.fillRect(0, 0, w, h);

  // Diagonal green stripes on far left (#2f7a53)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 62, h);
  ctx.clip();
  ctx.strokeStyle = '#247f56';
  ctx.lineWidth = 6;
  for (let i = -h; i < 120; i += 13) {
    ctx.beginPath();
    ctx.moveTo(i, h);
    ctx.lineTo(i + h * 0.72, 0);
    ctx.stroke();
  }
  ctx.restore();

  // Diagonal crimson-rose stripes dividing main text and exit name (#b84552)
  ctx.save();
  ctx.beginPath();
  ctx.rect(w * 0.64, 0, 74, h);
  ctx.clip();
  ctx.strokeStyle = '#bd3b4d';
  ctx.lineWidth = 6;
  for (let i = -h; i < 160; i += 13) {
    ctx.beginPath();
    ctx.moveTo(w * 0.64 + i, h);
    ctx.lineTo(w * 0.64 + i + h * 0.72, 0);
    ctx.stroke();
  }
  ctx.restore();

  // Main title
  ctx.fillStyle = '#1f252b';
  ctx.font = `900 ${Math.round(h * 0.49)}px "Noto Sans JP", "Hiragino Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('佐野駅自由通路', w * 0.365, h * 0.53);

  // Exit label + sub-label
  ctx.fillStyle = '#222830';
  ctx.font = `900 ${Math.round(h * (exitLabel.length > 3 ? 0.29 : 0.38))}px "Noto Sans JP", "Hiragino Sans", sans-serif`;
  ctx.fillText(exitLabel, w * 0.865, h * 0.39);
  ctx.font = `700 ${Math.round(h * 0.22)}px "Noto Sans JP", sans-serif`;
  ctx.fillText('Exit', w * 0.865, h * 0.73);

  // Dark metallic border
  ctx.strokeStyle = '#2c3136';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, w - 10, h - 10);
  return c;
}

/** Reverse hanging South Exit directional sign visible walking out stairs (t05508) */
function makeReverseExitSignCanvas(w = 640, h = 104) {
  const [c, ctx] = makeCanvas(w, h);
  // Left amber-gold panel
  ctx.fillStyle = '#c88a1e';
  ctx.fillRect(0, 0, w * 0.45, h);
  // Right off-white panel
  ctx.fillStyle = '#e8eaec';
  ctx.fillRect(w * 0.45, 0, w * 0.55, h);

  ctx.fillStyle = '#1a1a1a';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = '900 44px "Noto Sans JP", sans-serif';
  ctx.fillText('南口', 26, h * 0.52);
  ctx.font = '700 28px "Noto Sans JP", sans-serif';
  ctx.fillText('South Exit', 128, h * 0.55);

  // Bus icon + text
  const bx = w * 0.485;
  ctx.fillStyle = '#20262c';
  ctx.fillRect(bx, h * 0.28, 38, 34);
  ctx.fillStyle = '#e8eaec';
  ctx.fillRect(bx + 5, h * 0.34, 28, 14);
  ctx.fillStyle = '#20262c';
  ctx.fillText('バス', bx + 46, h * 0.4);
  ctx.font = '700 18px "Noto Sans JP", sans-serif';
  ctx.fillText('Bus', bx + 46, h * 0.72);

  // Taxi icon + text
  const tx = w * 0.74;
  ctx.fillStyle = '#20262c';
  ctx.fillRect(tx, h * 0.36, 36, 26);
  ctx.fillRect(tx + 8, h * 0.26, 20, 12);
  ctx.font = '900 24px "Noto Sans JP", sans-serif';
  ctx.fillText('タクシー', tx + 44, h * 0.4);
  ctx.font = '700 18px "Noto Sans JP", sans-serif';
  ctx.fillText('Taxi', tx + 44, h * 0.72);

  ctx.strokeStyle = '#1b1f24';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  return c;
}

function makeElevatorSignCanvas(w = 256, h = 84) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f2f3f2';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#2e343a';
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  ctx.fillStyle = '#222830';
  ctx.textBaseline = 'middle';
  ctx.font = '900 30px "Noto Sans JP", sans-serif';
  ctx.fillText('←', 16, h * 0.5);
  ctx.fillRect(58, 18, 36, 48);
  ctx.fillStyle = '#f2f3f2';
  ctx.fillRect(63, 24, 26, 36);
  ctx.fillStyle = '#222830';
  ctx.font = '900 20px "Noto Sans JP", sans-serif';
  ctx.fillText('エレベーター', 106, h * 0.37);
  ctx.font = '700 18px "Noto Sans JP", sans-serif';
  ctx.fillText('Elevator', 106, h * 0.69);
  return c;
}

function makeJrStationSignCanvas(w = 512, h = 112) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f4f6f3';
  ctx.fillRect(0, 0, w, h);
  // Ribbed panel backdrop
  ctx.fillStyle = 'rgba(0,0,0,0.04)';
  for (let y = 0; y < h; y += 16) ctx.fillRect(0, y, w, 2);

  // Iconic JR green square logo
  ctx.fillStyle = '#008542';
  ctx.fillRect(18, 16, 86, 80);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 48px "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('JR', 61, 58);

  ctx.fillStyle = '#006e36';
  ctx.textAlign = 'left';
  ctx.font = '900 62px "Noto Sans JP", sans-serif';
  ctx.fillText('佐野駅', 124, 58);
  ctx.fillStyle = '#2d3b34';
  ctx.font = '700 22px "Noto Sans JP", sans-serif';
  ctx.fillText('Sano Station', 340, 68);
  return c;
}

function makeTobuStationSignCanvas(w = 512, h = 104) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#dde3e8';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1b4793';
  ctx.fillRect(0, 0, w, 14);
  ctx.fillRect(0, h - 14, w, 14);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1b4793';
  ctx.font = '900 40px "Arial Black", sans-serif';
  ctx.fillText('TOBU', 24, h * 0.54);
  ctx.fillStyle = '#1e2c44';
  ctx.font = '900 46px "Noto Sans JP", sans-serif';
  ctx.fillText('佐野駅', 166, h * 0.52);
  ctx.font = '700 22px "Noto Sans JP", sans-serif';
  ctx.fillText('Sano Station', 332, h * 0.58);
  return c;
}

function makePalportTotemCanvas(w = 128, h = 512) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#9aa1a6';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, 0, 12, h);

  ctx.fillStyle = '#1f6fb2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const main = 'ぱるぽーと';
  ctx.font = '900 54px "Noto Sans JP", sans-serif';
  for (let i = 0; i < main.length; i++) {
    ctx.fillText(main[i], w * 0.52, 238 + i * 52);
  }
  const sub = '佐野駅前交流プラザ';
  ctx.fillStyle = '#165288';
  ctx.font = '700 18px "Noto Sans JP", sans-serif';
  for (let i = 0; i < sub.length; i++) {
    ctx.fillText(sub[i], w * 0.2, 54 + i * 20);
  }
  return c;
}

function makeKoshienBannerCanvas(w = 144, h = 512) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f2f3f2';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#cfd3d6';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 祝 (red bold)
  ctx.fillStyle = '#c8202c';
  ctx.font = '900 68px "Noto Sans JP", sans-serif';
  ctx.fillText('祝', w * 0.5, 48);

  // 甲子園出場 (black bold vertical)
  ctx.fillStyle = '#1f2328';
  const mid = '甲子園出場';
  ctx.font = '900 44px "Noto Sans JP", sans-serif';
  for (let i = 0; i < mid.length; i++) {
    ctx.fillText(mid[i], w * 0.54, 108 + i * 44);
  }

  // 佐野日大 (red bold vertical)
  ctx.fillStyle = '#c8202c';
  const school = '佐野日大';
  ctx.font = '900 46px "Noto Sans JP", sans-serif';
  for (let i = 0; i < school.length; i++) {
    ctx.fillText(school[i], w * 0.58, 336 + i * 45);
  }

  // 佐野市 (small black left column)
  ctx.fillStyle = '#2d3136';
  const city = '佐野市';
  ctx.font = '700 22px "Noto Sans JP", sans-serif';
  for (let i = 0; i < city.length; i++) {
    ctx.fillText(city[i], w * 0.18, 344 + i * 26);
  }
  return c;
}

function makeYumePocketRibbonCanvas(w = 512, h = 128) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#5e7688';
  ctx.fillRect(0, 0, w, h);
  // Subtle interior window mullions
  ctx.fillStyle = '#eff1ed';
  for (let i = 1; i < 5; i++) {
    ctx.fillRect((w * i) / 5 - 3, 0, 6, h);
  }
  // Blue-outlined Japanese lettering across 2F windows
  const text = '子育て支援まちなかプラザ';
  ctx.font = '900 32px "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e8f1fb';
  ctx.fillRect(10, 14, w - 20, 44);
  ctx.fillStyle = '#1b5fa8';
  ctx.fillText(text, w * 0.5, 37);

  // Cute pink/cream ゆめぽけっと decal in center bay
  ctx.fillStyle = '#f8e6ee';
  ctx.fillRect(w * 0.36, 68, w * 0.28, 44);
  ctx.strokeStyle = '#c85b8a';
  ctx.lineWidth = 3;
  ctx.strokeRect(w * 0.36, 68, w * 0.28, 44);
  ctx.fillStyle = '#9c2d5c';
  ctx.font = '900 24px "Noto Sans JP", sans-serif';
  ctx.fillText('ゆめぽけっと', w * 0.5, 91);
  return c;
}

function makeOrixBannerCanvas(w = 128, h = 320) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f5f5f2';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#20386c';
  ctx.fillRect(0, 0, w, 92);
  ctx.fillStyle = '#e8c426';
  ctx.fillRect(14, 18, w - 28, 56);
  ctx.fillStyle = '#1f3668';
  ctx.font = '900 30px "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ORIX', w * 0.5, 48);
  ctx.fillStyle = '#f2c324';
  ctx.fillRect(14, 108, w - 28, 194);
  ctx.fillStyle = '#1d2228';
  const txt = 'レンタカー';
  ctx.font = '900 34px "Noto Sans JP", sans-serif';
  for (let i = 0; i < txt.length; i++) ctx.fillText(txt[i], w * 0.5, 134 + i * 36);
  return c;
}

function makeAreaMapBoardCanvas(w = 768, h = 432) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f0f2f0';
  ctx.fillRect(0, 0, w, h);
  // Header strip
  ctx.fillStyle = '#1f2826';
  ctx.font = '900 44px "Noto Sans JP", sans-serif';
  ctx.fillText('佐野市観光案内', 92, 54);
  ctx.fillStyle = '#287a74';
  ctx.beginPath();
  ctx.arc(54, 42, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#33403d';
  ctx.font = '700 16px "Noto Sans JP", sans-serif';
  ctx.fillText('Sano City Sightseeing Guide', 360, 40);
  // Green right header pill
  ctx.fillStyle = '#247f72';
  ctx.fillRect(520, 14, 228, 56);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 22px "Noto Sans JP", sans-serif';
  ctx.fillText('JR・東武佐野駅周辺案内図', 534, 48);

  // Stylized map center
  const mx = 104;
  const my = 94;
  const mw = 560;
  const mh = 290;
  ctx.fillStyle = '#e2e5e0';
  ctx.fillRect(mx, my, mw, mh);
  // Shiroyama park green patch
  ctx.fillStyle = '#89b491';
  ctx.fillRect(mx + 225, my + 8, 92, 62);
  // JR horizontal rail line
  ctx.strokeStyle = '#1c2024';
  ctx.lineWidth = 6;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.moveTo(mx, my + 86);
  ctx.lineTo(mx + mw, my + 86);
  ctx.stroke();
  ctx.setLineDash([]);
  // Main roads
  ctx.fillStyle = '#c8c8c4';
  ctx.fillRect(mx + 258, my + 86, 16, mh - 86);
  ctx.fillRect(mx, my + 165, mw, 14);
  ctx.fillRect(mx, my + 225, mw, 12);
  // Blue rivers
  ctx.strokeStyle = '#5c9ad0';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(mx + 70, my);
  ctx.lineTo(mx + 60, my + mh);
  ctx.stroke();
  // Station box & red "現在地" marker
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#2b3136';
  ctx.lineWidth = 2;
  ctx.fillRect(mx + 222, my + 70, 96, 28);
  ctx.strokeRect(mx + 222, my + 70, 96, 28);
  ctx.fillStyle = '#d42c38';
  ctx.beginPath();
  ctx.arc(mx + 270, my + 106, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1b2024';
  ctx.font = '700 13px "Noto Sans JP", sans-serif';
  ctx.fillText('JR・東武佐野駅', mx + 226, my + 88);

  // Side thumbnail cards
  const thumbCols = ['#4f6d7a', '#b64f3a', '#4a7a9e', '#3a7a5c'];
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = thumbCols[i];
    ctx.fillRect(14, 96 + i * 74, 76, 56);
    ctx.fillRect(678, 96 + i * 74, 76, 56);
    ctx.fillStyle = '#252a2f';
    ctx.fillRect(14, 152 + i * 74, 76, 12);
    ctx.fillRect(678, 152 + i * 74, 76, 12);
  }
  // Bottom legend strip
  ctx.fillStyle = '#d4d8d4';
  ctx.fillRect(104, 394, 560, 24);
  ctx.fillStyle = '#252b30';
  ctx.font = '700 12px "Noto Sans JP", sans-serif';
  ctx.fillText('JR両毛線   ━━━   東武佐野線   P 市営駐車場   WC トイレ   バス乗り場', 120, 410);
  return c;
}

function makeClockDialCanvas(w = 256, h = 256) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f2f2ee';
  ctx.fillRect(0, 0, w, h);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const r = w * 0.45;
  ctx.strokeStyle = '#31373e';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#181c22';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 28px "Arial", sans-serif';
  for (let n = 1; n <= 12; n++) {
    const a = (n / 12) * Math.PI * 2 - Math.PI / 2;
    const rx = cx + Math.cos(a) * (r * 0.77);
    const ry = cy + Math.sin(a) * (r * 0.77);
    ctx.fillText(String(n), rx, ry);
    // Minute tick
    ctx.strokeStyle = '#252a30';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r * 0.92), cy + Math.sin(a) * (r * 0.92));
    ctx.lineTo(cx + Math.cos(a) * (r * 0.99), cy + Math.sin(a) * (r * 0.99));
    ctx.stroke();
  }
  ctx.fillStyle = '#1a1e24';
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

function makeSoroptimistPlaqueCanvas(w = 320, h = 128) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#b7bec4';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#4c5258';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, w - 10, h - 10);
  ctx.fillStyle = '#1e2228';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 26px "Noto Sans JP", sans-serif';
  ctx.fillText('認証30周年記念', w * 0.5, 40);
  ctx.font = '900 26px "Noto Sans JP", sans-serif';
  ctx.fillText('国際ソロプチミスト佐野', w * 0.5, 86);
  return c;
}

function makeShibaSteleCanvas(w = 384, h = 256) {
  const [c, ctx] = makeCanvas(w, h);
  // Polished reddish-brown granite grain
  ctx.fillStyle = '#7f4f45';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,220,205,0.08)' : 'rgba(30,14,10,0.12)';
    ctx.fillRect((i * 73) % w, (i * 131) % h, 3, 2);
  }
  ctx.fillStyle = '#f2ede8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 28px "Noto Serif JP", "Hiragino Mincho ProN", serif';
  ctx.fillText('この国のかたち   司馬遼太郎', w * 0.5, 34);
  ctx.textAlign = 'left';
  ctx.font = '500 15px "Noto Serif JP", serif';
  const lines = [
    'この町は、十三世紀からの鋳物や大正',
    '期の佐野縮など絹織物による富の蓄積の',
    'おかげで町並には大きな家が多く、戦時',
    '中に路地に打水などがなされていて、ど',
    'の家もどの辻も町民による手入れがよく',
    'ゆきとどいていた。',
    '軒下などで遊んでいるこどももままごと',
    'に子柄がよく、自分がこの子らの将来の',
    'ために死ぬなら多少の意味があると思っ',
    'たりした。',
  ];
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], 26, 68 + i * 18);
  }
  return c;
}

function makeOshidoriPlaqueCanvas(w = 256, h = 112) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#242c29';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#5a7169';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = '#d5dcd8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 32px "Noto Serif JP", serif';
  ctx.fillText('おしどり', w * 0.5, 42);
  ctx.font = '500 16px "Noto Sans JP", sans-serif';
  ctx.fillText('佐野市の鳥・Mandarin Ducks', w * 0.5, 80);
  return c;
}

function makeOutletBusSignCanvas(w = 128, h = 256) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f2f3f0';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#22262b';
  ctx.fillRect(0, 0, w, 96);
  ctx.fillStyle = '#f4f5f2';
  ctx.textAlign = 'center';
  ctx.font = '900 22px "Arial", sans-serif';
  ctx.fillText('SANO', w * 0.5, 28);
  ctx.fillText('PREMIUM', w * 0.5, 52);
  ctx.fillText('OUTLETS', w * 0.5, 76);
  ctx.fillStyle = '#24292e';
  ctx.font = '900 24px "Noto Sans JP", sans-serif';
  ctx.fillText('バス', w * 0.5, 130);
  ctx.fillText('乗り場', w * 0.5, 162);
  ctx.fillStyle = '#b93632';
  ctx.font = '900 54px "Noto Sans JP", sans-serif';
  ctx.fillText('←', w * 0.5, 214);
  return c;
}

function makeNorthInteriorSignCanvas(w = 384, h = 84) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#d97824';
  ctx.fillRect(0, 0, w * 0.5, h);
  ctx.fillStyle = '#eceee9';
  ctx.fillRect(w * 0.5, 0, w * 0.5, h);
  ctx.fillStyle = '#1d1f22';
  ctx.textBaseline = 'middle';
  ctx.font = '900 26px "Noto Sans JP", sans-serif';
  ctx.fillText('↑ 南口方面', 16, h * 0.52);
  ctx.fillStyle = '#1c4076';
  ctx.font = '900 22px "Noto Sans JP", sans-serif';
  ctx.fillText('東武線', w * 0.54, h * 0.36);
  ctx.fillStyle = '#007d3f';
  ctx.fillText('JR線', w * 0.54, h * 0.7);
  return c;
}

function makePhoneStripCanvas(w = 256, h = 64) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#1c7c54';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 32px "Noto Sans JP", sans-serif';
  ctx.fillText('公衆電話', w * 0.5, h * 0.52);
  return c;
}

/** Concentric two-tone grey / warm beige / terracotta-band fountain island paving (t05501, t05502) */
function makePlazaIslandPavingCanvas(w = 512, h = 512) {
  const [c, ctx] = makeCanvas(w, h);
  const cx = w * 0.5;
  const cy = h * 0.5;
  // Base warm light-beige granite stone
  ctx.fillStyle = '#c7c3b8';
  ctx.fillRect(0, 0, w, h);

  // Subtle tile grid texture
  ctx.strokeStyle = 'rgba(60,62,65,0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i < w; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(w, i);
    ctx.stroke();
  }

  // Sweeping cool slate-grey arc sectors (matching t05501/t05502)
  ctx.fillStyle = '#7b8289';
  const sectorAngles = [
    [-0.18, 0.92],
    [1.18, 2.28],
    [2.52, 3.62],
    [3.88, 5.15],
  ];
  for (const [a0, a1] of sectorAngles) {
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.49, a0, a1);
    ctx.arc(cx, cy, w * 0.3, a1, a0, true);
    ctx.closePath();
    ctx.fill();
  }

  // Terracotta-pink paver accent rings & borders (#b0857c)
  ctx.strokeStyle = '#b0857c';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.295, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.455, 0, Math.PI * 2);
  ctx.stroke();

  // Radial terracotta bands cutting across grey sectors
  ctx.lineWidth = 11;
  for (const a of [0.98, 2.38, 3.74, 5.26]) {
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * w * 0.29, cy + Math.sin(a) * w * 0.29);
    ctx.lineTo(cx + Math.cos(a) * w * 0.49, cy + Math.sin(a) * w * 0.49);
    ctx.stroke();
  }

  // Inner warm-beige stone ring around fountain basin
  ctx.fillStyle = '#cbc6ba';
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.28, 0, Math.PI * 2);
  ctx.fill();

  // Subtle concentric paver joints inside inner apron
  ctx.strokeStyle = 'rgba(70,68,62,0.18)';
  ctx.lineWidth = 1.5;
  for (let r = w * 0.22; r < w * 0.29; r += 10) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  return c;
}

/** West Exchange Plaza concentric terracotta brick medallion (t05510) */
function makeTerracottaMedallionCanvas(w = 256, h = 256) {
  const [c, ctx] = makeCanvas(w, h);
  const cx = w * 0.5;
  const cy = h * 0.5;
  ctx.fillStyle = '#b69682';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#c9806e';
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#995848';
  ctx.lineWidth = 2;
  for (let r = 14; r < w * 0.48; r += 11) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = '#a06050';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18);
    ctx.lineTo(cx + Math.cos(a) * w * 0.48, cy + Math.sin(a) * w * 0.48);
    ctx.stroke();
  }
  ctx.strokeStyle = '#dfd4c4';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.47, 0, Math.PI * 2);
  ctx.stroke();
  return c;
}

function makeLecternMapCanvas(w = 256, h = 160) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#263138';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#2e7d73';
  ctx.fillRect(8, 8, w - 16, 26);
  ctx.fillStyle = '#f2f4f2';
  ctx.font = '700 15px "Noto Sans JP", sans-serif';
  ctx.fillText('佐野駅周辺ご案内', 16, 26);
  ctx.fillStyle = '#dce0dc';
  ctx.fillRect(8, 40, w - 16, h - 48);
  ctx.strokeStyle = '#4f8c66';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(20, 82);
  ctx.lineTo(230, 82);
  ctx.stroke();
  ctx.fillStyle = '#c8343c';
  ctx.beginPath();
  ctx.arc(128, 92, 6, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

/** Yellow '駐車時間30分以内' drop-off sign behind Shiba stele (t05512.jpg) */
function makeParking30MinSignCanvas(w = 384, h = 96) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#e6c634';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#332f1e';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  ctx.fillStyle = '#201e16';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 44px "Noto Sans JP", sans-serif';
  ctx.fillText('駐車時間30分以内', w * 0.5, h * 0.52);
  return c;
}

/** Public restroom civic nameplate ('WC お手洗い Restroom') (t05510.jpg) */
function makeRestroomSignCanvas(w = 256, h = 96) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#26343d';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#4e96b8';
  ctx.fillRect(8, 8, 74, h - 16);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 32px "Arial", sans-serif';
  ctx.fillText('WC', 45, h * 0.52);
  ctx.textAlign = 'left';
  ctx.font = '900 28px "Noto Sans JP", sans-serif';
  ctx.fillText('お手洗い', 98, h * 0.4);
  ctx.font = '700 16px "Noto Sans JP", sans-serif';
  ctx.fillStyle = '#d0dce3';
  ctx.fillText('Restroom', 100, h * 0.72);
  return c;
}

/** Vertical '交流広場 利用上の注意' notice sign in West Exchange Plaza (t05510.jpg) */
function makeExchangePlazaNoticeCanvas(w = 192, h = 384) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f2f3f0';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#e4c236';
  ctx.fillRect(8, 8, w - 16, 62);
  ctx.fillStyle = '#222629';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 24px "Noto Sans JP", sans-serif';
  ctx.fillText('交流広場', w * 0.5, 28);
  ctx.font = '700 18px "Noto Sans JP", sans-serif';
  ctx.fillText('利用上の注意', w * 0.5, 54);
  ctx.strokeStyle = '#333940';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = '#b93430';
  for (let i = 0; i < 6; i++) {
    const ry = 98 + i * 42;
    ctx.beginPath();
    ctx.arc(26, ry, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2c333a';
    ctx.fillRect(42, ry - 5, 128, 7);
    ctx.fillRect(42, ry + 7, 98, 5);
    ctx.fillStyle = '#b93430';
  }
  ctx.fillStyle = '#243a4d';
  ctx.font = '700 16px "Noto Sans JP", sans-serif';
  ctx.fillText('佐野市', w * 0.5, h - 24);
  return c;
}

/** East taxi shelter standing pole sign ('タクシー乗り場 TAXI') (t05507.jpg) */
function makeTaxiStandSignCanvas(w = 160, h = 256) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#f2f3f0';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1b5f58';
  ctx.fillRect(0, 0, w, 92);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 38px "Arial Black", sans-serif';
  ctx.fillText('TAXI', w * 0.5, 48);
  ctx.fillStyle = '#1c2429';
  ctx.font = '900 28px "Noto Sans JP", sans-serif';
  ctx.fillText('タクシー', w * 0.5, 134);
  ctx.fillText('乗り場', w * 0.5, 174);
  ctx.fillStyle = '#1b5f58';
  ctx.fillRect(22, 206, w - 44, 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 15px "Noto Sans JP", sans-serif';
  ctx.fillText('Taxi Stand', w * 0.5, 220);
  ctx.strokeStyle = '#1c2429';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  return c;
}

/** Red/white & blue/white Japanese drink vending machine front panel (t05512.jpg) */
function makeVendingFrontCanvas(accentHex = '#c83432', w = 128, h = 256) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#eceee9';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, w, 24);
  ctx.fillRect(0, h - 68, w, 68);
  // Display window with 3 rows of colorful miniature cans
  ctx.fillStyle = '#dce4ea';
  ctx.fillRect(10, 32, w - 20, 118);
  const canCols = ['#d94038', '#2a7ec4', '#389b52', '#e8a828', '#563c2d', '#7a68a6'];
  for (let row = 0; row < 3; row++) {
    const ry = 42 + row * 36;
    ctx.fillStyle = '#aeb6bd';
    ctx.fillRect(12, ry + 22, w - 24, 5);
    for (let col = 0; col < 6; col++) {
      ctx.fillStyle = canCols[(row * 2 + col) % canCols.length];
      ctx.fillRect(15 + col * 16, ry, 12, 21);
    }
  }
  // Bill/coin panel & dark pickup flap
  ctx.fillStyle = '#252a30';
  ctx.fillRect(14, 158, 42, 16);
  ctx.fillStyle = '#cfd4d8';
  ctx.fillRect(72, 158, 40, 20);
  ctx.fillStyle = '#181b1f';
  ctx.fillRect(14, 198, w - 28, 42);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '700 11px "Noto Sans JP", sans-serif';
  ctx.fillText('DRINK', w * 0.5, 13);
  return c;
}

/** Seamless procedural concentric/cross water-ripple tangent-space normal map */
function makeWaterRippleNormalCanvas(w = 256, h = 256) {
  const [c, ctx] = makeCanvas(w, h);
  if (!ctx || typeof ctx.createImageData !== 'function' || typeof ctx.putImageData !== 'function') {
    return c;
  }
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const tau = Math.PI * 2;
  const hAt = (u, v) => {
    const a = u * tau;
    const b = v * tau;
    return (
      Math.sin(a * 3 + b * 2) * 0.25 +
      Math.sin(a * 5 - b * 4 + 1.1) * 0.2 +
      Math.cos(a * 7 + b * 6 + 0.6) * 0.14 +
      Math.sin(Math.hypot(u - 0.5, v - 0.5) * tau * 6) * 0.26 +
      Math.sin(a * 11 - b * 9) * 0.08
    );
  };
  const strength = 2.6;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const hx = (hAt((x + 1) / w, v) - hAt((x - 1) / w, v)) * strength;
      const hy = (hAt(u, (y + 1) / h) - hAt(u, (y - 1) / h)) * strength;
      const nx = -hx;
      const ny = -hy;
      const nz = 1.0;
      const invL = 1 / Math.hypot(nx, ny, nz);
      const o = (y * w + x) * 4;
      d[o] = Math.round((nx * invL * 0.5 + 0.5) * 255);
      d[o + 1] = Math.round((ny * invL * 0.5 + 0.5) * 255);
      d[o + 2] = Math.round((nz * invL * 0.5 + 0.5) * 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Seamless procedural pine-needle & clipped-shrub foliage bump normal map */
function makeFoliageNormalCanvas(w = 256, h = 256) {
  const [c, ctx] = makeCanvas(w, h);
  if (!ctx || typeof ctx.createImageData !== 'function' || typeof ctx.putImageData !== 'function') {
    return c;
  }
  const hf = new Float32Array(w * h);
  let seed = 1337;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  // Scatter overlapping fine needle / leaf clusters seamlessly
  for (let i = 0; i < 420; i++) {
    const cx = rnd() * w;
    const cy = rnd() * h;
    const r = 4 + rnd() * 9;
    const val = 0.25 + rnd() * 0.75;
    const ri = Math.ceil(r);
    for (let dy = -ri; dy <= ri; dy++) {
      const py = (Math.floor(cy) + dy + h) % h;
      for (let dx = -ri; dx <= ri; dx++) {
        const px = (Math.floor(cx) + dx + w) % w;
        const dist = Math.hypot(dx, dy) / r;
        if (dist < 1) {
          const idx = py * w + px;
          const b = (1 - dist * dist) * val;
          if (b > hf[idx]) hf[idx] = b;
        }
      }
    }
  }
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const strength = 3.2;
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const nx = -(hf[y * w + xp] - hf[y * w + xm]) * strength;
      const ny = -(hf[yp * w + x] - hf[ym * w + x]) * strength;
      const nz = 1.0;
      const invL = 1 / Math.hypot(nx, ny, nz);
      const o = (y * w + x) * 4;
      d[o] = Math.round((nx * invL * 0.5 + 0.5) * 255);
      d[o + 1] = Math.round((ny * invL * 0.5 + 0.5) * 255);
      d[o + 2] = Math.round((nz * invL * 0.5 + 0.5) * 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Warm winter-golden & sage grass lawn decal for Shiroyama Park North Exit (_JR_20260314-P1080989.jpg) */
function makeNorthParkLawnCanvas(w = 512, h = 384) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#b7a780';
  ctx.fillRect(0, 0, w, h);

  // Soft sunlit dry golden-straw & sage-green grass mottling
  let seed = 4207;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const cols = ['#a89a70', '#c4b48b', '#7c8f5e', '#8f9c68', '#9c8f6b', '#6d8154'];
  for (let i = 0; i < 190; i++) {
    const px = rnd() * w;
    const py = rnd() * h;
    const rx = 18 + rnd() * 54;
    const ry = 12 + rnd() * 36;
    ctx.fillStyle = cols[i % cols.length];
    ctx.globalAlpha = 0.24 + rnd() * 0.26;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // Fine winter blade strokes
  ctx.globalAlpha = 0.35;
  for (let i = 0; i < 2200; i++) {
    const px = rnd() * w;
    const py = rnd() * h;
    ctx.strokeStyle = i % 3 === 0 ? '#647848' : i % 3 === 1 ? '#d2c398' : '#8d805c';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + (rnd() - 0.5) * 4, py - 3 - rnd() * 4);
    ctx.stroke();
  }
  ctx.globalAlpha = 1.0;
  return c;
}

// =========================================================================
// Main Architectural Modeler Class
// =========================================================================

export class SanoStationPlaza {
  constructor(scene, terrain, cityManager, meta) {
    this.scene = scene;
    this.terrain = terrain;
    this.cityManager = cityManager;
    this.meta = meta;

    this.group = new THREE.Group();
    this.group.name = 'SanoStationPlaza';
    this.scene.add(this.group);

    this.signAtlas = new CanvasAtlas(2048, 8, true);
    this.decalAtlas = new CanvasAtlas(2048, 8, true);
    this.emissiveMaterials = [];
    this.waterMeshes = [];
    this.sprayMeshes = [];
    this.clockHands = [];
    this.animTime = 0;

    // Reusable material cache (batched down into VC buckets later)
    this._matCache = new Map();

    // Register hero IDs so CityChunkManager suppresses generic footprint extrusions
    if (this.cityManager && typeof this.cityManager.registerCustomHeroIds === 'function') {
      this.cityManager.registerCustomHeroIds(STATION_PLAZA_HERO_IDS, { keepFootprintCollider: false });
    }

    // Core shared elevations (anchored directly to terrain DEM)
    this.southApronY = this.terrain.getHeightAt(-8.85, -20.3) + 0.14;
    this.bridgeFloorY = Math.max(this.southApronY + 5.2, 5.6);
    this.northExitY = this.terrain.getHeightAt(-12.7, -107.96);
    this.fountCenter = { x: -8.4, z: 9.0 };
    this.fountPlazaY = this.terrain.getHeightAt(this.fountCenter.x, this.fountCenter.z) + 0.22;
    this.rotaryLaneY = this.terrain.getHeightAt(-2.0, -6.8) + 0.09;
    this.westPlazaY = this.terrain.getHeightAt(-34.0, -28.0) + 0.12;

    if (this.cityManager) {
      this.cityManager.customSurfaceHeightFn = (px, pz) => this.getWalkSurfaceY(px, pz);
    }

    this._initSharedSpecialMaterials();
    this._buildContinuousPlazaAndRotary();
    this._buildSanoStationSouthExit();
    this._buildBridgeConcourseAndPlatforms();
    this._buildSanoStationNorthExit();
    this._buildPalport();
    this._buildOshidoriFountain();
    this._buildKatakuriClockTower();
    this._buildDoubleRingMonument();
    this._buildEastScreenWallsAndSeseragi();
    this._buildPlantersPineAndShiba();
    this._buildPlazaFurnitureAndTaxiShelter();
    this._buildWestExchangePlazaAndRestroom();

    this._finalizeAtlases();
    this._applyRealTimeShadows();
    this._batchStaticSubgroup(this.group);
    this._registerColliders();
  }

  getWalkSurfaceY(x, z) {
    // Raised fountain island, concentric paving disc & Double-Ring south apron
    if (x >= -21.5 && x <= 15.0 && z >= -2.2 && z <= 22.8) {
      return this.fountPlazaY + 0.016;
    }
    // South-Exit & Palport north forecourt apron
    if (x >= -24.5 && x <= 29.5 && z >= -25.2 && z < -11.3) {
      return this.southApronY + 0.015;
    }
    // East taxi pull-in bay apron
    if (x > 23.5 && x <= 41.5 && z >= -27.5 && z <= 1.5) {
      return this.southApronY + 0.015;
    }
    // Rotary carriageway & striped crosswalk
    if (x >= -28.0 && x <= 29.5 && z >= -11.3 && z < -2.2) {
      return this.rotaryLaneY + 0.015;
    }
    // West 交流広場
    if (x >= -58.0 && x < -21.5 && z >= -40.5 && z <= -15.5) {
      return this.westPlazaY + 0.015;
    }
    return NaN;
  }

  // ---- Material helpers ----

  _m(hex, rough = 0.78, metal = 0.04, side = THREE.FrontSide) {
    const key = `${hex}|${rough}|${metal}|${side}`;
    if (!this._matCache.has(key)) {
      this._matCache.set(
        key,
        new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal, side }),
      );
    }
    return this._matCache.get(key);
  }

  _mEmissive(hex, emissiveHex, day, night, rough = 0.42, metal = 0.08) {
    const key = `EM|${hex}|${emissiveHex}|${day}|${night}|${rough}|${metal}`;
    if (!this._matCache.has(key)) {
      const mat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: new THREE.Color(emissiveHex),
        emissiveIntensity: day,
        roughness: rough,
        metalness: metal,
      });
      this._matCache.set(key, mat);
      this.emissiveMaterials.push({ mat, day, night });
    }
    return this._matCache.get(key);
  }

  _initSharedSpecialMaterials() {
    this.matGlass = new THREE.MeshStandardMaterial({
      color: '#6b8498',
      roughness: 0.12,
      metalness: 0.42,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.matCanopyPoly = new THREE.MeshStandardMaterial({
      color: '#cdd5dc',
      roughness: 0.34,
      metalness: 0.22,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
    });
    const waterNorTex = new THREE.CanvasTexture(makeWaterRippleNormalCanvas(256, 256));
    waterNorTex.wrapS = THREE.RepeatWrapping;
    waterNorTex.wrapT = THREE.RepeatWrapping;
    waterNorTex.repeat.set(3.5, 3.5);
    waterNorTex.needsUpdate = true;
    this.texWaterNor = waterNorTex;

    this.matWater = new THREE.MeshStandardMaterial({
      color: '#1c424b',
      emissive: new THREE.Color('#0f2c33'),
      emissiveIntensity: 0.03,
      roughness: 0.42,
      metalness: 0.02,
      envMapIntensity: 0.18,
      normalMap: waterNorTex,
      normalScale: new THREE.Vector2(0.55, 0.55),
      transparent: true,
      opacity: 0.88,
    });
    this.matSpray = new THREE.MeshStandardMaterial({
      color: '#d8e6ec',
      emissive: new THREE.Color('#8faeb8'),
      emissiveIntensity: 0.06,
      roughness: 0.28,
      metalness: 0.0,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const foliageNorTex = new THREE.CanvasTexture(makeFoliageNormalCanvas(256, 256));
    foliageNorTex.wrapS = THREE.RepeatWrapping;
    foliageNorTex.wrapT = THREE.RepeatWrapping;
    foliageNorTex.repeat.set(2.5, 2.5);
    foliageNorTex.needsUpdate = true;
    this.texFoliageNor = foliageNorTex;

    this.matFoliage = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.01,
      normalMap: foliageNorTex,
      normalScale: new THREE.Vector2(0.85, 0.85),
    });

    this.emissiveMaterials.push({ mat: this.matWater, day: 0.03, night: 0.14 });
    this.emissiveMaterials.push({ mat: this.matSpray, day: 0.06, night: 0.22 });
  }

  /** Build a textured, organically displaced conifer needle / clipped shrub blob batched via vertex colors */
  _foliageBlob(rx, ry, rz, hex, x, y, z, detail = 1, seedOffset = 0, flatBottom = false) {
    const geom = new THREE.IcosahedronGeometry(1.0, detail);
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i);
      let vy = pos.getY(i);
      let vz = pos.getZ(i);
      const bump =
        1.0 +
        0.16 * Math.sin(vx * 5.3 + seedOffset) * Math.cos(vz * 4.7 - seedOffset * 0.6) +
        0.1 * Math.sin(vy * 6.1 + vx * 3.9 + seedOffset * 1.3);
      vx *= rx * bump;
      vy *= ry * bump;
      vz *= rz * bump;
      if (flatBottom && vy < -ry * 0.35) {
        vy = -ry * 0.35 + (vy + ry * 0.35) * 0.28;
      }
      pos.setXYZ(i, vx, vy, vz);
    }
    geom.computeVertexNormals();
    const baseCol = new THREE.Color(hex);
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const py = pos.getY(i) / Math.max(0.05, ry);
      // Subtle sunlit crown / darker underside AO baked into vertex colors
      const shade = THREE.MathUtils.clamp(
        0.76 + py * 0.22 + 0.08 * Math.sin(i * 1.7 + seedOffset),
        0.56,
        1.12,
      );
      colors[i * 3] = baseCol.r * shade;
      colors[i * 3 + 1] = baseCol.g * shade;
      colors[i * 3 + 2] = baseCol.b * shade;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const m = new THREE.Mesh(geom, this.matFoliage);
    m.position.set(x, y, z);
    m.userData.isFoliage = true;
    this.group.add(m);
    return m;
  }

  _registerAtlasMat(atlas, canvas, fallbackBg = null, matProps = {}) {
    const entry = atlas.add(canvas, fallbackBg);
    const proxy = new THREE.MeshStandardMaterial(matProps);
    proxy.userData.atlasRef = { atlas, entry };
    return proxy;
  }

  _signMat(canvas, fallbackBg = '#f2f4f5') {
    return this._registerAtlasMat(this.signAtlas, canvas, fallbackBg, {
      color: '#ffffff',
      roughness: 0.36,
      metalness: 0.05,
    });
  }

  _decalMat(canvas, fallbackBg = '#c7c3b8') {
    return this._registerAtlasMat(this.decalAtlas, canvas, fallbackBg, {
      color: '#ffffff',
      roughness: 0.78,
      metalness: 0.04,
    });
  }

  _box(w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0, noShadowCast = false) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    if (noShadowCast) m.userData.noShadowCast = true;
    this.group.add(m);
    return m;
  }

  _cyl(rt, rb, h, segs, mat, x, y, z, rx = 0, ry = 0, rz = 0, noShadowCast = false) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    if (noShadowCast) m.userData.noShadowCast = true;
    this.group.add(m);
    return m;
  }

  /** Extrude a curved barrel-vault roof shell running along Z axis (arches in X-Y plane) */
  _barrelVaultZ(xMin, xMax, zMin, zMax, yEdge, yCrown, thick, mat, segs = 20) {
    const cx = 0.5 * (xMin + xMax);
    const halfW = 0.5 * (xMax - xMin);
    const rise = yCrown - yEdge;
    const shape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = -halfW + t * halfW * 2;
      const y = rise * Math.sin(t * Math.PI);
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    for (let i = segs; i >= 0; i--) {
      const t = i / segs;
      const x = -halfW + t * halfW * 2;
      const y = rise * Math.sin(t * Math.PI) - thick;
      shape.lineTo(x, y);
    }
    shape.closePath();
    const geom = new THREE.ExtrudeGeometry(shape, { depth: zMax - zMin, bevelEnabled: false });
    geom.translate(cx, yEdge, zMin);
    const mesh = new THREE.Mesh(geom, mat);
    this.group.add(mesh);
    return mesh;
  }

  /** Build curved standing-seam wing roof sloping across X axis */
  _wingRoofZ(xMin, xMax, zMin, zMax, yWest, yEast, archLift, thick, mat, segs = 16) {
    const shape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = xMin + t * (xMax - xMin);
      const y = yWest + (yEast - yWest) * t + Math.sin(t * Math.PI) * archLift;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    for (let i = segs; i >= 0; i--) {
      const t = i / segs;
      const x = xMin + t * (xMax - xMin);
      const y = yWest + (yEast - yWest) * t + Math.sin(t * Math.PI) * archLift - thick;
      shape.lineTo(x, y);
    }
    shape.closePath();
    const geom = new THREE.ExtrudeGeometry(shape, { depth: zMax - zMin, bevelEnabled: false });
    geom.translate(0, 0, zMin);
    const mesh = new THREE.Mesh(geom, mat);
    this.group.add(mesh);
    return mesh;
  }

  // =========================================================================
  // 1. Continuous South Plaza Paving, Fountain Island & Rotary Crosswalk
  // =========================================================================

  _buildContinuousPlazaAndRotary() {
    const ay = this.southApronY;
    const fy = this.fountPlazaY;
    const matGraniteLt = this._m('#b9b6ad', 0.84, 0.03);
    const matGraniteDk = this._m('#6d7379', 0.86, 0.03);
    const matCurb = this._m('#8d9094', 0.82, 0.03);
    const matTactile = this._m('#e2b622', 0.72, 0.02);
    const matRotary = this._m('#636260', 0.9, 0.02);
    const matPaverA = this._m('#6f7379', 0.86, 0.02);
    const matPaverB = this._m('#999da3', 0.86, 0.02);

    // North South-Exit / Palport forecourt apron (level solid slab with deep curb skirt)
    this._box(54.0, 0.48, 13.8, matGraniteLt, 2.5, ay - 0.24, -18.2, 0, 0, 0, true);
    // Subtle dark granite horizontal accent stripes across south exit apron (t05508)
    for (let z = -22.4; z <= -12.2; z += 2.0) {
      this._box(50.0, 0.014, 0.36, matGraniteDk, 2.0, ay + 0.008, z, 0, 0, 0, true);
    }
    // Front granite curb along rotary north lane edge (z=-11.35)
    this._box(54.0, 0.26, 0.28, matCurb, 2.5, ay - 0.09, -11.35, 0, 0, 0, true);

    // East rotary taxi pull-in bay apron (checkerboard two-tone pavers, t05507)
    this._box(18.0, 0.42, 29.0, matPaverA, 32.5, ay - 0.21, -13.0, 0, 0, 0, true);
    for (let xi = 0; xi < 6; xi++) {
      for (let zi = 0; zi < 10; zi++) {
        if ((xi + zi) % 2 === 0) {
          this._box(2.5, 0.015, 2.5, matPaverB, 25.0 + xi * 2.8, ay + 0.009, -25.0 + zi * 2.7, 0, 0, 0, true);
        }
      }
    }

    // Smooth medium-grey rotary carriageway connecting south exit apron to fountain island
    const ry = this.terrain.getHeightAt(-2.0, -6.8) + 0.09;
    this._box(58.0, 0.3, 10.6, matRotary, 1.0, ry - 0.15, -6.8, 0, 0, 0, true);
    // East loop road strip
    this._box(
      16.0,
      0.32,
      34.0,
      matRotary,
      20.5,
      this.terrain.getHeightAt(20.5, 8.0) - 0.08,
      8.0,
      0,
      0,
      0,
      true,
    );

    // Striped granite crosswalk (alternating dark & silver-grey bars, t05504, t05508)
    for (let i = 0; i < 12; i++) {
      const bx = -12.6 + i * 0.78;
      this._box(
        0.42,
        0.022,
        9.4,
        i % 2 === 0 ? this._m('#4a4e53', 0.8, 0.04) : this._m('#c1c3c5', 0.78, 0.04),
        bx,
        ry + 0.012,
        -6.85,
        0,
        0,
        0,
        true,
      );
    }

    // Raised continuous circular fountain island (radius=11.4m, flat extension north to z=-2.2 and south to z=21.2)
    // COMPLETELY COVERS erroneous chunks_core.json 駅前通り road segment [-7.8, 4.0] -> [-7.89, 28.02]!
    const islandShape = new THREE.Shape();
    const icx = this.fountCenter.x;
    const icz = this.fountCenter.z;
    islandShape.moveTo(-21.2, -2.2);
    islandShape.lineTo(5.8, -2.2);
    islandShape.quadraticCurveTo(13.8, -2.2, 14.5, 2.2);
    islandShape.lineTo(14.5, 13.8);
    islandShape.lineTo(-1.0, 14.2);
    islandShape.lineTo(-1.6, 15.8);
    islandShape.lineTo(-21.2, 15.8);
    islandShape.closePath();

    // Base raised curb slab
    const islGeom = new THREE.ExtrudeGeometry(islandShape, { depth: 0.78, bevelEnabled: false });
    islGeom.rotateX(Math.PI / 2);
    islGeom.translate(0, fy, 0);
    const islMesh = new THREE.Mesh(islGeom, matGraniteLt);
    islMesh.userData.noShadowCast = true;
    this.group.add(islMesh);

    // Outer granite curb bevel around south/north perimeter of fountain island
    const curbRimGeom = new THREE.CylinderGeometry(11.65, 11.8, 0.62, 48);
    curbRimGeom.translate(icx, fy - 0.3, icz);
    const curbRimMesh = new THREE.Mesh(curbRimGeom, matCurb);
    curbRimMesh.userData.noShadowCast = true;
    this.group.add(curbRimMesh);

    // South flat apron extension supporting Double Concentric Ring Monument up to z=22.4 (cleanly covers stray asphalt)
    this._box(21.5, 0.78, 8.8, matGraniteLt, icx + 0.8, fy - 0.39, 18.2, 0, 0, 0, true);
    this._box(21.9, 0.24, 0.32, matCurb, icx + 0.8, fy - 0.09, 22.6, 0, 0, 0, true);
    // East walkway terrace connecting east rotary apron to north crosswalk
    this._box(12.2, 0.72, 22.0, matGraniteLt, 8.8, fy - 0.36, 5.2, 0, 0, 0, true);

    // Concentric two-tone paving decal disc around the fountain (t05501, t05502)
    const pavingDisc = new THREE.Mesh(
      new THREE.CircleGeometry(11.55, 48),
      this._decalMat(makePlazaIslandPavingCanvas(512, 512), '#c7c3b8'),
    );
    pavingDisc.rotation.x = -Math.PI / 2;
    pavingDisc.position.set(icx, fy + 0.015, icz);
    pavingDisc.userData.noShadowCast = true;
    this.group.add(pavingDisc);

    // Yellow Braille tactile strips across South Exit stair base -> crosswalk & west to 交流広場 (t05508, t05509)
    this._box(25.0, 0.018, 0.34, matTactile, -13.0, ay + 0.011, -18.8, 0, 0, 0, true);
    this._box(0.34, 0.018, 7.6, matTactile, -8.4, ay + 0.011, -15.0, 0, 0, 0, true);
    this._box(14.5, 0.018, 0.34, matTactile, -15.6, ay + 0.011, -14.8, 0, 0, 0, true);
    // Subtle tactile extension from crosswalk to fountain island edge
    this._box(0.34, 0.018, 4.4, matTactile, -8.4, fy + 0.018, -0.1, 0, 0, 0, true);
  }

  // =========================================================================
  // 2. West Wing — 佐野駅自由通路 南口 (Multi-tier canopies, stairs, escalator)
  // =========================================================================

  _buildSanoStationSouthExit() {
    const ay = this.southApronY;
    const by = this.bridgeFloorY;
    const cx = -8.85;

    const matWall = this._m('#eff1ed', 0.72, 0.04);
    const matPanelSeam = this._m('#d2d6d3', 0.74, 0.04);
    // Warm silver-grey anodized aluminum (routed into crisp VC|A bucket, metalness 0.28..0.38)
    const matCanopyLt = this._m('#b4bcc4', 0.36, 0.34);
    const matCanopyMd = this._m('#9aa3ac', 0.38, 0.34);
    const matCanopyDk = this._m('#6e757d', 0.46, 0.3);
    const matRoofSilver = this._m('#b8c1ca', 0.34, 0.34);
    const matCol = this._m('#cdd4dc', 0.3, 0.38);
    const matMullion = this._m('#d4dae0', 0.32, 0.34);
    const matStairLt = this._m('#a8a9a6', 0.84, 0.03);
    const matStairDk = this._m('#4f5458', 0.82, 0.04);
    const matRiser = this._m('#35393d', 0.86, 0.03);
    const matEscCase = this._m('#2a2e33', 0.46, 0.42);
    const matEscDeck = this._m('#adb4ba', 0.32, 0.6);
    const matRubber = this._m('#181a1c', 0.68, 0.06);
    const matElevDoor = this._m('#b8c0c7', 0.28, 0.38);
    const matLedWarm = this._mEmissive('#fff8e6', '#ffeaaf', 0.35, 1.35, 0.3, 0.0);

    // 1. Crisp white left elevator core/block (x=[-16.31, -13.06], z=[-36.01, -20.60], h=9.30m)
    const evW = 3.25;
    const evD = 15.41;
    const evH = 9.3;
    this._box(evW, evH, evD, matWall, -14.685, ay + evH * 0.5, -28.305);
    // Roof parapet aluminum coping cap
    this._box(evW + 0.14, 0.14, evD + 0.14, matCanopyMd, -14.685, ay + evH + 0.05, -28.305);
    // Horizontal & vertical crisp panel reveal lines on south, west & north faces (t05503, t05504)
    for (let y = 2.4; y < 9.0; y += 2.2) {
      this._box(evW + 0.03, 0.05, 0.04, matPanelSeam, -14.685, ay + y, -20.59, 0, 0, 0, true);
      this._box(0.04, 0.05, evD + 0.02, matPanelSeam, -16.32, ay + y, -28.305, 0, 0, 0, true);
      this._box(evW + 0.03, 0.05, 0.04, matPanelSeam, -14.685, ay + y, -36.02, 0, 0, 0, true);
    }
    for (const vx of [-15.72, -13.66]) {
      this._box(0.04, evH - 0.1, 0.04, matPanelSeam, vx, ay + evH * 0.5, -20.59, 0, 0, 0, true);
    }
    for (let vz = -23.0; vz >= -33.6; vz -= 2.65) {
      this._box(0.04, evH - 0.1, 0.04, matPanelSeam, -16.32, ay + evH * 0.5, vz, 0, 0, 0, true);
    }
    // High louvered exhaust vent & side maintenance slit on west face
    this._box(0.08, 0.52, 1.35, matCanopyDk, -16.32, ay + 7.75, -24.2);
    for (let ly = -0.18; ly <= 0.18; ly += 0.12) {
      this._box(0.1, 0.04, 1.24, matCanopyMd, -16.34, ay + 7.75 + ly, -24.2);
    }
    // Recessed 1F double-leaf silver elevator door facing south (+Z) + center seam + call button plate
    this._box(1.56, 2.38, 0.14, matCanopyDk, -14.7, ay + 1.19, -20.6);
    this._box(0.68, 2.2, 0.06, matElevDoor, -15.06, ay + 1.12, -20.56);
    this._box(0.68, 2.2, 0.06, matElevDoor, -14.34, ay + 1.12, -20.56);
    this._box(0.035, 2.2, 0.075, matCanopyDk, -14.7, ay + 1.12, -20.55);
    this._box(0.14, 0.34, 0.04, matCanopyDk, -13.78, ay + 1.18, -20.56);
    this._box(0.06, 0.06, 0.05, matLedWarm, -13.78, ay + 1.24, -20.54);
    // Small horizontal rectangular slit window high on elevator south wall (t05503)
    this._box(1.22, 0.34, 0.08, matCanopyDk, -14.7, ay + 6.42, -20.58);
    this._box(1.1, 0.24, 0.05, this.matGlass, -14.7, ay + 6.42, -20.55);
    this._box(0.06, 0.26, 0.07, matMullion, -14.7, ay + 6.42, -20.54);

    // 2. Three-tier stepped warm silver-grey aluminum canopies (t05501, t05504, t05524)
    // Tier 1 (lowest, y=4.85..5.25, z=-18.10..-31.80)
    this._box(9.7, 0.36, 13.7, matCanopyLt, cx, ay + 5.05, -24.95);
    this._box(9.78, 0.1, 13.78, matRoofSilver, cx, ay + 5.26, -24.95);
    this._box(9.5, 0.06, 13.5, matCanopyDk, cx, ay + 4.84, -24.95);
    // 3 recessed circular warm-white LED downlights on Tier 1 soffit (t05524)
    for (const dx of [-2.85, 0.0, 2.85]) {
      this._cyl(0.14, 0.14, 0.04, 14, matLedWarm, cx + dx, ay + 4.81, -19.25);
    }
    // Tier 2 (mid, y=6.05..6.42, z=-19.20..-32.50)
    this._box(9.2, 0.34, 13.3, matCanopyLt, cx, ay + 6.235, -25.85);
    this._box(9.28, 0.08, 13.38, matCanopyMd, cx, ay + 6.43, -25.85);
    this._box(9.0, 0.05, 13.1, matCanopyDk, cx, ay + 6.04, -25.85);
    // Tier 3 (upper, y=7.15..7.48, z=-20.20..-33.20)
    this._box(8.8, 0.3, 13.0, matCanopyLt, cx, ay + 7.315, -26.7);
    this._box(8.88, 0.07, 13.08, matCanopyMd, cx, ay + 7.49, -26.7);
    this._box(8.6, 0.05, 12.8, matCanopyDk, cx, ay + 7.14, -26.7);

    // Curved asymmetric silver upper wing roof (翼型屋根 rising east, t05501, t05503, t05504)
    this._wingRoofZ(-13.6, -4.1, -32.2, -20.8, ay + 8.85, ay + 10.48, 0.72, 0.24, matRoofSilver, 18);
    // Crisp silver-grey fascia trim edges along wing roof
    this._box(0.18, 0.28, 11.44, matCanopyMd, -13.62, ay + 8.76, -26.5);
    this._box(0.18, 0.28, 11.44, matCanopyMd, -4.08, ay + 10.38, -26.5);

    // 3. Overhead Signboards
    // Front white fascia signboard: 佐野駅自由通路 | 南口 Exit (diagonal green & red stripes)
    this._box(5.0, 0.74, 0.14, matCanopyDk, cx, ay + 4.46, -18.85);
    this._box(
      4.9,
      0.66,
      0.04,
      this._signMat(makeFreedomPassageSignCanvas('南口', 768, 112), '#f2f4f5'),
      cx,
      ay + 4.46,
      -18.77,
    );
    // Supporting hanger struts to Tier 1 soffit
    for (const dx of [-2.1, 2.1]) {
      this._cyl(0.03, 0.03, 0.42, 8, matCanopyDk, cx + dx, ay + 4.78, -18.85);
    }

    // Reverse hanging directional exit sign (-Z facing, visible walking out south, t05508)
    const revSign = this._box(
      4.2,
      0.64,
      0.04,
      this._signMat(makeReverseExitSignCanvas(640, 104), '#e8eaec'),
      cx,
      ay + 4.3,
      -20.02,
    );
    revSign.rotation.y = Math.PI;
    this._box(4.28, 0.7, 0.1, matCanopyDk, cx, ay + 4.3, -20.08);

    // Column directional sign: ← エレベーター Elevator (t05508, t05524)
    this._box(1.18, 0.38, 0.06, matCanopyDk, -12.75, ay + 2.42, -19.22);
    this._box(
      1.14,
      0.34,
      0.03,
      this._signMat(makeElevatorSignCanvas(256, 84), '#f2f3f2'),
      -12.75,
      ay + 2.42,
      -19.18,
    );

    // 4. Wide Open Grand Staircase (5.20m wide, 30 steps, bottom 4 pale granite, upper dark charcoal)
    const stepCount = 30;
    const stairZ0 = -20.4;
    const stairZ1 = -31.8;
    const stairDz = (stairZ1 - stairZ0) / stepCount;
    const stairDy = (by - ay) / stepCount;
    const stairCx = -7.45;
    const stairW = 5.2;
    for (let i = 0; i < stepCount; i++) {
      const syTop = ay + (i + 1) * stairDy;
      const sz = stairZ0 + (i + 0.5) * stairDz;
      const treadMat = i < 4 ? matStairLt : matStairDk;
      const riserMat = i < 4 ? this._m('#8d8f8c', 0.84, 0.03) : matRiser;
      this._box(stairW, stairDy, Math.abs(stairDz) + 0.04, riserMat, stairCx, syTop - stairDy * 0.5, sz);
      this._box(stairW, 0.045, Math.abs(stairDz) + 0.06, treadMat, stairCx, syTop - 0.015, sz);
    }
    // Solid stair underside wedge slab so no gaps show from sides
    const stairLen = Math.hypot(stairZ1 - stairZ0, by - ay);
    const stairPitch = Math.atan2(by - ay, Math.abs(stairZ1 - stairZ0));
    this._box(
      stairW,
      0.65,
      stairLen,
      matRiser,
      stairCx,
      0.5 * (ay + by) - 0.42,
      0.5 * (stairZ0 + stairZ1),
      stairPitch,
      0,
      0,
    );

    // Brushed stainless handrails on both sides + central double dividing rail
    for (const rx of [-10.02, -7.45, -4.88]) {
      this._cyl(
        0.035,
        0.035,
        stairLen + 0.4,
        8,
        matCol,
        rx,
        0.5 * (ay + by) + 0.92,
        0.5 * (stairZ0 + stairZ1),
        stairPitch + Math.PI / 2,
        0,
        0,
      );
      for (const t of [0.0, 0.25, 0.5, 0.75, 1.0]) {
        const px = rx;
        const pz = THREE.MathUtils.lerp(stairZ0, stairZ1, t);
        const py = THREE.MathUtils.lerp(ay, by, t);
        this._cyl(0.024, 0.024, 0.92, 8, matCol, px, py + 0.46, pz);
      }
    }

    // 5. Left-Side Escalator (2.00m wide, x=[-12.35, -10.35], t05524)
    const escCx = -11.35;
    this._box(
      0.28,
      0.98,
      stairLen + 0.9,
      matEscCase,
      -12.22,
      0.5 * (ay + by) + 0.42,
      0.5 * (stairZ0 + stairZ1),
      stairPitch,
      0,
      0,
    );
    this._box(
      0.28,
      0.98,
      stairLen + 0.9,
      matEscCase,
      -10.48,
      0.5 * (ay + by) + 0.42,
      0.5 * (stairZ0 + stairZ1),
      stairPitch,
      0,
      0,
    );
    this._box(
      0.22,
      0.06,
      stairLen + 1.0,
      matEscDeck,
      -12.22,
      0.5 * (ay + by) + 0.88,
      0.5 * (stairZ0 + stairZ1),
      stairPitch,
      0,
      0,
    );
    this._box(
      0.22,
      0.06,
      stairLen + 1.0,
      matEscDeck,
      -10.48,
      0.5 * (ay + by) + 0.88,
      0.5 * (stairZ0 + stairZ1),
      stairPitch,
      0,
      0,
    );
    // Moving black rubber handrails
    this._cyl(
      0.048,
      0.048,
      stairLen + 0.9,
      10,
      matRubber,
      -12.22,
      0.5 * (ay + by) + 0.98,
      0.5 * (stairZ0 + stairZ1),
      stairPitch + Math.PI / 2,
      0,
      0,
    );
    this._cyl(
      0.048,
      0.048,
      stairLen + 0.9,
      10,
      matRubber,
      -10.48,
      0.5 * (ay + by) + 0.98,
      0.5 * (stairZ0 + stairZ1),
      stairPitch + Math.PI / 2,
      0,
      0,
    );
    // Rounded escalator entry noses
    this._cyl(0.46, 0.46, 0.28, 12, matEscCase, -12.22, ay + 0.46, stairZ0 + 0.45, 0, 0, Math.PI / 2);
    this._cyl(0.46, 0.46, 0.28, 12, matEscCase, -10.48, ay + 0.46, stairZ0 + 0.45, 0, 0, Math.PI / 2);
    // Escalator ribbed dark-metal slope deck
    this._box(
      1.48,
      0.28,
      stairLen + 0.3,
      matRiser,
      escCx,
      0.5 * (ay + by) + 0.06,
      0.5 * (stairZ0 + stairZ1),
      stairPitch,
      0,
      0,
    );
    // Pair of brushed steel U-bar safety bollards guarding escalator base (t05524)
    for (const bx of [-12.25, -10.45]) {
      this._cyl(0.045, 0.045, 0.88, 10, matCol, bx, ay + 0.44, -19.55);
    }
    this._cyl(0.045, 0.045, 0.88, 10, matCol, -12.9, ay + 0.44, -19.55);
    this._box(0.66, 0.06, 0.06, matCol, -12.575, ay + 0.84, -19.55);

    // 6. Side cylindrical columns + full-height blue-grey glass curtain walls
    const colZs = [-19.4, -22.6, -25.8, -29.0, -32.2];
    for (const cz of colZs) {
      this._cyl(0.17, 0.17, 5.05, 12, matCol, -12.95, ay + 2.525, cz);
      this._cyl(0.17, 0.17, 5.05, 12, matCol, -4.55, ay + 2.525, cz);
    }
    // Side glazing bays (3 horizontal tiers × 4 vertical bays)
    for (const gx of [-12.88, -4.62]) {
      this._box(0.05, 4.9, 12.2, this.matGlass, gx, ay + 2.45, -26.0);
      for (const my of [1.85, 3.35, 4.85]) {
        this._box(0.1, 0.09, 12.4, matMullion, gx, ay + my, -26.0);
      }
      for (const mz of [-22.6, -25.8, -29.0]) {
        this._box(0.1, 4.95, 0.09, matMullion, gx, ay + 2.48, mz);
      }
    }
  }

  // =========================================================================
  // 3. Elevated Bridge Concourse, JR Hall, Tobu Spur & Sawtooth Platforms
  // =========================================================================

  _buildBridgeConcourseAndPlatforms() {
    const by = this.bridgeFloorY;
    const ny = this.northExitY;
    const matWall = this._m('#eceee9', 0.72, 0.04);
    const matRoof = this._m('#c9cfd5', 0.36, 0.34);
    const matTrim = this._m('#8d959d', 0.42, 0.32);
    const matDark = this._m('#3e4348', 0.58, 0.4);
    const matPlatform = this._m('#a4a6a3', 0.85, 0.03);
    const matTactile = this._m('#e2b622', 0.74, 0.02);

    // North-south elevated free-passage corridor (x=[-16.31, -7.17], z=[-102.5, -31.8])
    // Gently rises from bridgeFloorY (5.60) at south stair landing to northExitY (~7.88) at North Exit grade
    const zS = -31.8;
    const zN = -102.5;
    const len = Math.abs(zN - zS);
    const midZ = 0.5 * (zS + zN);
    const midFloorY = 0.5 * (by + ny);
    const slopeAngle = Math.atan2(ny - by, len);
    const wallH = 4.6;

    // Floor slab + walls + barrel roof
    this._box(9.14, 0.58, len, matWall, -11.74, midFloorY - 0.29, midZ, slopeAngle, 0, 0);
    this._box(0.45, wallH, len, matWall, -16.08, midFloorY + wallH * 0.5, midZ, slopeAngle, 0, 0);
    this._box(0.45, wallH, len, matWall, -7.4, midFloorY + wallH * 0.5, midZ, slopeAngle, 0, 0);
    // West wall glass brise-soleil + aluminum louver awnings (t05522)
    this._box(0.08, 2.75, len - 6.0, this.matGlass, -16.32, midFloorY + 2.35, midZ, slopeAngle, 0, 0);
    this._box(0.85, 0.14, len - 6.0, matRoof, -16.65, midFloorY + 3.65, midZ, slopeAngle, 0, 0);
    for (let z = -38; z >= -98; z -= 4.2) {
      const t = (zS - z) / len;
      const fy = THREE.MathUtils.lerp(by, ny, t);
      this._box(0.14, 3.65, 0.14, matTrim, -16.32, fy + 1.82, z, 0, 0, 0, true);
      // East wall matching vertical pilaster seams + upper window bay accents
      this._box(0.1, wallH - 0.12, 0.12, matTrim, -7.14, fy + wallH * 0.5, z, 0, 0, 0, true);
      if (z <= -42 && z >= -90) {
        this._box(0.08, 1.35, 3.2, matDark, -7.15, fy + 2.75, z - 2.1, slopeAngle, 0, 0, true);
        this._box(0.05, 1.21, 3.04, this.matGlass, -7.11, fy + 2.75, z - 2.1, slopeAngle, 0, 0, true);
        this._box(0.1, 1.28, 0.08, matRoof, -7.1, fy + 2.75, z - 2.1, 0, 0, 0, true);
      }
    }
    // East wall continuous horizontal aluminum spandrel seam band
    this._box(0.08, 0.16, len, matTrim, -7.14, midFloorY + 1.88, midZ, slopeAngle, 0, 0, true);
    this._box(0.08, 0.14, len, matTrim, -7.14, midFloorY + 3.56, midZ, slopeAngle, 0, 0, true);
    // Shallow curved barrel-vault roof over bridge corridor, pitched cleanly to match floor slope
    const corrRoof = this._barrelVaultZ(-4.86, 4.86, -0.5 * len - 0.8, 0.5 * len, 0, 0.95, 0.26, matRoof, 14);
    corrRoof.position.set(-11.74, midFloorY + wallH, midZ);
    corrRoof.rotation.x = slopeAngle;

    // Concrete bridge piers flanking tracks (clear of track centerline z=-58)
    for (const pz of [-40.0, -47.5, -67.5, -78.5, -90.0]) {
      const t = (zS - pz) / len;
      const fy = THREE.MathUtils.lerp(by, ny, t);
      const gy = this.terrain.getHeightAt(-11.74, pz);
      const ph = Math.max(1.0, fy - gy);
      this._box(0.95, ph, 0.95, matTrim, -15.4, gy + ph * 0.5, pz);
      this._box(0.95, ph, 0.95, matTrim, -8.1, gy + ph * 0.5, pz);
    }

    // JR Elevated Hall (x=[-6.21, 18.21], z=[-82.90, -41.65])
    const jrW = 24.42;
    const jrD = 41.25;
    const jrCx = 6.0;
    const jrCz = -62.27;
    const jrH = 5.8;
    const matJrWinBack = this._mEmissive('#2c3d4b', '#ffebb8', 0.04, 0.42, 0.28, 0.18);
    this._box(jrW, jrH, jrD, matWall, jrCx, by + jrH * 0.5, jrCz);
    this._box(jrW + 0.6, 0.34, jrD + 0.6, this._m('#d4d8da', 0.48, 0.45), jrCx, by + jrH + 0.17, jrCz);
    // Subtle dark aluminum horizontal fascia & panel seam bands around all 4 JR hall facades
    for (const sy of [1.45, 3.85, 5.45]) {
      this._box(jrW + 0.1, 0.09, jrD + 0.1, matTrim, jrCx, by + sy, jrCz, 0, 0, 0, true);
    }
    // South & North framed clerestory ribbon windows with mullions (t05504)
    for (const [wz, sgn] of [
      [-41.62, 1],
      [-82.92, -1],
    ]) {
      this._box(19.6, 1.48, 0.12, matJrWinBack, jrCx, by + 4.62, wz, 0, 0, 0, true);
      this._box(19.8, 0.1, 0.18, matTrim, jrCx, by + 5.38, wz + sgn * 0.02, 0, 0, 0, true);
      this._box(19.8, 0.1, 0.18, matTrim, jrCx, by + 3.86, wz + sgn * 0.02, 0, 0, 0, true);
      for (let mx = -3.8; mx <= 15.8; mx += 2.45) {
        this._box(0.09, 1.56, 0.18, matRoof, mx, by + 4.62, wz + sgn * 0.03, 0, 0, 0, true);
      }
      // Lower louvered mechanical vent bays
      for (const vx of [-2.2, 12.6]) {
        this._box(3.2, 1.15, 0.1, matDark, vx, by + 2.35, wz, 0, 0, 0, true);
        for (let ly = -0.42; ly <= 0.42; ly += 0.21) {
          this._box(3.05, 0.05, 0.14, matTrim, vx, by + 2.35 + ly, wz + sgn * 0.03, 0, 0, 0, true);
        }
      }
    }
    // East & West flank vertical seams, framed ribbon windows & side service door
    for (const [wx, sgn] of [
      [18.24, 1],
      [-6.24, -1],
    ]) {
      this._box(0.12, 1.42, 30.0, matJrWinBack, wx, by + 4.62, jrCz, 0, 0, 0, true);
      for (let mz = -77.0; mz <= -47.0; mz += 3.0) {
        this._box(0.18, 1.52, 0.09, matRoof, wx + sgn * 0.03, by + 4.62, mz, 0, 0, 0, true);
      }
      for (const vz of [-48.5, -75.5]) {
        this._box(0.1, 1.25, 2.8, matDark, wx, by + 2.42, vz, 0, 0, 0, true);
        for (let ly = -0.45; ly <= 0.45; ly += 0.22) {
          this._box(0.14, 0.05, 2.66, matTrim, wx + sgn * 0.03, by + 2.42 + ly, vz, 0, 0, 0, true);
        }
      }
    }
    // West flank service entrance door + small overhang hood
    this._box(0.16, 2.25, 1.2, matDark, -6.24, by + 1.12, -55.0, 0, 0, 0, true);
    this._box(0.12, 2.12, 1.04, matRoof, -6.28, by + 1.1, -55.0, 0, 0, 0, true);
    this._box(0.72, 0.08, 1.55, matTrim, -6.55, by + 2.32, -55.0, 0, 0, 0, true);
    // Central skylight grid atop JR hall roof + compact rooftop HVAC units
    this._box(11.0, 0.42, 8.5, matTrim, 3.0, by + jrH + 0.5, -58.0);
    this._box(10.2, 0.12, 7.7, this.matGlass, 3.0, by + jrH + 0.72, -58.0);
    for (const hx of [-2.8, 12.2]) {
      this._box(2.8, 1.25, 2.2, matTrim, hx, by + jrH + 0.92, -68.5);
      this._box(2.2, 0.72, 0.08, matDark, hx, by + jrH + 0.95, -67.38, 0, 0, 0, true);
      this._cyl(0.45, 0.45, 0.14, 10, matDark, hx, by + jrH + 1.58, -68.5);
    }
    // Iconic south-facing JR 佐野駅 sign visible in gap between South Exit & Palport (t05501, t05504, t05524)
    this._box(
      6.6,
      1.44,
      0.16,
      this._signMat(makeJrStationSignCanvas(512, 112), '#f4f6f3'),
      -1.8,
      by + 2.65,
      -41.55,
    );
    // Support piers under JR hall clear of rail corridor
    for (const px of [-4.5, 4.0, 12.5, 17.0]) {
      for (const pz of [-43.0, -78.5]) {
        const gy = this.terrain.getHeightAt(px, pz);
        const ph = Math.max(1.0, by - gy);
        this._box(0.85, ph, 0.85, matTrim, px, gy + ph * 0.5, pz);
      }
    }

    // Tobu transfer spur east of north bridge (t05516)
    this._box(16.0, 3.8, 9.2, this._m('#dde3e8', 0.68, 0.1), 2.0, ny - 1.2, -98.0);
    // Roof coping, horizontal panel seam & south/north framed clerestory windows + east louver vent
    this._box(16.36, 0.2, 9.56, matTrim, 2.0, ny + 0.76, -98.0);
    this._box(16.08, 0.08, 9.28, matTrim, 2.0, ny - 1.65, -98.0, 0, 0, 0, true);
    for (const [wz, sgn] of [
      [-93.38, 1],
      [-102.62, -1],
    ]) {
      this._box(6.4, 1.05, 0.1, matJrWinBack, -1.8, ny - 0.15, wz, 0, 0, 0, true);
      for (let mx = -4.2; mx <= 0.6; mx += 1.6) {
        this._box(0.08, 1.12, 0.15, matRoof, mx, ny - 0.15, wz + sgn * 0.02, 0, 0, 0, true);
      }
    }
    this._box(0.1, 1.15, 2.6, matDark, 10.02, ny - 0.55, -98.0, 0, 0, 0, true);
    for (let ly = -0.38; ly <= 0.38; ly += 0.19) {
      this._box(0.14, 0.04, 2.48, matTrim, 10.04, ny - 0.55 + ly, -98.0, 0, 0, 0, true);
    }
    this._box(
      5.8,
      1.18,
      0.16,
      this._signMat(makeTobuStationSignCanvas(512, 104), '#dde3e8'),
      3.5,
      ny - 0.1,
      -93.35,
    );

    // Sawtooth / folded-plate JR Ryomo Line platform canopies (t05503, t05509, t05510, t05519)
    const railY = this.terrain.getHeightAt(-30.0, -50.5);
    const platY = railY + 1.12;
    // West platform deck & folded-plate sawtooth canopy
    this._box(66.0, 1.12, 7.6, matPlatform, -47.5, railY + 0.56, -50.6);
    this._box(66.0, 0.03, 0.34, matTactile, -47.5, platY + 0.02, -47.2);
    this._box(66.0, 0.03, 0.34, matTactile, -47.5, platY + 0.02, -54.0);
    // Canopy main fascia + corrugated sawtooth ridge triangles (visible clearly in t05503 & t05510!)
    const canY = platY + 3.25;
    this._box(66.0, 0.24, 6.2, matTrim, -47.5, canY, -50.6);
    for (let x = -78; x <= -17; x += 2.2) {
      this._box(1.15, 0.22, 6.1, matRoof, x - 0.52, canY + 0.22, -50.6, 0, 0, 0.36);
      this._box(1.15, 0.22, 6.1, matRoof, x + 0.52, canY + 0.22, -50.6, 0, 0, -0.36);
    }
    for (let x = -75; x <= -18; x += 9.5) {
      this._cyl(0.14, 0.14, 3.25, 8, matDark, x, platY + 1.625, -50.6);
    }

    // East platform canopy
    this._box(56.0, 0.24, 6.2, matTrim, 38.0, canY, -74.5);
    for (let x = 12; x <= 64; x += 2.8) {
      this._box(1.45, 0.22, 6.1, matRoof, x - 0.65, canY + 0.22, -74.5, 0, 0, 0.32);
      this._box(1.45, 0.22, 6.1, matRoof, x + 0.65, canY + 0.22, -74.5, 0, 0, -0.32);
    }
  }

  // =========================================================================
  // 4. North Exit — 佐野駅自由通路 城山公園口 (_JR_20260314-P1080989.jpg)
  // =========================================================================

  _buildSanoStationNorthExit() {
    const cx = -12.7;
    const zFace = -107.96;
    const ny = this.northExitY;

    // Bright brushed silver-grey anodized aluminum (VC|A bucket)
    const matRoof = this._m('#b8c1ca', 0.34, 0.32);
    const matFascia = this._m('#9099a2', 0.36, 0.34);
    const matSoffit = this._m('#aeb7c0', 0.38, 0.3);
    const matSilver = this._m('#cdd4dc', 0.3, 0.38);
    const matSteelRail = this._m('#d2d8de', 0.24, 0.68);
    const matMullion = this._m('#eceeee', 0.42, 0.32);
    const matApron = this._m('#ba9480', 0.84, 0.03);
    const matApronLine = this._m('#9a7765', 0.86, 0.02);
    const matFootpath = this._m('#b4b0a8', 0.85, 0.03);
    const matTurf = this._m('#5d7f5c', 0.9, 0.02);
    const matConc = this._m('#a0a4a4', 0.84, 0.03);
    const matTactile = this._m('#e2b622', 0.74, 0.02);
    const matFloorInt = this._m('#cfd2ce', 0.8, 0.03);
    const matStepTread = this._m('#a3a7ab', 0.82, 0.03);
    const matStepNose = this._m('#4f545a', 0.78, 0.05);
    const matIntWall = this._m('#e2e5e2', 0.76, 0.03);
    const matLedStrip = this._mEmissive('#fff8ea', '#ffefc6', 0.4, 1.35, 0.28, 0.0);
    const matBarkCherry = this._m('#4f4944', 0.92, 0.01);
    const matBarkMaple = this._m('#5c413d', 0.9, 0.01);
    const matTwigRed = this._m('#8a4345', 0.86, 0.01);
    const matBud = this._m('#c98e96', 0.86, 0.01);

    // 1. Warm winter-golden/sage grass lawn across North Exit park foreground (x in [-32, 8], z in [-132, -109])
    const lawnSegX = 16;
    const lawnSegZ = 10;
    const lawnW = 40.0;
    const lawnD = 23.0;
    const lawnX0 = -32.0;
    const lawnZ0 = -132.0;
    const lawnGeom = new THREE.PlaneGeometry(lawnW, lawnD, lawnSegX, lawnSegZ);
    lawnGeom.rotateX(-Math.PI / 2);
    const lPos = lawnGeom.attributes.position;
    for (let i = 0; i < lPos.count; i++) {
      const wx = lawnX0 + (lPos.getX(i) + lawnW * 0.5);
      const wz = lawnZ0 + (lPos.getZ(i) + lawnD * 0.5);
      lPos.setXYZ(i, wx, this.terrain.getHeightAt(wx, wz) + 0.032, wz);
    }
    lawnGeom.computeVertexNormals();
    const lawnMesh = new THREE.Mesh(lawnGeom, this._decalMat(makeNorthParkLawnCanvas(512, 384), '#b7a780'));
    lawnMesh.userData.noShadowCast = true;
    this.group.add(lawnMesh);

    // Brick-paver path apron opening AT GRADE onto Shiroyama Park
    this._box(15.2, 0.38, 9.6, matApron, cx, ny - 0.145, zFace - 4.5, 0, 0, 0, true);
    for (let pz = zFace - 8.6; pz <= zFace - 0.8; pz += 1.3) {
      this._box(15.0, 0.012, 0.09, matApronLine, cx, ny + 0.048, pz, 0, 0, 0, true);
    }
    // Curving west concrete/flagstone park footpath leading across grass slope
    for (let i = 0; i < 6; i++) {
      const px = cx - 8.2 - i * 1.9;
      const pz = zFace - 5.8 - i * 1.15;
      const py = this.terrain.getHeightAt(px, pz) + 0.046;
      this._box(2.35, 0.04, 1.85, matFootpath, px, py, pz, 0, 0.42, 0, true);
    }
    // Green ribbed artificial turf mat runner extending straight north onto Sannomaru lawn
    this._box(2.9, 0.03, 12.2, matTurf, cx, ny + 0.052, zFace - 10.8, 0, 0, 0, true);
    // Yellow tactile paving strip across left/east entry edge turning west into concourse
    this._box(0.38, 0.02, 5.2, matTactile, cx + 3.2, ny + 0.052, zFace - 1.2, 0, 0, 0, true);
    this._box(7.8, 0.02, 0.38, matTactile, cx, ny + 0.052, zFace + 0.9, 0, 0, 0, true);

    // 2. Clean curved bright silver-grey barrel-arch canopy (0.22m shell, NO vertical side flaps!)
    this._barrelVaultZ(cx - 5.3, cx + 5.3, zFace - 4.3, zFace + 0.3, ny + 2.95, ny + 4.22, 0.22, matRoof, 24);
    // Subtle standing-seam ribs running N-S across arch curve
    for (let i = 1; i <= 9; i++) {
      const t = i / 10;
      const rx = cx - 5.3 + t * 10.6;
      const ry = ny + 2.95 + Math.sin(t * Math.PI) * 1.27 + 0.025;
      this._box(0.045, 0.05, 4.56, matFascia, rx, ry, zFace - 2.0);
    }

    // 3. Clean upper flat-edged mono-slope pavilion roof (bright silver aluminum, NO protruding dark beam!)
    // Rises gently east (+X, left in Shot 7) matching _JR_20260314-P1080989.jpg
    this._wingRoofZ(
      cx - 5.4,
      cx + 5.4,
      zFace - 0.85,
      zFace + 7.4,
      ny + 4.42,
      ny + 5.26,
      0.0,
      0.28,
      matRoof,
      8,
    );
    const monoSlope = Math.atan2(5.26 - 4.42, 10.8);
    this._box(10.82, 0.08, 8.2, matSoffit, cx, ny + 4.52, zFace + 3.28, 0, 0, monoSlope);

    // 4. Overhead White Signboard mounted cleanly atop front arch edge on twin slender struts
    this._box(5.4, 0.82, 0.14, matFascia, cx, ny + 4.68, zFace - 3.6);
    const nSign = this._box(
      5.3,
      0.74,
      0.04,
      this._signMat(makeFreedomPassageSignCanvas('城山公園口', 768, 112), '#f2f4f5'),
      cx,
      ny + 4.68,
      zFace - 3.68,
    );
    nSign.rotation.y = Math.PI;
    for (const dx of [-1.95, 1.95]) {
      this._cyl(0.032, 0.032, 0.82, 8, matSilver, cx + dx, ny + 4.18, zFace - 3.55);
    }

    // 5. Vestibule glass curtain wall, white mullions, twin cylindrical corner columns (#cdd4dc)
    for (const dx of [-4.45, 4.45]) {
      const colTop = dx > 0 ? 4.94 : 4.24;
      this._cyl(0.115, 0.115, colTop, 12, matSilver, cx + dx, ny + colTop * 0.5, zFace - 0.78);
      this._cyl(0.115, 0.115, colTop, 12, matSilver, cx + dx, ny + colTop * 0.5, zFace + 0.08);
      this._cyl(0.11, 0.11, 3.05, 12, matSilver, cx + dx, ny + 1.525, zFace - 3.5);
    }
    // Side glass & vertical mullions meeting mono-slope roof cleanly
    for (const sx of [cx - 4.3, cx + 4.3]) {
      const sideH = sx > cx ? 4.9 : 4.24;
      this._box(0.05, sideH, 6.2, this.matGlass, sx, ny + sideH * 0.5, zFace + 2.4);
      for (let z = zFace - 0.4; z <= zFace + 5.2; z += 1.05) {
        this._box(0.09, sideH + 0.04, 0.08, matMullion, sx, ny + sideH * 0.5, z);
      }
    }
    // Open-centered back/south frame: glazed flanking bays + bright metallic upper louver vents
    for (const bx of [cx - 3.45, cx + 3.45]) {
      this._box(1.75, 2.95, 0.05, this.matGlass, bx, ny + 1.48, zFace + 5.4);
    }
    for (const mx of [cx - 4.3, cx - 2.6, cx + 2.6, cx + 4.3]) {
      this._box(0.09, 3.05, 0.09, matMullion, mx, ny + 1.52, zFace + 5.4);
    }
    for (let ly = ny + 3.12; ly <= ny + 4.1; ly += 0.18) {
      this._box(8.6, 0.075, 0.11, matSilver, cx, ly, zFace + 5.38);
    }

    // 6. Visible bright interior floor, ascending concourse stairs/ramp & stainless handrails
    this._box(8.6, 0.12, 6.8, matFloorInt, cx, ny + 0.02, zFace + 2.6, 0, 0, 0, true);
    // Bright interior ceiling soffit LED strip lights so enclosure reads open & inviting
    this._box(3.4, 0.06, 0.22, matLedStrip, cx, ny + 4.26, zFace + 1.6);
    this._box(3.4, 0.06, 0.22, matLedStrip, cx, ny + 4.26, zFace + 3.8);
    // Interior pale side wainscoting panels flanking central ramp/stairway
    this._box(0.28, 1.05, 5.8, matIntWall, cx - 4.15, ny + 0.54, zFace + 2.7);
    this._box(0.28, 1.05, 5.8, matIntWall, cx + 4.15, ny + 0.54, zFace + 2.7);
    // Central ascending concourse stairway (8 visible crisp stepped treads rising gently into passage) + side ramp
    const intSteps = 8;
    const stairZ0 = zFace + 2.1;
    const stairZ1 = zFace + 6.9;
    const stairDz = (stairZ1 - stairZ0) / intSteps;
    const stairRise = 0.96;
    const stairDy = stairRise / intSteps;
    for (let i = 0; i < intSteps; i++) {
      const sy = ny + (i + 1) * stairDy;
      const sz = stairZ0 + (i + 0.5) * stairDz;
      this._box(3.3, stairDy, stairDz + 0.04, matStepTread, cx - 0.85, sy - stairDy * 0.5, sz);
      this._box(3.3, 0.028, 0.08, matStepNose, cx - 0.85, sy - 0.008, sz - stairDz * 0.44);
    }
    // Accessible sloping ramp beside stairs with subtle dark nosing curb
    const rampLen = Math.hypot(stairZ1 - stairZ0, stairRise);
    const rampPitch = Math.atan2(stairRise, stairZ1 - stairZ0);
    this._box(
      1.7,
      0.16,
      rampLen,
      matStepTread,
      cx + 1.85,
      ny + stairRise * 0.5,
      0.5 * (stairZ0 + stairZ1),
      -rampPitch,
      0,
      0,
    );
    // Bright stainless tubular double handrails (outer side rails + stair/ramp center dividers)
    for (const rx of [cx - 3.95, cx + 3.95]) {
      this._cyl(0.03, 0.03, 6.2, 8, matSteelRail, rx, ny + 0.94, zFace + 1.8, Math.PI / 2, 0, 0);
      this._cyl(0.03, 0.03, 6.2, 8, matSteelRail, rx, ny + 0.72, zFace + 1.8, Math.PI / 2, 0, 0);
    }
    for (const rx of [cx - 2.52, cx + 0.82, cx + 2.72]) {
      this._cyl(
        0.032,
        0.032,
        rampLen + 0.3,
        8,
        matSteelRail,
        rx,
        ny + stairRise * 0.5 + 0.92,
        0.5 * (stairZ0 + stairZ1),
        Math.PI / 2 - rampPitch,
        0,
        0,
      );
      this._cyl(
        0.028,
        0.028,
        rampLen + 0.3,
        8,
        matSteelRail,
        rx,
        ny + stairRise * 0.5 + 0.68,
        0.5 * (stairZ0 + stairZ1),
        Math.PI / 2 - rampPitch,
        0,
        0,
      );
      for (const t of [0.0, 0.5, 1.0]) {
        const pz = THREE.MathUtils.lerp(stairZ0, stairZ1, t);
        const py = ny + t * stairRise;
        this._cyl(0.024, 0.024, 0.92, 8, matSteelRail, rx, py + 0.46, pz);
      }
    }

    // Hanging orange interior directional sign ('南口方面 ↑ / 東武線 / JR線')
    const intSign = this._box(
      2.6,
      0.56,
      0.04,
      this._signMat(makeNorthInteriorSignCanvas(384, 84), '#eceee9'),
      cx,
      ny + 2.85,
      zFace + 0.5,
    );
    intSign.rotation.y = Math.PI;

    // Stainless U-bar barrier gate on two tapered grey concrete cone footings (_JR_20260314-P1080989.jpg)
    const gx = cx + 3.15;
    const gz = zFace - 4.1;
    this._cyl(0.18, 0.28, 0.42, 12, matConc, gx - 0.92, ny + 0.21, gz);
    this._cyl(0.18, 0.28, 0.42, 12, matConc, gx + 0.92, ny + 0.21, gz);
    this._cyl(0.045, 0.045, 0.72, 10, matSteelRail, gx - 0.92, ny + 0.72, gz);
    this._cyl(0.045, 0.045, 0.72, 10, matSteelRail, gx + 0.92, ny + 0.72, gz);
    this._cyl(0.045, 0.045, 1.86, 10, matSteelRail, gx, ny + 1.06, gz, 0, 0, Math.PI / 2);

    // 7. North Exit Park Shrubs & Multi-Branched Cherry / Maple Trees (_JR_20260314-P1080989.jpg)
    // Iconic rounded clipped lime-olive shrub mound on west/right side of canopy
    const moundBaseY = this.terrain.getHeightAt(-18.6, -111.6);
    this._foliageBlob(1.45, 0.92, 1.25, '#6e872c', -18.6, moundBaseY + 0.62, -111.6, 1, 1.2, true);
    this._foliageBlob(0.95, 0.7, 0.92, '#5a7325', -19.8, moundBaseY + 0.48, -112.4, 1, 2.5, true);
    this._foliageBlob(0.85, 0.6, 0.8, '#789235', -17.6, moundBaseY + 0.44, -110.8, 1, 3.8, true);
    // Low border shrubs along east/left edge and west park slope
    const northShrubs = [
      [-6.8, -111.2, 1.05, 0.68, 0.95, '#4b6432', 4.1],
      [-5.3, -113.0, 0.85, 0.56, 0.8, '#5a7038', 5.2],
      [-21.8, -114.6, 1.15, 0.74, 1.05, '#5b7230', 6.3],
      [-23.2, -116.0, 0.95, 0.58, 0.88, '#755c34', 7.4],
      [-25.4, -119.2, 1.1, 0.66, 0.96, '#4d6734', 8.5],
    ];
    for (const [sx, sz, rx, ry, rz, col, sd] of northShrubs) {
      const sy = this.terrain.getHeightAt(sx, sz);
      this._foliageBlob(rx, ry, rz, col, sx, sy + ry * 0.62, sz, 1, sd, true);
    }

    // Delicate multi-branched Japanese maple / red-twigged ornamental tree on left/east edge
    const addParkTree = (tx, tz, height, barkMat, twigMat, addBuds = false, seed = 0) => {
      const gy = this.terrain.getHeightAt(tx, tz);
      this._cyl(0.11, 0.19, height * 0.48, 8, barkMat, tx, gy + height * 0.24, tz, 0.04, 0, -0.05);
      const bCount = 5;
      for (let i = 0; i < bCount; i++) {
        const a = (i / bCount) * Math.PI * 2 + seed;
        const tilt = 0.44 + (i % 2) * 0.16;
        const bLen = height * (0.42 + (i % 3) * 0.08);
        const mx = tx + Math.cos(a) * Math.sin(tilt) * bLen * 0.48;
        const mz = tz + Math.sin(a) * Math.sin(tilt) * bLen * 0.48;
        const my = gy + height * 0.44 + Math.cos(tilt) * bLen * 0.45;
        this._cyl(0.036, 0.075, bLen, 6, barkMat, mx, my, mz, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt);
        // Fine secondary twigs fanning upward
        for (let j = -1; j <= 1; j += 2) {
          const sa = a + j * 0.55;
          const st = tilt + 0.22;
          const sLen = bLen * 0.65;
          const tipX = tx + Math.cos(a) * Math.sin(tilt) * bLen * 0.85;
          const tipZ = tz + Math.sin(a) * Math.sin(tilt) * bLen * 0.85;
          const tipY = gy + height * 0.44 + Math.cos(tilt) * bLen * 0.82;
          const sx = tipX + Math.cos(sa) * Math.sin(st) * sLen * 0.45;
          const sz = tipZ + Math.sin(sa) * Math.sin(st) * sLen * 0.45;
          const sy = tipY + Math.cos(st) * sLen * 0.45;
          this._cyl(0.014, 0.03, sLen, 5, twigMat, sx, sy, sz, Math.sin(sa) * st, 0, -Math.cos(sa) * st);
          if (addBuds) {
            const bx = tipX + Math.cos(sa) * Math.sin(st) * sLen * 0.9;
            const bz = tipZ + Math.sin(sa) * Math.sin(st) * sLen * 0.9;
            const by = tipY + Math.cos(st) * sLen * 0.9;
            this._box(0.09, 0.07, 0.09, matBud, bx, by, bz, 0.3, sa, 0.2);
          }
        }
      }
    };
    // Left/east foreground red-twigged ornamental maple (_JR_20260314-P1080989.jpg far left)
    addParkTree(-5.2, -112.4, 3.8, matBarkMaple, matTwigRed, true, 0.3);
    // Right/west slope spreading cherry park trees (_JR_20260314-P1080989.jpg right)
    addParkTree(-23.2, -115.6, 4.9, matBarkCherry, matBarkCherry, false, 1.1);
    addParkTree(-28.4, -121.0, 5.8, matBarkCherry, matBarkCherry, false, 2.4);
    // Backdrop winter deciduous tree peeking behind signboard (clear of station walls)
    addParkTree(-4.6, -104.2, 6.9, matBarkCherry, matBarkCherry, false, 0.7);
  }

  // =========================================================================
  // 5. 佐野駅前交流プラザ『ぱるぽーと』 (3 crisp off-white wings, mint copper roofs)
  // =========================================================================

  _buildPalport() {
    const ay = this.southApronY;
    const matWhite = this._m('#f1f3ef', 0.68, 0.04);
    const matPierWhite = this._m('#f4f6f2', 0.64, 0.05);
    const matSagePanel = this._m('#d3dcd6', 0.6, 0.16);
    const matMullion = this._m('#d8dee4', 0.34, 0.32);
    const matMintRoof = this._m('#74b8a1', 0.4, 0.3);
    const matMintRib = this._m('#56947e', 0.42, 0.32);
    const matMintFascia = this._m('#5f8276', 0.44, 0.3);
    const matCanopy = this._m('#c5ccd2', 0.34, 0.34);
    const matSilver = this._m('#d0d6dc', 0.3, 0.38);
    const matPipe = this._m('#5d646b', 0.48, 0.34);
    const matWinBacking = this._mEmissive('#30414f', '#ffebb8', 0.04, 0.48, 0.28, 0.18);
    const matBlind = this._m('#e5e7e4', 0.8, 0.02);

    // ---- Wing A: West 2F White Grid-Framed Glass Cube (x=[-0.07, 9.00], z=[-38.89, -24.38], h=7.60m) ----
    const aW = 9.07;
    const aD = 14.51;
    const aCx = 4.465;
    const aCz = -31.635;
    const aH = 7.6;
    this._box(aW, aH, aD, matWhite, aCx, ay + aH * 0.5, aCz);
    // Dark sky-reflecting recessed 2F interior glazing backing behind mullions (subtle blinds on inner bay)
    this._box(6.7, 3.6, 0.12, matWinBacking, 3.35, ay + 5.38, -24.42);
    for (let bx = 0.65; bx < 6.0; bx += 1.68) {
      this._box(0.44, 3.1, 0.03, matBlind, bx, ay + 5.35, -24.38);
    }
    // South face crisp 2-bay structural frame: bold off-white column piers + thick 1F/2F & parapet bands (t05504.jpg)
    this._box(6.72, 3.55, 0.06, this.matGlass, 3.35, ay + 5.4, -24.3);
    // Thick white 1F/2F horizontal spandrel fascia band & top parapet band
    this._box(9.28, 0.58, 0.28, matPierWhite, aCx, ay + 3.4, -24.28);
    this._box(9.28, 0.52, 0.28, matPierWhite, aCx, ay + 7.36, -24.28);
    // Bold vertical off-white structural column piers dividing south facade into crisp bays
    for (const gx of [-0.04, 3.36, 6.74, 8.98]) {
      this._box(0.32, 7.62, 0.28, matPierWhite, gx, ay + 3.81, -24.27);
    }
    // Crisp 2x2 thin silver-white sub-mullions inside each main structural bay
    for (const mx of [1.66, 5.05]) {
      this._box(0.08, 3.58, 0.12, matMullion, mx, ay + 5.4, -24.28);
    }
    this._box(6.8, 0.09, 0.12, matMullion, 3.35, ay + 5.4, -24.28);

    // West face glass curtain wall with matching bold white piers, thick spandrel band & 2x2 panes per bay (t05504, t05524)
    this._box(0.12, 3.6, 10.6, matWinBacking, -0.08, ay + 5.38, -29.6);
    this._box(0.06, 3.55, 10.6, this.matGlass, -0.1, ay + 5.4, -29.6);
    this._box(0.28, 0.58, 14.7, matPierWhite, -0.12, ay + 3.4, aCz);
    this._box(0.28, 0.52, 14.7, matPierWhite, -0.12, ay + 7.36, aCz);
    // Bold structural piers (3 bays along west face)
    for (const gz of [-24.3, -27.84, -31.38, -34.92]) {
      this._box(0.28, 7.62, 0.3, matPierWhite, -0.12, ay + 3.81, gz);
    }
    // Thin 2x2 silver-white sub-mullions per west bay
    for (const gz of [-26.07, -29.61, -33.15]) {
      this._box(0.12, 3.58, 0.08, matMullion, -0.12, ay + 5.4, gz);
    }
    this._box(0.12, 0.09, 10.65, matMullion, -0.12, ay + 5.4, -29.6);

    // Vertical silver-sage metallic panel bay on SW corner
    this._box(0.08, 7.5, 3.9, matSagePanel, -0.11, ay + 3.75, -36.9);
    // Right-side twin dark-tinted windows beside Koshien banner (t05505)
    for (const wy of [2.1, 4.45, 6.15]) {
      this._box(1.56, 1.38, 0.08, matWinBacking, 7.86, ay + wy, -24.34);
      this._box(1.66, 1.46, 0.04, matMullion, 7.86, ay + wy, -24.37);
    }

    // White tubular steel rooftop safety pipe railing (h=1.15m)
    const railY = ay + aH;
    this._box(9.05, 0.055, 0.055, matMullion, aCx, railY + 1.15, -24.42);
    this._box(9.05, 0.045, 0.045, matMullion, aCx, railY + 0.12, -24.42);
    for (let x = 0.05; x <= 8.95; x += 0.28) {
      this._cyl(0.016, 0.016, 1.1, 6, matMullion, x, railY + 0.58, -24.42);
    }
    this._box(0.055, 0.055, 14.4, matMullion, -0.02, railY + 1.15, aCz);
    for (let z = -24.5; z >= -38.8; z -= 0.42) {
      this._cyl(0.016, 0.016, 1.1, 6, matMullion, -0.02, railY + 0.58, z);
    }

    // 1F Flat Silver-White Colonnade Canopy (walkable underneath!)
    this._box(10.65, 0.24, 3.0, matCanopy, 3.72, ay + 3.22, -23.1);
    for (const px of [-1.45, 1.25, 4.1, 6.85]) {
      this._cyl(0.09, 0.09, 3.12, 10, matSilver, px, ay + 1.56, -21.9);
    }
    // Curved west side acrylic door overhang visible on right side of t05524
    this._barrelVaultZ(-1.9, -0.02, -26.5, -22.2, ay + 2.85, ay + 3.3, 0.06, this.matCanopyPoly, 12);
    // 1F recessed automatic double glass entrance door w/ aluminum frame & mullions (t05505)
    this._box(3.0, 2.38, 0.1, this.matGlass, 3.25, ay + 1.19, -24.34);
    this._box(3.16, 0.12, 0.14, matMullion, 3.25, ay + 2.4, -24.32);
    for (const dx of [-1.5, -0.75, 0.0, 0.75, 1.5]) {
      this._box(0.08, 2.4, 0.12, matMullion, 3.25 + dx, ay + 1.2, -24.31);
    }
    this._box(3.08, 0.08, 0.12, matMullion, 3.25, ay + 1.05, -24.31);
    // Wing A north/rear facade framed windows & panel seams (prevents blank rear box)
    for (const sy of [3.4, 5.45, 7.36]) {
      this._box(aW + 0.06, 0.1, 0.08, matPierWhite, aCx, ay + sy, -38.91, 0, 0, 0, true);
    }
    for (const wx of [1.8, 4.5, 7.2]) {
      this._box(1.65, 1.35, 0.08, matWinBacking, wx, ay + 5.25, -38.91, 0, 0, 0, true);
      this._box(1.78, 1.46, 0.04, matMullion, wx, ay + 5.25, -38.94, 0, 0, 0, true);
      this._box(0.07, 1.38, 0.12, matMullion, wx, ay + 5.25, -38.94, 0, 0, 0, true);
    }

    // Vertical Grey `ぱるぽーと` Totem Sign (t05504, t05509)
    this._box(0.58, 2.85, 0.22, this._m('#9aa1a6', 0.56, 0.24), 2.25, ay + 1.425, -21.25);
    this._box(
      0.54,
      2.65,
      0.03,
      this._signMat(makePalportTotemCanvas(128, 512), '#9aa1a6'),
      2.25,
      ay + 1.44,
      -21.12,
    );
    const backTotem = this._box(
      0.54,
      2.65,
      0.03,
      this._signMat(makePalportTotemCanvas(128, 512), '#9aa1a6'),
      2.25,
      ay + 1.44,
      -21.38,
    );
    backTotem.rotation.y = Math.PI;

    // Iconic Vertical Red/Black `祝 甲子園出場 佐野日大` Hanging Banner (t05501, t05504, t05505, t05507)
    this._box(
      0.92,
      3.8,
      0.05,
      this._signMat(makeKoshienBannerCanvas(144, 512), '#f2f3f2'),
      6.45,
      ay + 5.25,
      -24.16,
    );

    // ---- Wing B: Center 3F White Tower w/ Iconic Mint-Green Copper Barrel-Vault Roof ----
    const bW = 7.4;
    const bD = 15.4;
    const bCx = 12.7;
    const bCz = -31.6;
    const bH = 10.2;
    this._box(bW, bH, bD, matWhite, bCx, ay + bH * 0.5, bCz);

    // Iconic barrel-vault patina mint-green copper roof (arches E-W, ridge runs N-S!)
    this._barrelVaultZ(8.15, 17.25, -40.15, -23.05, ay + bH, ay + 11.95, 0.24, matMintRoof, 24);
    this._barrelVaultZ(8.12, 17.28, -23.12, -22.98, ay + bH - 0.04, ay + 11.97, 0.3, matMintFascia, 22);
    // Standing-seam patina ribs running N-S over arch
    for (let i = 1; i <= 11; i++) {
      const t = i / 12;
      const rx = 8.15 + t * 9.1;
      const ry = ay + bH + Math.sin(t * Math.PI) * 1.75 + 0.03;
      this._box(0.06, 0.07, 17.0, matMintRib, rx, ry, -31.6);
    }
    // White semicircular tympanum gable wall + 3 fan-arranged arched clerestory windows (t05504, t05507)
    const tympShape = new THREE.Shape();
    tympShape.absarc(0, 0, 3.65, 0, Math.PI, false);
    tympShape.closePath();
    const tympGeom = new THREE.ExtrudeGeometry(tympShape, { depth: 0.24, bevelEnabled: false });
    tympGeom.scale(1.0, 1.55 / 3.65, 1.0);
    tympGeom.translate(bCx, ay + bH, -23.95);
    this.group.add(new THREE.Mesh(tympGeom, matWhite));
    for (const [wx, wy, ww, wh] of [
      [-1.55, 0.42, 0.88, 0.72],
      [0.0, 0.65, 1.25, 0.88],
      [1.55, 0.42, 0.88, 0.72],
    ]) {
      this._box(ww, wh, 0.08, matWinBacking, bCx + wx, ay + bH + wy, -23.7);
      this._box(ww + 0.08, wh + 0.08, 0.04, matMullion, bCx + wx, ay + bH + wy, -23.73);
    }

    // Full-height central recessed 3×5 grid window shaft showing interior stair rails (t05505)
    this._box(5.05, 8.85, 0.14, matWinBacking, bCx, ay + 4.95, -23.92);
    // Interior white horizontal stair landing rails visible behind glass
    for (const sy of [2.65, 4.7, 6.65]) {
      this._box(4.8, 0.14, 0.06, matWhite, bCx, ay + sy, -23.86);
    }
    this._box(5.05, 8.85, 0.06, this.matGlass, bCx, ay + 4.95, -23.82);
    for (const gx of [bCx - 2.52, bCx - 0.84, bCx + 0.84, bCx + 2.52]) {
      this._box(0.11, 8.95, 0.14, matMullion, gx, ay + 4.95, -23.8);
    }
    for (const gy of [0.55, 2.35, 4.15, 5.95, 7.75, 9.4]) {
      this._box(5.16, 0.11, 0.14, matMullion, bCx, ay + gy, -23.8);
    }
    // Twin dark grey vertical rainwater downpipes flanking window shaft (t05505)
    for (const dx of [-3.35, 3.35]) {
      this._cyl(0.055, 0.055, 10.1, 8, matPipe, bCx + dx, ay + 5.05, -23.76);
    }
    // Clean horizontal architectural panel reveal lines across Wing B pilasters & north facade
    // (Phantom 3F round wall clock removed per loc_fix_01_station.json — confirmed absent in t05501/t05504/t05505/t05507)
    for (const py of [2.4, 4.8, 7.2, 9.4]) {
      this._box(bW + 0.06, 0.04, 0.04, matSagePanel, bCx, ay + py, -23.89, 0, 0, 0, true);
      this._box(bW + 0.06, 0.04, 0.04, matSagePanel, bCx, ay + py, -39.32, 0, 0, 0, true);
    }
    // North rear facade stair-shaft window strip + louver vent
    this._box(3.8, 7.2, 0.1, matWinBacking, bCx, ay + 5.1, -39.32, 0, 0, 0, true);
    for (const gx of [bCx - 1.9, bCx, bCx + 1.9]) {
      this._box(0.09, 7.3, 0.14, matMullion, gx, ay + 5.1, -39.34, 0, 0, 0, true);
    }
    for (const gy of [2.4, 4.8, 7.2]) {
      this._box(3.92, 0.09, 0.14, matMullion, bCx, ay + gy, -39.34, 0, 0, 0, true);
    }

    // ---- Wing C: East 2F White Wing (ゆめぽけっと, x=[16.40, 24.71], z=[-39.61, -25.10], eaveH=7.10m) ----
    const cW = 8.31;
    const cD = 14.51;
    const cCx = 20.555;
    const cCz = -32.355;
    const cH = 7.1;
    this._box(cW, cH, cD, matWhite, cCx, ay + cH * 0.5, cCz);
    // Horizontal panel reveal bands around south, east & north walls
    for (const py of [3.42, 6.2]) {
      this._box(cW + 0.05, 0.04, 0.04, matSagePanel, cCx, ay + py, -25.08, 0, 0, 0, true);
      this._box(0.04, 0.04, cD + 0.05, matSagePanel, 24.72, ay + py, cCz, 0, 0, 0, true);
      this._box(cW + 0.05, 0.04, 0.04, matSagePanel, cCx, ay + py, -39.62, 0, 0, 0, true);
    }
    // Low gently-curved mint-green patina copper roof overhanging east & south (t05507)
    this._wingRoofZ(16.2, 25.45, -40.25, -24.45, ay + 7.65, ay + 6.95, 0.62, 0.22, matMintRoof, 14);
    this._box(9.28, 0.24, 0.16, matMintFascia, 20.82, ay + 7.28, -24.42, 0, 0, -0.075);
    // 2F south 5-bay horizontal ribbon window w/ colorful ゆめぽけっと decal (t05505)
    this._box(
      7.1,
      1.55,
      0.08,
      this._signMat(makeYumePocketRibbonCanvas(512, 128), '#5e7688'),
      20.6,
      ay + 5.25,
      -25.06,
    );
    this._box(7.24, 0.08, 0.12, matMullion, 20.6, ay + 6.06, -25.04, 0, 0, 0, true);
    this._box(7.24, 0.1, 0.14, matMullion, 20.6, ay + 4.44, -25.03, 0, 0, 0, true);
    // 1F south recessed double glass entrance alcove w/ crisp frame, transom, mullions & vertical door handles (t05505)
    this._box(4.2, 2.55, 0.14, matWinBacking, 22.1, ay + 1.28, -25.06);
    this._box(4.2, 2.55, 0.06, this.matGlass, 22.1, ay + 1.28, -25.0);
    for (const dx of [-2.1, -1.05, 0.0, 1.05, 2.1]) {
      this._box(0.08, 2.58, 0.12, matMullion, 22.1 + dx, ay + 1.29, -24.98, 0, 0, 0, true);
    }
    this._box(4.32, 0.09, 0.14, matMullion, 22.1, ay + 2.56, -24.98, 0, 0, 0, true);
    this._box(4.28, 0.07, 0.12, matMullion, 22.1, ay + 1.98, -24.98, 0, 0, 0, true);
    // Twin vertical brushed stainless door pull handles
    for (const hx of [21.98, 22.22]) {
      this._cyl(0.018, 0.018, 0.56, 6, matSilver, hx, ay + 1.12, -24.92, 0, 0, 0, true);
    }
    // Left twin vertical window w/ aluminum frame & central mullion + verified ORIXレンタカー banner (t05505)
    this._box(2.15, 2.15, 0.08, matWinBacking, 18.2, ay + 1.72, -25.06);
    this._box(2.26, 0.08, 0.12, matMullion, 18.2, ay + 2.81, -25.02, 0, 0, 0, true);
    this._box(2.26, 0.09, 0.13, matMullion, 18.2, ay + 0.63, -25.02, 0, 0, 0, true);
    for (const dx of [-1.09, 0.0, 1.09]) {
      this._box(0.08, 2.22, 0.12, matMullion, 18.2 + dx, ay + 1.72, -25.02, 0, 0, 0, true);
    }
    this._box(
      0.72,
      1.85,
      0.05,
      this._signMat(makeOrixBannerCanvas(128, 320), '#f5f5f2'),
      16.95,
      ay + 1.75,
      -24.94,
    );
    // East wall 2F framed windows w/ mullions & sills + 2 circular exhaust vents under eave + 1F framed side door (t05507)
    for (const wz of [-28.2, -31.8, -35.4]) {
      this._box(0.08, 1.35, 1.65, matWinBacking, 24.72, ay + 5.25, wz);
      this._box(0.12, 1.44, 0.08, matMullion, 24.74, ay + 5.25, wz - 0.84, 0, 0, 0, true);
      this._box(0.12, 1.44, 0.08, matMullion, 24.74, ay + 5.25, wz + 0.84, 0, 0, 0, true);
      this._box(0.12, 1.38, 0.07, matMullion, 24.74, ay + 5.25, wz, 0, 0, 0, true);
      this._box(0.14, 0.08, 1.76, matMullion, 24.75, ay + 5.95, wz, 0, 0, 0, true);
      this._box(0.16, 0.09, 1.8, matMullion, 24.76, ay + 4.55, wz, 0, 0, 0, true);
    }
    for (const vz of [-29.9, -33.7]) {
      this._cyl(0.14, 0.14, 0.08, 12, matPipe, 24.74, ay + 6.42, vz, 0, 0, Math.PI / 2, true);
    }
    this._box(0.08, 2.4, 2.8, matWinBacking, 24.71, ay + 1.2, -28.0);
    this._box(0.06, 2.36, 2.74, this.matGlass, 24.74, ay + 1.2, -28.0);
    for (const dz of [-29.38, -28.0, -26.62]) {
      this._box(0.12, 2.44, 0.09, matMullion, 24.75, ay + 1.22, dz, 0, 0, 0, true);
    }
    this._box(0.14, 0.09, 2.9, matMullion, 24.76, ay + 2.42, -28.0, 0, 0, 0, true);
    // North rear wall framed windows & louver vent on Wing C
    for (const wx of [18.5, 22.0]) {
      this._box(1.75, 1.32, 0.08, matWinBacking, wx, ay + 5.25, -39.62, 0, 0, 0, true);
      this._box(0.08, 1.38, 0.12, matMullion, wx, ay + 5.25, -39.64, 0, 0, 0, true);
      this._box(1.88, 0.09, 0.13, matMullion, wx, ay + 4.56, -39.64, 0, 0, 0, true);
    }
  }

  // =========================================================================
  // 6. Central おしどり Circular Water Fountain (Ø 10.0m at (-8.40, 9.00))
  // =========================================================================

  _buildOshidoriFountain() {
    const cx = this.fountCenter.x;
    const cz = this.fountCenter.z;
    const fy = this.fountPlazaY;

    const matBaseStone = this._m('#c0c4c7', 0.82, 0.03);
    const matPlaqueFace = this._m('#a0a5a9', 0.78, 0.05);
    const matBlackGranite = this._m('#1b2126', 0.16, 0.24);
    const matBottomTile = this._m('#232d30', 0.48, 0.08);
    const matBronze = this._m('#3e594f', 0.34, 0.66);
    const matBird = this._m('#4d6a5d', 0.32, 0.68);
    const matBirdAccent = this._m('#5c7969', 0.3, 0.66);
    const matGrate = this._m('#3f454a', 0.5, 0.38);

    // Outer white-grey textured cylindrical base wall (Ø 10.0m, r=5.00m, h=0.52m, smooth 64 segs)
    this._cyl(5.0, 5.04, 0.52, 64, matBaseStone, cx, fy + 0.26, cz);
    // 6 subtle rectangular maintenance plaques evenly around stone wall (noShadowCast prevents speckles)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.35;
      this._box(
        0.46,
        0.22,
        0.028,
        matPlaqueFace,
        cx + Math.sin(a) * 5.025,
        fy + 0.25,
        cz + Math.cos(a) * 5.025,
        0,
        a,
        0,
        true,
      );
    }

    // Overhanging flat-topped double-stepped black-granite coping ring (64 segs, noShadowCast eliminates wall speckles!)
    // Profile runs counter-clockwise (bottom -> outer top -> inner top -> inner base) so LatheGeometry normals face OUTWARD
    const copingProfile = [
      new THREE.Vector2(4.52, 0.12),
      new THREE.Vector2(4.6, 0.12),
      new THREE.Vector2(4.6, 0.44),
      new THREE.Vector2(4.96, 0.44),
      new THREE.Vector2(4.96, 0.5),
      new THREE.Vector2(5.2, 0.5),
      new THREE.Vector2(5.2, 0.58),
      new THREE.Vector2(5.16, 0.62),
      new THREE.Vector2(4.82, 0.62),
      new THREE.Vector2(4.78, 0.66),
      new THREE.Vector2(4.58, 0.66),
      new THREE.Vector2(4.52, 0.62),
      new THREE.Vector2(4.52, 0.12),
    ];
    const copingGeom = new THREE.LatheGeometry(copingProfile, 64);
    copingGeom.translate(cx, fy, cz);
    const copingMesh = new THREE.Mesh(copingGeom, matBlackGranite);
    copingMesh.userData.noShadowCast = true;
    this.group.add(copingMesh);

    // East overflow spillway cutout + stepped black-granite weir + flush grated trough (t05501 far right)
    this._box(0.95, 0.56, 1.18, matBlackGranite, cx + 5.18, fy + 0.28, cz + 0.35, 0, 0, 0, true);
    this._box(0.76, 0.08, 0.9, matGrate, cx + 5.42, fy + 0.03, cz + 0.35, 0, 0, 0, true);
    const spillWater = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.48, 0.72), this.matSpray);
    spillWater.position.set(cx + 5.38, fy + 0.28, cz + 0.35);
    this.group.add(spillWater);
    this.sprayMeshes.push(spillWater);

    // Dark wet-granite basin floor (#232d30) + translucent deep aqua-teal ripple-normal water surface (#366d72)
    this._cyl(4.58, 4.58, 0.1, 64, matBottomTile, cx, fy + 0.14, cz, 0, 0, 0, true);
    const poolMesh = new THREE.Mesh(new THREE.CylinderGeometry(4.57, 4.57, 0.04, 64), this.matWater);
    poolMesh.position.set(cx, fy + 0.48, cz);
    poolMesh.userData.noShadowCast = true;
    this.group.add(poolMesh);
    this.waterMeshes.push({ mesh: poolMesh, baseY: fy + 0.48 });

    // Central submerged plinth + おしどり plaque (t05503)
    this._cyl(1.65, 1.72, 0.36, 32, matBaseStone, cx, fy + 0.34, cz);
    this._box(
      0.72,
      0.32,
      0.05,
      this._signMat(makeOshidoriPlaqueCanvas(256, 112), '#242c29'),
      cx - 0.15,
      fy + 0.56,
      cz + 1.56,
      -0.25,
      0,
      0,
    );

    // Warm verdigris-bronze umbrella pedestal + 8 flared curved ribbed buttress struts (t05503)
    this._cyl(0.8, 1.08, 1.25, 24, matBronze, cx, fy + 1.12, cz);
    this._cyl(1.88, 0.92, 0.36, 28, matBronze, cx, fy + 1.82, cz);
    this._cyl(1.94, 1.88, 0.16, 28, matBirdAccent, cx, fy + 1.98, cz);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cx + Math.cos(a) * 1.48, fy + 0.48, cz + Math.sin(a) * 1.48),
        new THREE.Vector3(cx + Math.cos(a) * 1.1, fy + 1.16, cz + Math.sin(a) * 1.1),
        new THREE.Vector3(cx + Math.cos(a) * 1.82, fy + 1.92, cz + Math.sin(a) * 1.82),
      ]);
      const rib = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.082, 8, false), matBronze);
      this.group.add(rib);
    }

    // Twin sculpted bronze Mandarin Ducks (おしどり) with head crests & upturned folded wing-sails
    const deckY = fy + 2.06;
    const addMandarinDuck = (dx, dz, yaw, scale, isMale) => {
      const dg = new THREE.Group();
      dg.position.set(dx, deckY, dz);
      dg.rotation.y = yaw;
      dg.scale.setScalar(scale);
      this.group.add(dg);

      const addPart = (geom, mat, px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
        const m = new THREE.Mesh(geom, mat);
        m.position.set(px, py, pz);
        if (rx || ry || rz) m.rotation.set(rx, ry, rz);
        if (sx !== 1 || sy !== 1 || sz !== 1) m.scale.set(sx, sy, sz);
        dg.add(m);
        return m;
      };

      // Sculpted tapered duck torso (full chest -> sleek back -> pointed raised tail)
      const bodyProfile = [
        new THREE.Vector2(0.01, -0.58),
        new THREE.Vector2(0.16, -0.44),
        new THREE.Vector2(0.32, -0.22),
        new THREE.Vector2(0.38, 0.04),
        new THREE.Vector2(0.36, 0.28),
        new THREE.Vector2(0.24, 0.48),
        new THREE.Vector2(0.02, 0.56),
      ];
      const bodyGeom = new THREE.LatheGeometry(bodyProfile, 16);
      bodyGeom.rotateX(Math.PI / 2);
      addPart(bodyGeom, matBird, 0, isMale ? 0.36 : 0.26, 0, -0.14, 0, 0, 0.88, 0.84, 1.05);

      // Graceful curved neck rising out of sculpted breast
      const neckCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, isMale ? 0.42 : 0.3, 0.36),
        new THREE.Vector3(0, isMale ? 0.66 : 0.52, 0.44),
        new THREE.Vector3(0, isMale ? 0.86 : 0.69, 0.38),
      ]);
      addPart(new THREE.TubeGeometry(neckCurve, 10, isMale ? 0.13 : 0.115, 10, false), matBird, 0, 0, 0);

      // Sculpted head + distinct swept-back mandarin crest plume
      const headY = isMale ? 0.9 : 0.72;
      const headZ = 0.39;
      addPart(
        new THREE.SphereGeometry(isMale ? 0.16 : 0.14, 14, 12),
        matBirdAccent,
        0,
        headY,
        headZ,
        0,
        0,
        0,
        0.86,
        0.92,
        1.18,
      );
      // Swept crest plume (longer & prouder on male drake)
      const crestShape = new THREE.Shape();
      crestShape.moveTo(0, 0);
      crestShape.quadraticCurveTo(
        isMale ? -0.22 : -0.12,
        isMale ? 0.12 : 0.06,
        isMale ? -0.36 : -0.2,
        isMale ? -0.02 : -0.04,
      );
      crestShape.quadraticCurveTo(isMale ? -0.18 : -0.1, -0.06, 0, -0.08);
      crestShape.closePath();
      const crestGeom = new THREE.ExtrudeGeometry(crestShape, { depth: 0.07, bevelEnabled: false });
      crestGeom.translate(0, 0, -0.035);
      crestGeom.rotateY(Math.PI / 2);
      addPart(crestGeom, matBirdAccent, 0, headY + 0.06, headZ - 0.06);

      // Crisp tapered bill
      addPart(
        new THREE.ConeGeometry(0.055, 0.22, 8),
        matBirdAccent,
        0,
        headY - 0.02,
        headZ + 0.22,
        Math.PI * 0.54,
        0,
        0,
        0.88,
        1.0,
        0.65,
      );

      // Folded sculpted wing flanks & upturned iconic mandarin sail feathers (ichou wing-sails)
      for (const sgn of [-1, 1]) {
        const wingShape = new THREE.Shape();
        wingShape.moveTo(0.2, 0.0);
        wingShape.quadraticCurveTo(-0.08, -0.1, -0.44, 0.06);
        wingShape.lineTo(-0.34, 0.24);
        wingShape.quadraticCurveTo(-0.02, 0.26, 0.2, 0.12);
        wingShape.closePath();
        const wingGeom = new THREE.ExtrudeGeometry(wingShape, { depth: 0.075, bevelEnabled: false });
        wingGeom.translate(0, 0, -0.0375);
        wingGeom.rotateY(Math.PI / 2);
        addPart(
          wingGeom,
          matBirdAccent,
          sgn * 0.26,
          isMale ? 0.36 : 0.26,
          -0.02,
          0.08,
          sgn * -0.16,
          sgn * 0.14,
        );

        if (isMale) {
          // Proud fan-shaped upturned mandarin wing-sail blade rising from back flanks
          const sailShape = new THREE.Shape();
          sailShape.moveTo(-0.06, 0.0);
          sailShape.quadraticCurveTo(-0.18, 0.26, -0.32, 0.4);
          sailShape.quadraticCurveTo(-0.14, 0.34, 0.04, 0.14);
          sailShape.closePath();
          const sailGeom = new THREE.ExtrudeGeometry(sailShape, { depth: 0.045, bevelEnabled: false });
          sailGeom.translate(0, 0, -0.0225);
          sailGeom.rotateY(Math.PI / 2);
          addPart(sailGeom, matBirdAccent, sgn * 0.16, 0.46, -0.14, 0.06, sgn * -0.22, sgn * -0.12);
        }
      }

      // Upturned fanned tail wedge
      addPart(new THREE.BoxGeometry(0.24, 0.055, 0.3), matBird, 0, isMale ? 0.48 : 0.36, -0.5, -0.62, 0, 0);
      // Legs/feet anchored firmly onto bronze pedestal deck
      if (isMale) {
        addPart(new THREE.CylinderGeometry(0.032, 0.045, 0.24, 8), matBronze, -0.11, 0.12, 0.02);
        addPart(new THREE.CylinderGeometry(0.032, 0.045, 0.24, 8), matBronze, 0.11, 0.12, -0.06);
      }
    };
    addMandarinDuck(cx - 0.5, cz + 0.1, 1.38, 1.06, true);
    addMandarinDuck(cx + 0.52, cz - 0.08, -1.85, 0.94, false);

    // 360° lacy curtain of fine glistening parabolic water jets + subtle mist arcs (t05501, t05503)
    const jetParts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const reach = 3.28 + (i % 3) * 0.14;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cx + Math.cos(a) * 1.88, fy + 1.94, cz + Math.sin(a) * 1.88),
        new THREE.Vector3(
          cx + Math.cos(a) * (2.48 + (i % 2) * 0.1),
          fy + 1.62,
          cz + Math.sin(a) * (2.48 + (i % 2) * 0.1),
        ),
        new THREE.Vector3(cx + Math.cos(a) * (reach - 0.32), fy + 1.04, cz + Math.sin(a) * (reach - 0.32)),
        new THREE.Vector3(cx + Math.cos(a) * reach, fy + 0.46, cz + Math.sin(a) * reach),
      ]);
      const tg = new THREE.TubeGeometry(curve, 12, 0.019, 5, false);
      jetParts.push(tg.index ? tg.toNonIndexed() : tg);

      // Fine secondary mist/droplet arc offset slightly between main jets
      const a2 = a + Math.PI / 16;
      const reach2 = 3.05 + (i % 2) * 0.22;
      const curve2 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cx + Math.cos(a2) * 1.9, fy + 1.92, cz + Math.sin(a2) * 1.9),
        new THREE.Vector3(cx + Math.cos(a2) * 2.4, fy + 1.5, cz + Math.sin(a2) * 2.4),
        new THREE.Vector3(
          cx + Math.cos(a2) * (reach2 - 0.25),
          fy + 0.96,
          cz + Math.sin(a2) * (reach2 - 0.25),
        ),
        new THREE.Vector3(cx + Math.cos(a2) * reach2, fy + 0.47, cz + Math.sin(a2) * reach2),
      ]);
      const tg2 = new THREE.TubeGeometry(curve2, 10, 0.011, 4, false);
      jetParts.push(tg2.index ? tg2.toNonIndexed() : tg2);
    }
    // Thin delicate splash ring right where the 16 parabolic jets touch the aqua-teal pool
    const foam = new THREE.RingGeometry(3.22, 3.35, 48);
    foam.rotateX(-Math.PI / 2);
    foam.translate(cx, fy + 0.492, cz);
    jetParts.push(foam.index ? foam.toNonIndexed() : foam);

    const sprayGeo = mergeGeometries(jetParts, false);
    for (const g of jetParts) g.dispose();
    if (sprayGeo) {
      const sprayMesh = new THREE.Mesh(sprayGeo, this.matSpray);
      sprayMesh.userData.noShadowCast = true;
      this.group.add(sprayMesh);
      this.sprayMeshes.push(sprayMesh);
    }
  }

  // =========================================================================
  // 7. Twin-Post Brushed Stainless-Steel Katakuri Floral Clock Tower (0.80, -1.80)
  // =========================================================================

  _buildKatakuriClockTower() {
    const cx = 0.8;
    const cz = -1.8;
    const gy = this.fountPlazaY;
    const matSteel = this._m('#ced5dc', 0.28, 0.38);
    const matHousing = this._m('#b4bcc4', 0.32, 0.36);
    const matVine = this._m('#456157', 0.5, 0.32);
    const matKatakuri = this._m('#d47fa0', 0.54, 0.06);
    const matSolar = this._m('#1b222c', 0.22, 0.44);

    // Concrete mounting pad
    this._box(1.5, 0.22, 0.72, this._m('#999d9f', 0.82, 0.04), cx, gy + 0.11, cz);

    // Twin cylindrical stainless columns (spacing 0.96m, height 6.65m -> clock center y=5.85m)
    this._cyl(0.11, 0.11, 6.2, 14, matSteel, cx - 0.48, gy + 3.2, cz);
    this._cyl(0.11, 0.11, 6.2, 14, matSteel, cx + 0.48, gy + 3.2, cz);
    // Horizontal cross-bars framing floral panel & top cap
    this._box(1.06, 0.12, 0.14, matSteel, cx, gy + 2.75, cz);
    this._box(1.06, 0.12, 0.14, matSteel, cx, gy + 5.1, cz);

    // Openwork patina-green vine/stem lattice spanning y=2.75..5.10 (t05503, t05504)
    this._box(0.84, 2.3, 0.04, this._m('#374b44', 0.56, 0.3), cx, gy + 3.92, cz);
    for (const [dx, rot] of [
      [-0.22, 0.18],
      [0.0, -0.05],
      [0.22, -0.2],
    ]) {
      this._cyl(0.025, 0.03, 2.18, 6, matVine, cx + dx, gy + 3.92, cz + 0.04, 0, 0, rot);
      this._cyl(0.025, 0.03, 2.18, 6, matVine, cx + dx, gy + 3.92, cz - 0.04, 0, 0, rot);
    }
    // 3 sculpted dusty-pink nodding Katakuri lily blooms (かたくりの花) visible both sides!
    for (const fyOff of [3.25, 4.02, 4.72]) {
      for (const sgn of [-1, 1]) {
        const zOff = sgn * 0.07;
        for (const pAng of [-0.55, 0.0, 0.55]) {
          const petal = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 6), matKatakuri);
          petal.position.set(cx + Math.sin(pAng) * 0.12, gy + fyOff, cz + zOff);
          petal.rotation.z = pAng + Math.PI;
          petal.scale.set(0.7, 1.0, 0.4);
          this.group.add(petal);
        }
        // Green sepal cap
        this._cyl(0.04, 0.1, 0.09, 6, matVine, cx, gy + fyOff + 0.16, cz + zOff);
      }
    }

    // Commemorative plaque (認証30周年記念 国際ソロプチミスト佐野) at y=1.95m
    this._box(1.12, 0.44, 0.08, matSteel, cx, gy + 1.95, cz);
    const plMat = this._signMat(makeSoroptimistPlaqueCanvas(320, 128), '#b7bec4');
    this._box(1.06, 0.38, 0.02, plMat, cx, gy + 1.95, cz + 0.05);
    const plBack = this._box(1.06, 0.38, 0.02, plMat, cx, gy + 1.95, cz - 0.05);
    plBack.rotation.y = Math.PI;

    // Top round double-sided clock housing (Ø 1.24m at y=5.85m)
    const clockY = gy + 5.85;
    this._cyl(0.62, 0.62, 0.32, 24, matHousing, cx, clockY, cz, Math.PI / 2, 0, 0);
    const dialMat = this._decalMat(makeClockDialCanvas(256, 256), '#f2f2ee');
    const dialS = new THREE.Mesh(new THREE.CircleGeometry(0.56, 24), dialMat);
    dialS.position.set(cx, clockY, cz + 0.17);
    this.group.add(dialS);
    const dialN = new THREE.Mesh(new THREE.CircleGeometry(0.56, 24), dialMat);
    dialN.rotation.y = Math.PI;
    dialN.position.set(cx, clockY, cz - 0.17);
    this.group.add(dialN);

    this._addAnimatedClockHands(cx, clockY, cz + 0.19, 0.46, 0, false);
    this._addAnimatedClockHands(cx, clockY, cz - 0.19, 0.46, Math.PI, true);

    // Small angled photovoltaic solar panel + weathervane finial (t05504)
    this._cyl(0.025, 0.025, 0.55, 8, matSteel, cx, clockY + 0.72, cz);
    this._box(0.58, 0.04, 0.38, matSolar, cx, clockY + 0.78, cz, 0.38, 0, 0);
    this._cyl(0.015, 0.015, 0.55, 6, matSteel, cx, clockY + 0.96, cz, 0, 0, Math.PI / 2);
  }

  _addAnimatedClockHands(cx, cy, cz, radius, rotY = 0, mirror = false) {
    const handMat = new THREE.MeshStandardMaterial({ color: '#181c22', roughness: 0.42, metalness: 0.3 });
    const g = new THREE.Group();
    g.userData.dynamic = true;
    g.position.set(cx, cy, cz);
    g.rotation.y = rotY;
    this.group.add(g);

    const hrPivot = new THREE.Group();
    hrPivot.userData.dynamic = true;
    const hrMesh = new THREE.Mesh(new THREE.BoxGeometry(0.045, radius * 0.56, 0.02), handMat);
    hrMesh.position.y = radius * 0.24;
    hrPivot.add(hrMesh);
    g.add(hrPivot);

    const minPivot = new THREE.Group();
    minPivot.userData.dynamic = true;
    const minMesh = new THREE.Mesh(new THREE.BoxGeometry(0.032, radius * 0.8, 0.02), handMat);
    minMesh.position.y = radius * 0.35;
    minPivot.add(minMesh);
    g.add(minPivot);

    this.clockHands.push({ hrPivot, minPivot, mirror });
  }

  // =========================================================================
  // 8. Double Concentric Brushed Stainless-Steel Ring Monument (-8.40, 19.80)
  // =========================================================================

  _buildDoubleRingMonument() {
    const cx = -8.4;
    const cz = 19.8;
    const fy = this.fountPlazaY;
    const matPlinth = this._m('#1e242a', 0.14, 0.28);
    const matSteel = this._m('#d4dce4', 0.24, 0.72);
    const matCheek = this._m('#9a9e9f', 0.8, 0.04);

    // Low 0.36m polished black-granite plinth framing 駅前通り straight south (t05701)
    this._box(5.6, 0.36, 0.86, matPlinth, cx, fy + 0.18, cz);
    // Low chamfered grey stone cheek piers flanking far left & right ends
    this._box(0.64, 0.96, 1.06, matCheek, cx - 3.1, fy + 0.48, cz);
    this._box(0.64, 0.96, 1.06, matCheek, cx + 3.1, fy + 0.48, cz);

    // Double concentric brushed stainless rings (Ø 4.70m outer, Ø 4.34m inner, center y=fy+2.26m)
    const ringCenterY = fy + 2.26;
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.052, 14, 64), matSteel);
    outerRing.position.set(cx, ringCenterY, cz);
    this.group.add(outerRing);

    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(2.17, 0.052, 14, 64), matSteel);
    innerRing.position.set(cx, ringCenterY, cz);
    this.group.add(innerRing);

    // 8 slender radial tie pins bracing the twin rings cleanly
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this._cyl(
        0.022,
        0.022,
        0.2,
        6,
        matSteel,
        cx + Math.cos(a) * 2.26,
        ringCenterY + Math.sin(a) * 2.26,
        cz,
        0,
        0,
        a + Math.PI / 2,
      );
    }
  }

  // =========================================================================
  // 9. East 3-Slit Concrete Screen Wall, Stainless Arc & せせらぎ Stream (t05501, t05502, t05511)
  // =========================================================================

  _buildEastScreenWallsAndSeseragi() {
    const fy = this.fountPlazaY;
    const matConc = this._m('#c4c6c2', 0.8, 0.03);
    const matConcReveal = this._m('#9ea29e', 0.84, 0.03);
    const matConcDk = this._m('#555a5e', 0.82, 0.04);
    const matSteel = this._m('#cfd6dc', 0.24, 0.72);
    const matRock = this._m('#636058', 0.9, 0.03);
    const matPinkSphere = this._m('#c48a7f', 0.22, 0.16);
    const matLampWarm = this._mEmissive('#f8f2df', '#ffdd99', 0.25, 1.15, 0.35, 0.0);
    const matBark = this._m('#565048', 0.92, 0.01);

    // East 3-slit architectural concrete monument + sweeping stainless arc (visible right foreground of Shot 1, t05501!)
    // Built from 4 vertical light-grey pillars + top lintel + bottom base forming 3 GENUINE OPEN SEE-THROUGH SLOTS
    const monGroup = new THREE.Group();
    monGroup.position.set(4.2, fy, 4.6);
    monGroup.rotation.y = -0.32;
    this.group.add(monGroup);

    const addMonMesh = (geom, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geom, mat);
      m.position.set(x, y, z);
      if (rx || ry || rz) m.rotation.set(rx, ry, rz);
      monGroup.add(m);
      return m;
    };

    // 4 vertical light-grey pillars (gaps create 3 wide see-through slots: x = -0.82, 0.0, +0.82)
    for (const [px, pw] of [
      [-1.24, 0.44],
      [-0.41, 0.3],
      [0.41, 0.3],
      [1.24, 0.44],
    ]) {
      addMonMesh(new THREE.BoxGeometry(pw, 1.32, 0.26), matConc, px, 0.84, 0);
      // Subtle horizontal form-tie joint bands across pillars (t05501)
      addMonMesh(new THREE.BoxGeometry(pw + 0.02, 0.025, 0.28), matConcReveal, px, 0.68, 0);
      addMonMesh(new THREE.BoxGeometry(pw + 0.02, 0.025, 0.28), matConcReveal, px, 1.12, 0);
    }
    // Top lintel & base beam (total monument height ≈ 1.65m)
    addMonMesh(new THREE.BoxGeometry(2.92, 0.16, 0.3), matConc, 0, 1.57, 0);
    addMonMesh(new THREE.BoxGeometry(2.92, 0.18, 0.3), matConc, 0, 0.09, 0);
    // Slender curved brushed stainless-steel quarter-circle arc flanking the right end (t05501)
    addMonMesh(
      new THREE.TorusGeometry(1.52, 0.055, 10, 32, Math.PI * 0.56),
      matSteel,
      1.46,
      0.04,
      0,
      0,
      0,
      -0.14,
    );
    addMonMesh(
      new THREE.TorusGeometry(1.36, 0.032, 8, 28, Math.PI * 0.52),
      matSteel,
      1.46,
      0.04,
      0,
      0,
      0,
      -0.14,
    );

    // Secondary SE low scored concrete retaining wall & stainless pipe rail (t05502 right edge)
    this._box(4.2, 1.1, 0.36, matConc, 6.2, fy + 0.55, 14.5);
    this._cyl(0.03, 0.03, 3.8, 8, matSteel, 6.2, fy + 0.82, 13.8, 0, 0, Math.PI / 2);

    // 駅前広場 せせらぎ・小さな池 (t05511) centered around (8.5, 8.0)
    const streamPool = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.04, 10.4), this.matWater);
    streamPool.position.set(8.4, fy + 0.02, 7.6);
    streamPool.userData.noShadowCast = true;
    this.group.add(streamPool);
    this.waterMeshes.push({ mesh: streamPool, baseY: fy + 0.02 });

    // 4-tier stepped grey granite pyramid monument block
    const pyrX = 8.4;
    const pyrZ = 6.2;
    for (let tier = 0; tier < 4; tier++) {
      const sz = 1.65 - tier * 0.32;
      this._box(sz, 0.34, sz, this._m('#9d9f9c', 0.8, 0.03), pyrX, fy + 0.17 + tier * 0.34, pyrZ);
    }

    // Half-submerged polished pink-granite sphere (Ø 0.65m) in dark collar ring
    this._cyl(0.38, 0.4, 0.16, 16, matConcDk, 8.6, fy + 0.08, 11.4);
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.33, 18, 14), matPinkSphere);
    sphere.position.set(8.6, fy + 0.24, 11.4);
    this.group.add(sphere);

    // Low unobtrusive stone sconce pier on far east bank of seseragi (does NOT block Shot 1 right vista!)
    this._box(0.46, 1.05, 1.8, matConcDk, 10.7, fy + 0.525, 7.2);
    this._cyl(0.14, 0.14, 0.1, 10, matLampWarm, 10.44, fy + 0.78, 6.75, 0, 0, Math.PI / 2);
    this._cyl(0.14, 0.14, 0.1, 10, matLampWarm, 10.44, fy + 0.78, 7.65, 0, 0, Math.PI / 2);

    // Naturalistic mossy boulders lining brook edge
    const boulders = [
      [6.2, 4.2, 0.55],
      [6.5, 6.6, 0.44],
      [6.4, 9.8, 0.52],
      [10.2, 4.8, 0.6],
      [10.4, 8.4, 0.48],
      [10.0, 10.8, 0.56],
      [7.4, 3.2, 0.46],
    ];
    for (const [bx, bz, br] of boulders) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 0), matRock);
      rock.scale.set(1.2, 0.68, 1.0);
      rock.position.set(bx, fy + br * 0.28, bz);
      this.group.add(rock);
    }

    // Tall multi-branch winter deciduous park trees with fine tapered secondary twigs behind seseragi (t05501, t05502)
    for (const [tx, tz, th, seed] of [
      [6.2, 1.8, 6.4, 0.2],
      [9.4, 1.2, 7.2, 1.4],
      [11.6, 4.6, 6.0, 2.6],
    ]) {
      this._cyl(0.12, 0.23, th * 0.54, 8, matBark, tx, fy + th * 0.27, tz);
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2 + seed;
        const tilt = 0.34 + (i % 2) * 0.14;
        const bLen = th * (0.44 + (i % 3) * 0.06);
        const mx = tx + Math.cos(ang) * Math.sin(tilt) * bLen * 0.48;
        const mz = tz + Math.sin(ang) * Math.sin(tilt) * bLen * 0.48;
        const my = fy + th * 0.48 + Math.cos(tilt) * bLen * 0.45;
        this._cyl(0.036, 0.08, bLen, 6, matBark, mx, my, mz, Math.sin(ang) * tilt, 0, -Math.cos(ang) * tilt);
        const tipX = tx + Math.cos(ang) * Math.sin(tilt) * bLen * 0.85;
        const tipZ = tz + Math.sin(ang) * Math.sin(tilt) * bLen * 0.85;
        const tipY = fy + th * 0.48 + Math.cos(tilt) * bLen * 0.82;
        for (let j = -1; j <= 1; j += 2) {
          const sa = ang + j * 0.52;
          const st = tilt + 0.18;
          const sLen = bLen * 0.62;
          this._cyl(
            0.013,
            0.03,
            sLen,
            5,
            matBark,
            tipX + Math.cos(sa) * Math.sin(st) * sLen * 0.46,
            tipY + Math.cos(st) * sLen * 0.46,
            tipZ + Math.sin(sa) * Math.sin(st) * sLen * 0.46,
            Math.sin(sa) * st,
            0,
            -Math.cos(sa) * st,
          );
        }
      }
    }
  }

  // =========================================================================
  // 10. Stepped Ribbed Concrete Planters, Sculpted Pine (仕立松) & Shiba Stele
  // =========================================================================

  _buildPlantersPineAndShiba() {
    const fy = this.fountPlazaY;
    const matPlanter = this._m('#a4a8aa', 0.84, 0.03);
    const matRib = this._m('#787c7f', 0.88, 0.03);
    const matSoil = this._m('#4a3e33', 0.94, 0.01);
    const matBark = this._m('#46382d', 0.93, 0.01);

    const addScoredPlanter = (x, z, w, d, h) => {
      this._box(w, h, d, matPlanter, x, fy + h * 0.5, z);
      this._box(w - 0.36, 0.1, d - 0.36, matSoil, x, fy + h - 0.02, z);
      for (let ry = 0.22; ry < h - 0.08; ry += 0.22) {
        this._box(w + 0.04, 0.032, d + 0.04, matRib, x, fy + ry, z);
      }
    };

    const addShrubMoundRow = (x, z, baseY, lenX, lenZ, cols, seedBase) => {
      const countX = Math.max(2, Math.round(lenX / 0.95));
      const countZ = Math.max(2, Math.round(lenZ / 0.95));
      for (let ix = 0; ix < countX; ix++) {
        for (let iz = 0; iz < countZ; iz++) {
          const u = countX === 1 ? 0 : ix / (countX - 1) - 0.5;
          const v = countZ === 1 ? 0 : iz / (countZ - 1) - 0.5;
          const sd = seedBase + ix * 3.1 + iz * 5.7;
          const jx = Math.sin(sd * 1.9) * 0.14;
          const jz = Math.cos(sd * 2.3) * 0.14;
          const rx = 0.52 + 0.14 * Math.abs(Math.sin(sd));
          const ry = 0.28 + 0.08 * Math.abs(Math.cos(sd * 1.3));
          const rz = 0.5 + 0.12 * Math.abs(Math.sin(sd * 0.7));
          const col = cols[(ix + iz * 2) % cols.length];
          this._foliageBlob(
            rx,
            ry,
            rz,
            col,
            x + u * (lenX - 0.7) + jx,
            baseY + ry * 0.62,
            z + v * (lenZ - 0.7) + jz,
            1,
            sd,
            true,
          );
        }
      }
    };

    // NW stepped ribbed grey-stone planter framing South Exit stairs (t05501, t05503)
    // NO tall orange-brown rectangular block behind the hedge — only low clipped azalea shrub beds!
    addScoredPlanter(-17.4, 1.4, 7.6, 5.2, 0.86);
    addScoredPlanter(-15.6, 5.8, 4.4, 4.4, 0.6);
    // Low textured multi-mound clipped azalea & boxwood shrub beds
    addShrubMoundRow(-17.0, 2.7, fy + 0.86, 5.4, 1.9, ['#3d5832', '#4c693d', '#344d2b', '#694e31'], 1.0);
    addShrubMoundRow(-15.4, 5.8, fy + 0.6, 3.3, 2.4, ['#35522d', '#446336', '#2c4625'], 12.0);

    // Sculpted cloud-pruned Japanese black pine (仕立松) at (-16.8, 0.2) (t05501, t05503)
    const px = -16.8;
    const pz = 0.2;
    const py = fy + 0.86;
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px, py - 0.05, pz),
      new THREE.Vector3(px - 0.42, py + 0.88, pz + 0.2),
      new THREE.Vector3(px + 0.2, py + 1.85, pz - 0.14),
      new THREE.Vector3(px - 0.06, py + 2.78, pz),
    ]);
    this.group.add(new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 16, 0.16, 8, false), matBark));
    // Cloud-pruned irregular multi-sub-cluster conifer needle pads + gnarled curved branches
    const pinePads = [
      [0.0, 2.95, 0.0, 1.15, 0.34, 0.0],
      [-1.18, 2.28, 0.36, 0.98, 0.3, 2.1],
      [1.12, 2.12, -0.24, 1.05, 0.31, 4.3],
      [-0.82, 1.48, -0.52, 0.88, 0.28, 6.5],
      [0.88, 1.4, 0.62, 0.94, 0.29, 8.7],
      [-1.38, 1.18, 0.24, 0.76, 0.25, 10.9],
      [0.42, 2.55, 0.48, 0.78, 0.26, 13.1],
    ];
    const pineCols = ['#264224', '#31522c', '#3d6136', '#2b4928'];
    for (let i = 0; i < pinePads.length; i++) {
      const [ox, oy, oz, rad, hh, sd] = pinePads[i];
      // Gnarled curved dark pine branch connecting trunk to pad
      const startY = py + Math.max(0.55, oy - 0.46);
      const bLat = Math.hypot(ox, oz) < 0.2 ? 0.025 : i % 2 === 0 ? 0.12 : -0.12;
      const bCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(px + ox * 0.06, startY, pz + oz * 0.06),
        new THREE.Vector3(px + ox * 0.48, startY + (oy - (startY - py)) * 0.55, pz + oz * 0.48 + bLat),
        new THREE.Vector3(px + ox * 0.92, py + oy - 0.12, pz + oz * 0.92),
      ]);
      this.group.add(new THREE.Mesh(new THREE.TubeGeometry(bCurve, 10, 0.065, 6, false), matBark));
      // Cluster of 6 overlapping jittered irregular conifer needle tufts per cloud pad
      for (let k = 0; k < 6; k++) {
        const ka = (k / 6) * Math.PI * 2 + sd * 0.4;
        const kr = k === 0 ? 0.0 : rad * (0.4 + 0.18 * Math.sin(sd + k * 2.1));
        const subRx = rad * (k === 0 ? 0.56 : 0.42 + 0.08 * Math.cos(k * 1.7));
        const subRy = hh * (k === 0 ? 0.92 : 0.68 + 0.16 * Math.sin(sd + k * 1.3));
        const subRz = subRx * (0.86 + 0.18 * Math.sin(k * 2.3 + sd));
        this._foliageBlob(
          subRx,
          subRy,
          subRz,
          pineCols[(i + k) % pineCols.length],
          px + ox + Math.cos(ka) * kr,
          py + oy + (k === 0 ? 0.08 : -0.02 + 0.04 * Math.sin(k * 1.9)),
          pz + oz + Math.sin(ka) * kr * 0.88,
          1,
          sd + k * 1.7,
          true,
        );
      }
    }

    // NE stepped planter bordering Katakuri clock tower (t05501, t05504)
    addScoredPlanter(0.95, 1.2, 4.9, 5.2, 0.6);
    addShrubMoundRow(1.15, 1.35, fy + 0.6, 3.8, 3.6, ['#465f34', '#39522d', '#6e4e2f', '#526b39'], 22.0);
    addShrubMoundRow(0.2, 3.0, fy + 0.6, 2.2, 1.4, ['#3a5730', '#486839'], 33.0);

    // 司馬遼太郎『この国のかたち』文学碑 at (-19.50, 12.80) (t05512)
    const sx = -19.5;
    const sz = 12.8;
    this._box(2.15, 0.58, 1.35, this._m('#1f2326', 0.18, 0.22), sx, fy + 0.29, sz, 0, -0.45, 0);
    this._box(1.38, 0.94, 0.24, this._m('#7f4f45', 0.24, 0.18), sx, fy + 1.02, sz, 0, -0.45, 0);
    this._box(
      1.3,
      0.86,
      0.04,
      this._signMat(makeShibaSteleCanvas(384, 256), '#7f4f45'),
      sx - Math.sin(-0.45) * 0.13,
      fy + 1.02,
      sz + Math.cos(-0.45) * 0.13,
      0,
      -0.45,
      0,
    );
    // Textured Nandina / azalea shrub mounds framing stele (t05512)
    addShrubMoundRow(sx - 1.45, sz + 0.4, fy, 1.6, 1.4, ['#6a4a2c', '#455c32'], 44.0);
    addShrubMoundRow(sx + 1.45, sz - 0.3, fy, 1.6, 1.4, ['#3b5630', '#4c6839'], 55.0);

    // Yellow '駐車時間30分以内' drop-off sign at (-21.0, 10.5) (t05512.jpg, loc_fix_01_station.json)
    const matPost = this._m('#5d6369', 0.4, 0.56);
    const pSignX = -21.0;
    const pSignZ = 10.5;
    this._cyl(0.032, 0.036, 1.62, 8, matPost, pSignX, fy + 0.81, pSignZ - 0.42);
    this._cyl(0.032, 0.036, 1.62, 8, matPost, pSignX, fy + 0.81, pSignZ + 0.42);
    this._box(0.08, 0.36, 1.24, this._m('#3a3e42', 0.58, 0.28), pSignX, fy + 1.38, pSignZ);
    const pSignMat = this._signMat(makeParking30MinSignCanvas(384, 96), '#e6c634');
    const pFaceE = this._box(
      1.18,
      0.3,
      0.03,
      pSignMat,
      pSignX + 0.05,
      fy + 1.38,
      pSignZ,
      0,
      Math.PI / 2,
      0,
      true,
    );
    const pFaceW = this._box(
      1.18,
      0.3,
      0.03,
      pSignMat,
      pSignX - 0.05,
      fy + 1.38,
      pSignZ,
      0,
      -Math.PI / 2,
      0,
      true,
    );
    pFaceE.userData.noShadowCast = true;
    pFaceW.userData.noShadowCast = true;

    // Pair of red/white & blue/white drink vending machines along west island edge facing drop-off bay (t05512.jpg)
    const vendSpecs = [
      { z: 6.8, bodyHex: '#c83432', accent: '#c83432' },
      { z: 5.75, bodyHex: '#2c68a4', accent: '#2c68a4' },
    ];
    for (const vs of vendSpecs) {
      this._box(0.74, 1.82, 0.96, this._m(vs.bodyHex, 0.42, 0.22), -20.55, fy + 0.91, vs.z);
      this._box(0.78, 0.06, 1.0, this._m('#3d4248', 0.55, 0.28), -20.55, fy + 1.84, vs.z, 0, 0, 0, true);
      const vf = this._box(
        0.88,
        1.7,
        0.04,
        this._signMat(makeVendingFrontCanvas(vs.accent, 128, 256), '#eceee9'),
        -20.93,
        fy + 0.9,
        vs.z,
        0,
        -Math.PI / 2,
        0,
        true,
      );
      vf.userData.noShadowCast = true;
    }
  }

  // =========================================================================
  // 11. Phone Booths, Map Lecterns, Area Map Board, Lamps, Bollards, Taxi Shelter
  // =========================================================================

  _buildPlazaFurnitureAndTaxiShelter() {
    const ay = this.southApronY;
    const fy = this.fountPlazaY;
    const matBronze = this._m('#3d342c', 0.44, 0.56);
    const matStone = this._m('#8c9094', 0.78, 0.04);
    const matStoneDk = this._m('#5a5e62', 0.72, 0.1);
    const matPole = this._m('#5d6369', 0.4, 0.62);
    const matPot = this._m('#c46d45', 0.8, 0.02);
    const matSteel = this._m('#b8c0c6', 0.32, 0.76);
    const matLampGlow = this._mEmissive('#eef2f4', '#ffe9b8', 0.25, 1.45, 0.28, 0.0);
    const matSlotGlow = this._mEmissive('#dce2e6', '#ffe49e', 0.18, 1.25, 0.3, 0.0);
    const matPhoneSign = this._signMat(makePhoneStripCanvas(256, 64), '#1c7c54');

    // 3 dark-bronze twin-arch public phone booths (公衆電話) at (7.50, -14.20) (t05504)
    for (const bx of [6.35, 7.5, 8.65]) {
      this._box(0.92, 0.08, 0.92, matBronze, bx, ay + 0.04, -14.2);
      // 4 corner posts
      for (const [ox, oz] of [
        [-0.42, -0.42],
        [0.42, -0.42],
        [-0.42, 0.42],
        [0.42, 0.42],
      ]) {
        this._box(0.08, 2.02, 0.08, matBronze, bx + ox, ay + 1.05, -14.2 + oz);
      }
      // Glass sides
      this._box(0.82, 1.72, 0.04, this.matGlass, bx, ay + 1.08, -14.62);
      this._box(0.04, 1.72, 0.82, this.matGlass, bx - 0.42, ay + 1.08, -14.2);
      this._box(0.04, 1.72, 0.82, this.matGlass, bx + 0.42, ay + 1.08, -14.2);
      // Twin curved barrel-arch roof + green 公衆電話 header strip
      this._barrelVaultZ(bx - 0.5, bx + 0.5, -14.7, -13.7, ay + 2.02, ay + 2.34, 0.08, matBronze, 10);
      this._box(0.76, 0.16, 0.04, matPhoneSign, bx, ay + 1.98, -13.74);
      // Interior phone unit
      this._box(0.28, 0.56, 0.18, this._m('#2f9e66', 0.45, 0.2), bx, ay + 1.24, -14.48);
    }

    // Angled dark-stone tourist map lecterns w/ orange planter boxes underneath (t05504, t05508)
    const lecternMap = this._signMat(makeLecternMapCanvas(256, 160), '#263138');
    const addLectern = (x, z) => {
      this._box(0.92, 0.88, 0.54, matStoneDk, x, ay + 0.44, z);
      this._box(0.98, 0.08, 0.68, matStone, x, ay + 0.9, z, 0.45, 0, 0);
      this._box(0.88, 0.03, 0.58, lecternMap, x, ay + 0.95, z + 0.02, 0.45, 0, 0);
      this._box(0.68, 0.22, 0.3, matPot, x, ay + 0.11, z + 0.32);
    };
    for (const lx of [3.05, 4.2, 5.35]) addLectern(lx, -14.2);
    for (const lx of [-17.0, -15.6]) addLectern(lx, -14.8);

    // SANO PREMIUM OUTLETS bus sign (-13.60, -14.50) (t05508)
    this._box(0.46, 1.32, 0.1, matStoneDk, -13.6, ay + 0.66, -14.5);
    this._box(
      0.42,
      1.18,
      0.03,
      this._signMat(makeOutletBusSignCanvas(128, 256), '#f2f3f0'),
      -13.6,
      ay + 0.72,
      -14.43,
    );

    // Large freestanding 佐野市観光案内 area map board at (27.50, -24.50) (t05506, t05507)
    const mbX = 27.5;
    const mbZ = -24.5;
    this._cyl(0.08, 0.08, 2.95, 10, matPole, mbX - 1.72, ay + 1.475, mbZ);
    this._cyl(0.08, 0.08, 2.95, 10, matPole, mbX + 1.72, ay + 1.475, mbZ);
    this._box(3.92, 2.24, 0.18, matStoneDk, mbX, ay + 1.85, mbZ);
    const mapMat = this._signMat(makeAreaMapBoardCanvas(768, 432), '#f0f2f0');
    this._box(3.8, 2.12, 0.04, mapMat, mbX, ay + 1.85, mbZ + 0.1);
    const mapBack = this._box(3.8, 2.12, 0.04, mapMat, mbX, ay + 1.85, mbZ - 0.1);
    mapBack.rotation.y = Math.PI;

    // Compact grey electrical utility cubicle (キュービクル) east of Palport Wing C (t05507.jpg)
    const cabX = 25.85;
    const cabZ = -21.95;
    const matCab = this._m('#adb2ad', 0.54, 0.34);
    const matCabDk = this._m('#62686c', 0.52, 0.4);
    this._box(1.58, 0.16, 1.02, matStoneDk, cabX, ay + 0.08, cabZ, 0, 0, 0, true);
    this._box(1.44, 1.38, 0.88, matCab, cabX, ay + 0.85, cabZ);
    this._box(1.54, 0.08, 0.98, matCabDk, cabX, ay + 1.56, cabZ, 0, 0, 0, true);
    // Double service doors, center seam, handles & lower louver vents
    this._box(0.03, 1.24, 0.04, matCabDk, cabX, ay + 0.85, cabZ + 0.45, 0, 0, 0, true);
    for (const dx of [-0.34, 0.34]) {
      this._box(0.56, 0.24, 0.04, matCabDk, cabX + dx, ay + 0.46, cabZ + 0.45, 0, 0, 0, true);
      this._box(0.04, 0.16, 0.05, matSteel, cabX + dx * 0.22, ay + 0.92, cabZ + 0.46, 0, 0, 0, true);
    }

    // Inverted-cone black lattice streetlamps (t05504, t05508, t05510)
    const lampCoords = [
      [-12.8, -12.6, ay],
      [1.8, -12.8, ay],
      [12.8, -12.8, ay],
      [-32.0, -20.5, this.westPlazaY],
      [-23.2, -32.0, this.westPlazaY],
    ];
    for (const [lx, lz, ly] of lampCoords) {
      this._cyl(0.065, 0.09, 4.05, 10, matPole, lx, ly + 2.025, lz);
      // 4 slim angled struts rising to circular cap disc (Ø 0.85m)
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        this._cyl(
          0.014,
          0.014,
          0.82,
          6,
          matPole,
          lx + Math.cos(a) * 0.22,
          ly + 4.3,
          lz + Math.sin(a) * 0.22,
          Math.sin(a) * 0.35,
          0,
          -Math.cos(a) * 0.35,
        );
      }
      this._cyl(0.32, 0.1, 0.44, 14, matLampGlow, lx, ly + 4.34, lz);
      this._cyl(0.44, 0.42, 0.06, 16, matPole, lx, ly + 4.62, lz);
    }
    // Security dome camera arm on West Exchange Plaza lamp (-32.0, -20.5) (t05510.jpg)
    this._box(0.42, 0.06, 0.06, matSteel, -32.22, this.westPlazaY + 2.85, -20.5, 0, 0, 0, true);
    this._cyl(
      0.11,
      0.11,
      0.16,
      10,
      this._m('#d8dde0', 0.32, 0.32),
      -32.42,
      this.westPlazaY + 2.75,
      -20.5,
      0,
      0,
      0,
      true,
    );

    // Rectangular slot-lit granite bollards lining crosswalk & east taxi curb (t05504, t05508)
    const bollards = [
      [-12.6, -11.7, ay],
      [-4.2, -11.7, ay],
      [-12.6, -1.7, fy],
      [-4.2, -1.7, fy],
      [25.5, -16.5, ay],
      [26.2, -13.5, ay],
      [27.0, -10.0, ay],
      [27.8, -6.5, ay],
    ];
    for (const [bx, bz, by] of bollards) {
      this._box(0.24, 0.86, 0.24, matStone, bx, by + 0.43, bz);
      this._box(0.26, 0.07, 0.26, matSlotGlow, bx, by + 0.72, bz);
    }

    // Granite waste bins (t05501, t05503, t05504)
    for (const [wx, wz, wy] of [
      [-13.4, -1.2, fy],
      [-2.6, -1.2, fy],
      [1.8, -13.8, ay],
    ]) {
      this._box(0.78, 0.78, 0.56, matStone, wx, wy + 0.39, wz);
      this._box(0.84, 0.18, 0.62, matStoneDk, wx, wy + 0.87, wz);
    }

    // East Cantilevered Curved Taxi Shelter (29.00, -11.50, t05507)
    const sg = new THREE.Group();
    sg.position.set(29.0, ay, -11.5);
    sg.rotation.y = -0.25;
    this.group.add(sg);

    const addToShelter = (mesh) => {
      sg.add(mesh);
      return mesh;
    };
    // Curb posts + concrete anchor plinths + rear windscreen glass panels
    for (const sz of [-4.8, -1.6, 1.6, 4.8]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.2, 10), matStoneDk);
      base.position.set(1.05, 0.1, sz);
      base.userData.noShadowCast = true;
      addToShelter(base);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 2.75, 10), matPole);
      p.position.set(1.05, 1.375, sz);
      addToShelter(p);
      // Curved steel arch rib cantilevering toward taxi lane (-X)
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(1.05, 2.15, sz),
        new THREE.Vector3(0.45, 2.95, sz),
        new THREE.Vector3(-0.75, 3.2, sz),
        new THREE.Vector3(-1.85, 3.05, sz),
      ]);
      addToShelter(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.055, 8, false), matPole));
    }
    // Framed translucent rear windscreen panels & horizontal rail between posts
    for (const bz of [-3.2, 0.0, 3.2]) {
      const glassPane = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.82, 3.04), this.matGlass);
      glassPane.position.set(1.05, 1.24, bz);
      addToShelter(glassPane);
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 3.16), matSteel);
      railTop.position.set(1.05, 2.16, bz);
      railTop.userData.noShadowCast = true;
      addToShelter(railTop);
      const railBot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 3.16), matSteel);
      railBot.position.set(1.05, 0.34, bz);
      railBot.userData.noShadowCast = true;
      addToShelter(railBot);
    }
    // Standing green/white 'タクシー乗り場 TAXI' pole sign on front end of shelter
    const txPole = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 2.38, 8), matPole);
    txPole.position.set(-1.35, 1.19, 5.45);
    addToShelter(txPole);
    const txPlate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.78, 0.06), matStoneDk);
    txPlate.position.set(-1.35, 1.92, 5.45);
    addToShelter(txPlate);
    const taxiSignMat = this._signMat(makeTaxiStandSignCanvas(160, 256), '#f2f3f0');
    const txF = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.74, 0.03), taxiSignMat);
    txF.position.set(-1.35, 1.92, 5.49);
    txF.userData.noShadowCast = true;
    addToShelter(txF);
    const txB = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.74, 0.03), taxiSignMat);
    txB.position.set(-1.35, 1.92, 5.41);
    txB.rotation.y = Math.PI;
    txB.userData.noShadowCast = true;
    addToShelter(txB);
    // Sweeping perforated translucent curved canopy shell
    const shShape = new THREE.Shape();
    shShape.moveTo(1.25, 2.6);
    shShape.quadraticCurveTo(-0.35, 3.38, -1.95, 3.06);
    shShape.lineTo(-1.95, 2.98);
    shShape.quadraticCurveTo(-0.35, 3.3, 1.25, 2.52);
    shShape.closePath();
    const shGeom = new THREE.ExtrudeGeometry(shShape, { depth: 12.0, bevelEnabled: false });
    shGeom.translate(0, 0, -6.0);
    addToShelter(new THREE.Mesh(shGeom, this.matCanopyPoly));
    // Edge trim bar
    const trimBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 12.08), matSteel);
    trimBar.position.set(-1.94, 3.02, 0);
    addToShelter(trimBar);
  }

  // =========================================================================
  // 12. West Exchange Plaza `交流広場` & 1F Barrel-Roof Restroom (id=4432)
  // =========================================================================

  _buildWestExchangePlazaAndRestroom() {
    const wy = this.westPlazaY;
    const matMintFloor = this._m('#7eb8aa', 0.88, 0.02);
    const matMintLine = this._m('#54857a', 0.86, 0.02);
    const matBrickBorder = this._m('#b69682', 0.86, 0.02);
    const matFence = this._m('#252a2f', 0.45, 0.65);
    const matWood = this._m('#8d5a34', 0.8, 0.04);
    const matRestWall = this._m('#cfd2d4', 0.78, 0.04);
    const matRestSeam = this._m('#a4a8ac', 0.8, 0.04);
    const matRestRoof = this._m('#8c9399', 0.36, 0.6);
    const matConc = this._m('#9a9d9e', 0.84, 0.03);
    const matSteel = this._m('#b8c0c6', 0.32, 0.66);

    // Tan-brown brick apron border + mint-teal open exchange square (t05509, t05510)
    this._box(35.0, 0.36, 22.0, matBrickBorder, -39.5, wy - 0.18, -28.7, 0, 0, 0, true);
    this._box(29.0, 0.03, 19.2, matMintFloor, -42.0, wy + 0.015, -29.2, 0, 0, 0, true);
    // Crisp darker teal diagonal accent bands
    for (let i = -2; i <= 2; i++) {
      this._box(28.0, 0.012, 0.28, matMintLine, -41.5, wy + 0.034, -29.2 + i * 4.2, 0, 0.32, 0, true);
    }

    // Concentric radial terracotta brick medallion centered at (-24.50, -28.00) (t05510)
    const med = new THREE.Mesh(
      new THREE.CircleGeometry(4.5, 36),
      this._decalMat(makeTerracottaMedallionCanvas(256, 256), '#c9806e'),
    );
    med.rotation.x = -Math.PI / 2;
    med.position.set(-24.5, wy + 0.04, -28.0);
    med.userData.noShadowCast = true;
    this.group.add(med);

    // Vertical '交流広場 利用上の注意' notice sign next to lamp post (-31.2, -21.8) (t05510.jpg)
    this._cyl(0.028, 0.032, 1.95, 8, matFence, -31.85, wy + 0.975, -21.05);
    this._cyl(0.028, 0.032, 1.95, 8, matFence, -31.35, wy + 0.975, -21.05);
    this._box(0.62, 1.18, 0.05, matFence, -31.6, wy + 1.38, -21.05);
    const noticeMat = this._signMat(makeExchangePlazaNoticeCanvas(192, 384), '#f2f3f0');
    this._box(0.58, 1.14, 0.03, noticeMat, -31.6, wy + 1.38, -21.01, 0, 0, 0, true);
    const nBack = this._box(0.58, 1.14, 0.03, noticeMat, -31.6, wy + 1.38, -21.09, 0, Math.PI, 0, true);
    nBack.userData.noShadowCast = true;

    // Black vertical-picket steel railway fence along z=-39.7 (t05510)
    this._box(34.5, 0.06, 0.06, matFence, -39.5, wy + 1.05, -39.7);
    this._box(34.5, 0.06, 0.06, matFence, -39.5, wy + 0.16, -39.7);
    for (let x = -56.5; x <= -22.5; x += 0.9) {
      this._box(0.05, 1.08, 0.05, matFence, x, wy + 0.54, -39.7);
    }

    // 5 warm wooden-slat park benches w/ dark steel armrests along north fence facing south (t05510)
    for (const bx of [-47.5, -41.5, -35.5, -29.5, -24.5]) {
      this._box(1.85, 0.08, 0.46, matWood, bx, wy + 0.44, -38.4);
      this._box(1.85, 0.36, 0.06, matWood, bx, wy + 0.72, -38.62, -0.18, 0, 0);
      this._box(0.06, 0.46, 0.44, matFence, bx - 0.85, wy + 0.23, -38.4);
      this._box(0.06, 0.46, 0.44, matFence, bx + 0.85, wy + 0.23, -38.4);
    }

    // Low concrete sloped wing curb on south-east edge of 交流広場 (t05510 foreground)
    this._box(0.32, 0.54, 4.2, matConc, -30.5, wy + 0.16, -18.8, 0.13, 0, 0);

    // 1F Curved Barrel-Roof Public Restroom (id=4432, real height 3.60m, t05510 far left!)
    const rCx = -52.5;
    const rCz = -19.2;
    const rBaseY = this.terrain.getHeightAt(rCx, rCz) + 0.08;
    this._box(8.1, 2.75, 5.8, matRestWall, rCx, rBaseY + 1.375, rCz);
    // Darker stone plinth base band + horizontal & vertical ashlar panel seam reveals
    this._box(8.22, 0.36, 5.92, matConc, rCx, rBaseY + 0.18, rCz, 0, 0, 0, true);
    for (const ry of [1.1, 2.02]) {
      this._box(8.16, 0.04, 5.86, matRestSeam, rCx, rBaseY + ry, rCz, 0, 0, 0, true);
    }
    for (const rx of [-55.2, -53.4, -51.6, -49.8]) {
      this._box(0.04, 2.68, 5.86, matRestSeam, rx, rBaseY + 1.38, rCz, 0, 0, 0, true);
    }
    // Curved barrel-vault metal roof bringing total apex cleanly to 3.60m + eave fascia edge trim
    this._barrelVaultZ(
      rCx - 4.45,
      rCx + 4.45,
      rCz - 3.3,
      rCz + 3.3,
      rBaseY + 2.72,
      rBaseY + 3.6,
      0.18,
      matRestRoof,
      18,
    );
    this._box(0.14, 0.22, 6.68, matConc, rCx - 4.45, rBaseY + 2.64, rCz, 0, 0, 0, true);
    this._box(0.14, 0.22, 6.68, matConc, rCx + 4.45, rBaseY + 2.64, rCz, 0, 0, 0, true);
    // Corner rainwater downpipes
    for (const [dx, dz] of [
      [-4.06, -2.92],
      [4.06, -2.92],
      [-4.06, 2.92],
      [4.06, 2.92],
    ]) {
      this._cyl(0.045, 0.045, 2.72, 6, matFence, rCx + dx, rBaseY + 1.36, rCz + dz, 0, 0, 0, true);
    }
    // Recessed entry screen, dark interior doorway alcove, frame/mullions & WC お手洗い signage
    this._box(2.2, 2.1, 0.22, matConc, rCx + 4.05, rBaseY + 1.05, rCz + 0.8);
    this._box(
      0.16,
      1.98,
      1.05,
      this._m('#23282d', 0.8, 0.05),
      rCx + 4.06,
      rBaseY + 0.99,
      rCz - 1.3,
      0,
      0,
      0,
      true,
    );
    this._box(0.2, 0.08, 1.18, matSteel, rCx + 4.08, rBaseY + 2.02, rCz - 1.3, 0, 0, 0, true);
    this._box(
      1.04,
      0.38,
      0.04,
      this._signMat(makeRestroomSignCanvas(256, 96), '#26343d'),
      rCx + 4.18,
      rBaseY + 2.26,
      rCz + 0.15,
      0,
      Math.PI / 2,
      0,
      true,
    );
    // Dark louvered clerestory ventilation bands with vertical aluminum slats
    for (const lz of [rCz + 2.92, rCz - 2.92]) {
      this._box(7.8, 0.42, 0.08, matFence, rCx, rBaseY + 2.38, lz);
      for (let sx = -3.4; sx <= 3.4; sx += 0.68) {
        this._box(0.06, 0.4, 0.11, matSteel, rCx + sx, rBaseY + 2.38, lz, 0, 0, 0, true);
      }
    }
    // West flank twin exhaust fan vent grilles
    for (const vz of [rCz - 1.2, rCz + 1.2]) {
      this._box(0.1, 0.46, 0.62, matFence, rCx - 4.06, rBaseY + 2.15, vz, 0, 0, 0, true);
      this._box(0.12, 0.05, 0.56, matSteel, rCx - 4.08, rBaseY + 2.22, vz, 0, 0, 0, true);
      this._box(0.12, 0.05, 0.56, matSteel, rCx - 4.08, rBaseY + 2.08, vz, 0, 0, 0, true);
    }
  }

  // =========================================================================
  // Finalize Atlases, Shadows & Vertex-Color Subgroup Batching (< 25 draws!)
  // =========================================================================

  _finalizeAtlases() {
    const signMat = this.signAtlas.build({
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.18,
      useEmissiveMap: true,
      roughness: 0.34,
      metalness: 0.05,
    });
    if (signMat) {
      this.emissiveMaterials.push({ mat: signMat, day: 0.14, night: 0.94 });
    }
    this.decalAtlas.build({
      roughness: 0.78,
      metalness: 0.04,
      side: THREE.FrontSide,
    });
  }

  _applyRealTimeShadows() {
    this.group.traverse((obj) => {
      if (!obj.isMesh || obj.isInstancedMesh) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const isTransparent = !!(mat?.transparent && mat.opacity < 0.9);
      const isFlatGround = !!obj.userData.noShadowCast;
      if (isTransparent) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.userData.skipGtao = true;
      } else if (isFlatGround) {
        obj.castShadow = false;
        obj.receiveShadow = true;
      } else {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }

  _batchStaticSubgroup(subgroup) {
    subgroup.updateWorldMatrix(true, true);
    const invSubgroupWorld = new THREE.Matrix4().copy(subgroup.matrixWorld).invert();
    const relMat = new THREE.Matrix4();

    const animatedMatSet = new Set(this.emissiveMaterials.map((e) => e.mat.uuid));
    const isUnderDynamic = (obj) => {
      let cur = obj;
      while (cur && cur !== subgroup) {
        if (cur.userData && cur.userData.dynamic === true) return true;
        cur = cur.parent;
      }
      return false;
    };

    const candidates = [];
    subgroup.traverse((obj) => {
      if (!obj.isMesh || obj.isInstancedMesh || Array.isArray(obj.material)) return;
      if (isUnderDynamic(obj)) return;
      if (obj.material === this.matWater || obj.material === this.matSpray) return;
      candidates.push(obj);
    });

    const buckets = new Map();
    const proxyDisposables = new Set();

    for (const mesh of candidates) {
      let mat = mesh.material;
      let atlasEntry = null;
      let isSignAtlas = false;
      let isDecalAtlas = false;
      if (mat.userData?.atlasRef) {
        const ref = mat.userData.atlasRef;
        proxyDisposables.add(mat);
        mat = ref.atlas.material;
        atlasEntry = ref.entry;
        isSignAtlas = ref.atlas === this.signAtlas;
        isDecalAtlas = ref.atlas === this.decalAtlas;
      }

      const castShadow = isSignAtlas || isDecalAtlas ? false : Boolean(mesh.castShadow);
      const receiveShadow = Boolean(mesh.receiveShadow);
      const skipGtao = Boolean(mesh.userData.skipGtao);
      const flagKey = `${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}|${skipGtao ? 1 : 0}`;

      let key;
      let useVertexColor = false;
      let sharedMat = mat;
      let vcMeta = null;

      if (isSignAtlas || isDecalAtlas) {
        key = `ATLAS|${mat.uuid}|${flagKey}`;
      } else if (
        mat.isMeshStandardMaterial &&
        !animatedMatSet.has(mat.uuid) &&
        !mat.map &&
        !mat.normalMap &&
        !mat.emissiveMap &&
        !mat.transparent &&
        (!mat.emissive || mat.emissive.getHex() === 0)
      ) {
        const tier = mat.metalness >= 0.55 ? 'M' : mat.metalness >= 0.2 ? 'A' : 'D';
        useVertexColor = true;
        key = `VC|${tier}|${mat.side}|${flagKey}`;
        vcMeta = { tier, side: mat.side };
        sharedMat = null;
      } else if (
        mat.isMeshStandardMaterial &&
        animatedMatSet.has(mat.uuid) &&
        !mat.map &&
        !mat.normalMap &&
        !mat.emissiveMap &&
        !mat.transparent
      ) {
        const tier = mat.metalness >= 0.55 ? 'M' : mat.metalness >= 0.2 ? 'A' : 'D';
        const emEntry = this.emissiveMaterials.find((e) => e.mat === mat);
        if (emEntry) {
          useVertexColor = true;
          const emKey = mat.emissive.getHex() > 0xaaaaaa ? 'B' : 'W';
          key = `VC_EM|${tier}|${emKey}|${flagKey}`;
          vcMeta = {
            tier,
            side: mat.side,
            emissive: mat.emissive,
            day: emEntry.day,
            night: emEntry.night,
            roughness: mat.roughness,
            metalness: mat.metalness,
          };
          sharedMat = null;
        } else {
          key = `MAT|${mat.uuid}|${flagKey}`;
        }
      } else {
        key = `MAT|${mat.uuid}|${flagKey}`;
      }

      if (!buckets.has(key)) {
        buckets.set(key, {
          items: [],
          mat: sharedMat,
          useVertexColor,
          vcMeta,
          castShadow,
          receiveShadow,
          skipGtao,
        });
      }
      buckets.get(key).items.push({ mesh, rawMat: mesh.material, atlasEntry });
    }

    const toRemove = [];
    for (const bucket of buckets.values()) {
      const { items, useVertexColor, vcMeta, castShadow, receiveShadow, skipGtao } = bucket;
      if (items.length < 2 && !items[0].atlasEntry && !useVertexColor) continue;

      const geoms = [];
      let hasAnyUv = false;
      let hasAnyColor = useVertexColor;
      let roughSum = 0;
      let metalSum = 0;
      let weightSum = 0;

      for (const { mesh, rawMat, atlasEntry } of items) {
        const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        if (atlasEntry) remapUvToRect(g, atlasEntry);
        relMat.multiplyMatrices(invSubgroupWorld, mesh.matrixWorld);
        g.applyMatrix4(relMat);
        if (!g.attributes.normal) g.computeVertexNormals();
        if (g.attributes.uv) hasAnyUv = true;
        if (g.attributes.color) hasAnyColor = true;

        const vCount = g.attributes.position.count;
        if (useVertexColor) {
          roughSum += (rawMat.roughness ?? 0.7) * vCount;
          metalSum += (rawMat.metalness ?? 0.0) * vCount;
          weightSum += vCount;
          const col = rawMat.color || new THREE.Color('#ffffff');
          const colors = new Float32Array(vCount * 3);
          for (let i = 0; i < vCount; i++) {
            const o = i * 3;
            colors[o] = col.r;
            colors[o + 1] = col.g;
            colors[o + 2] = col.b;
          }
          g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        }
        geoms.push(g);
      }

      for (const g of geoms) {
        const vCount = g.attributes.position.count;
        if (hasAnyUv && !g.attributes.uv) {
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
        }
        if (hasAnyColor && !g.attributes.color) {
          const colors = new Float32Array(vCount * 3);
          colors.fill(1);
          g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        }
        for (const attrName of Object.keys(g.attributes)) {
          if (
            attrName !== 'position' &&
            attrName !== 'normal' &&
            !(hasAnyUv && attrName === 'uv') &&
            !(hasAnyColor && attrName === 'color')
          ) {
            g.deleteAttribute(attrName);
          }
        }
      }

      let finalMat = bucket.mat;
      if (useVertexColor) {
        const tier = vcMeta.tier || 'D';
        let avgRough =
          weightSum > 0 ? roughSum / weightSum : tier === 'M' ? 0.26 : tier === 'A' ? 0.36 : 0.78;
        let avgMetal =
          weightSum > 0 ? metalSum / weightSum : tier === 'M' ? 0.72 : tier === 'A' ? 0.33 : 0.04;
        if (tier === 'A') {
          avgRough = THREE.MathUtils.clamp(avgRough, 0.3, 0.44);
          avgMetal = THREE.MathUtils.clamp(avgMetal, 0.28, 0.38);
        }
        if (vcMeta.emissive) {
          finalMat = new THREE.MeshStandardMaterial({
            color: '#ffffff',
            vertexColors: true,
            emissive: vcMeta.emissive.clone(),
            emissiveIntensity: vcMeta.day,
            roughness: vcMeta.roughness ?? avgRough,
            metalness: vcMeta.metalness ?? avgMetal,
            side: vcMeta.side,
          });
          this.emissiveMaterials.push({ mat: finalMat, day: vcMeta.day, night: vcMeta.night });
        } else {
          finalMat = new THREE.MeshStandardMaterial({
            color: '#ffffff',
            vertexColors: true,
            roughness: avgRough,
            metalness: avgMetal,
            side: vcMeta.side,
          });
        }
      }

      const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
      if (!merged) {
        for (const g of geoms) g.dispose();
        continue;
      }
      if (geoms.length > 1) {
        for (const g of geoms) g.dispose();
      }

      const mergedMesh = new THREE.Mesh(merged, finalMat);
      mergedMesh.castShadow = castShadow;
      mergedMesh.receiveShadow = receiveShadow;
      if (skipGtao) mergedMesh.userData.skipGtao = true;
      subgroup.add(mergedMesh);

      for (const { mesh } of items) toRemove.push(mesh);
    }

    for (const mesh of toRemove) {
      if (mesh.parent) mesh.parent.remove(mesh);
    }
    const pruneEmpty = (node) => {
      for (let i = node.children.length - 1; i >= 0; i--) {
        const child = node.children[i];
        if (child.isGroup && child.userData?.dynamic !== true) {
          pruneEmpty(child);
          if (child.children.length === 0) node.remove(child);
        }
      }
    };
    pruneEmpty(subgroup);
    for (const pMat of proxyDisposables) pMat.dispose();
  }

  // =========================================================================
  // Walkable Collision Polygons (keeps grand stairs, double-ring opening & 1F colonnade open!)
  // =========================================================================

  _registerColliders() {
    if (!this.cityManager || typeof this.cityManager._registerCollider !== 'function') return;

    const addBox = (id, xMin, xMax, zMin, zMax) => {
      const pts = [
        [xMin, zMin],
        [xMax, zMin],
        [xMax, zMax],
        [xMin, zMax],
      ];
      this.cityManager._registerCollider({
        id: `sp_${id}`,
        cx: 0.5 * (xMin + xMax),
        cz: 0.5 * (zMin + zMax),
        rBound: 0.5 * Math.hypot(xMax - xMin, zMax - zMin) + 1.5,
        pts,
      });
    };

    const addCircle = (id, cx, cz, r, segs = 16) => {
      const pts = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
      }
      this.cityManager._registerCollider({
        id: `sp_${id}`,
        cx,
        cz,
        rBound: r + 1.5,
        pts,
      });
    };

    // Station left elevator core & back track walls (grand staircase [-10.05..-4.85] remains walkable!)
    addBox('elev_core', -16.31, -13.06, -36.01, -20.6);
    addBox('jr_hall_solid', -6.21, 18.21, -82.9, -41.65);

    // Palport solid walls (recessed south of colonnade pillars so 1F colonnade stays walkable!)
    addBox('palport_wing_a', -0.07, 9.0, -38.89, -24.45);
    addBox('palport_wing_b', 9.0, 16.4, -39.3, -24.1);
    addBox('palport_wing_c', 16.4, 24.71, -39.61, -25.15);
    addBox('palport_totem', 1.85, 2.65, -21.55, -20.95);

    // Central おしどり fountain outer basin rim (Ø 10.0m, r=5.0m)
    addCircle('fountain_rim', this.fountCenter.x, this.fountCenter.z, 5.15, 20);

    // Katakuri clock tower concrete pad & NE/NW stepped planters
    addBox('katakuri_pad', 0.05, 1.55, -2.2, -1.4);
    addBox('planter_nw_1', -21.2, -13.6, -1.2, 4.0);
    addBox('planter_nw_2', -17.8, -13.4, 3.6, 8.0);
    addBox('planter_ne', -1.5, 3.4, -1.4, 3.8);

    // Double-ring monument side cheek piers ONLY (center opening stays walkable straight down 駅前通り!)
    addBox('ring_cheek_w', -11.9, -11.15, 19.25, 20.35);
    addBox('ring_cheek_e', -5.65, -4.9, 19.25, 20.35);

    // East 3-slit monument, seseragi stream basin & Shiba stele
    addBox('east_screen', 2.65, 5.75, 3.9, 5.3);
    addBox('seseragi_basin', 5.0, 11.4, 2.4, 12.8);
    addBox('shiba_stele', -20.7, -18.3, 11.9, 13.7);

    // Phone booths, lecterns & area map board
    addBox('phone_booths', 5.8, 9.2, -14.75, -13.65);
    addBox('lecterns_e', 2.5, 5.9, -14.6, -13.8);
    addBox('lecterns_w', -17.6, -15.0, -15.2, -14.4);
    addBox('area_map', 25.5, 29.5, -24.75, -24.25);

    // 1F Public Restroom (id=4432)
    addBox('restroom_4432', -56.6, -48.4, -22.1, -16.3);
  }

  // =========================================================================
  // Frame Update (Clock hands, fountain water/spray shimmer, day/night emissives)
  // =========================================================================

  update(dt, nightMix = 0, playerPos = null) {
    if (playerPos) {
      const dx = Math.max(-82 - playerPos.x, 0, playerPos.x - 68);
      const dz = Math.max(-135 - playerPos.z, 0, playerPos.z - 27);
      const d2 = dx * dx + dz * dz;
      const vis = d2 <= 460 * 460;
      this.group.visible = vis;
      if (!vis) return;
      const nearShadow = d2 <= 42 * 42;
      if (this._lastShadowState !== nearShadow) {
        this._lastShadowState = nearShadow;
        this.group.traverse((obj) => {
          if (obj.isMesh) {
            if (obj.userData._origCast === undefined) obj.userData._origCast = obj.castShadow;
            obj.castShadow = nearShadow && obj.userData._origCast;
          }
        });
      }
    }

    this.animTime += dt;

    // Day/night emissive transitions on signs, LED downlights, streetlamps & bollard slots
    const clampedNight = THREE.MathUtils.clamp(nightMix, 0, 1);
    for (const e of this.emissiveMaterials) {
      e.mat.emissiveIntensity = THREE.MathUtils.lerp(e.day, e.night, clampedNight);
    }

    // Gentle water shimmer & animated ripples on fountain pool & seseragi stream
    for (let i = 0; i < this.waterMeshes.length; i++) {
      const w = this.waterMeshes[i];
      w.mesh.position.y = w.baseY + Math.sin(this.animTime * 2.2 + i * 1.3) * 0.005;
    }
    if (this.texWaterNor) {
      this.texWaterNor.offset.x = (this.animTime * 0.032) % 1;
      this.texWaterNor.offset.y = (this.animTime * 0.021) % 1;
    }
    this.matWater.roughness = 0.32 + 0.03 * Math.sin(this.animTime * 3.1);
    // Fine sparkling mist opacity modulation
    this.matSpray.opacity = 0.3 + 0.1 * Math.sin(this.animTime * 6.5);

    // Live-advancing clock hands on Katakuri Clock Tower (double-sided)
    const now = new Date();
    const mins = now.getMinutes() + now.getSeconds() / 60;
    const hrs = (now.getHours() % 12) + mins / 60;
    const minAngle = -(mins / 60) * Math.PI * 2;
    const hrAngle = -(hrs / 12) * Math.PI * 2;
    for (const ch of this.clockHands) {
      ch.hrPivot.rotation.z = hrAngle;
      ch.minPivot.rotation.z = minAngle;
    }
  }

  dispose() {
    if (this.group) {
      if (this.group.parent) {
        this.group.parent.remove(this.group);
      }
      this.group.traverse((obj) => {
        if (obj.geometry && typeof obj.geometry.dispose === 'function') {
          obj.geometry.dispose();
        }
      });
    }
    this.emissiveMaterials = [];
    this.waterMeshes = [];
    this.clockHands = [];
  }
}
