import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getSharedMapSynthTexture } from './materials.js';

/**
 * Packs multiple non-repeating CanvasTextures into a single power-of-two GPU atlas
 * with extruded padding gutters to prevent bilinear/mipmap bleeding.
 */
class CanvasAtlas {
  constructor(maxWidth = 2048, pad = 8, isColor = true, transparentBg = false) {
    this.maxWidth = maxWidth;
    this.pad = pad;
    this.isColor = isColor;
    this.transparentBg = transparentBg;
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

    // Sort tallest first for tight shelf packing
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
      if (this.transparentBg) {
        ctx.clearRect(0, 0, atlasW, atlasH);
      } else {
        ctx.fillStyle = '#202226';
        ctx.fillRect(0, 0, atlasW, atlasH);
      }
      for (const e of this.entries) {
        if (e.fallbackBg && !this.transparentBg) {
          ctx.fillStyle = e.fallbackBg;
          ctx.fillRect(e.px - pad * 0.5, e.py - pad * 0.5, e.drawW + pad, e.drawH + pad);
        }
        if (typeof ctx.drawImage === 'function') {
          // Extrude edge pixels by 1-2px to guard mipmap borders
          ctx.drawImage(e.canvas, e.px, e.py, e.drawW, e.drawH);
        }
      }
    }

    for (const e of this.entries) {
      e.uMin = (e.px + 0.5) / atlasW;
      e.uMax = (e.px + e.drawW - 0.5) / atlasW;
      // CanvasTexture uses flipY = true, so py=0 maps to v=1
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

function loadTiledTexture(relPath, repeatX = 1, repeatY = 1, isColor = false) {
  return getSharedMapSynthTexture(relPath, repeatX, repeatY, isColor);
}

function createSignCanvasTexture(bg, fg, borderCol, title, subtitle, w = 512, h = 160, noBorder = false) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural vertical sheen
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(255,255,255,0.08)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (!noBorder && borderCol) {
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = Math.max(5, Math.round(h * 0.045));
    ctx.strokeRect(8, 8, w - 16, h - 16);

    ctx.strokeStyle = borderCol;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, w - 32, h - 32);
    ctx.globalAlpha = 1.0;
  }

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(h * (subtitle ? 0.34 : 0.44))}px "Noto Sans JP", "Hiragino Sans", sans-serif`;
  ctx.fillText(title, w * 0.5, subtitle ? h * 0.41 : h * 0.52, w - 40);

  if (subtitle) {
    ctx.globalAlpha = 0.9;
    ctx.font = `700 ${Math.round(h * 0.175)}px "Noto Sans JP", "Hiragino Sans", sans-serif`;
    ctx.fillText(subtitle, w * 0.5, h * 0.74, w - 44);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createVerticalSignTexture(bg, fg, borderCol, lines, w = 128, h = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (borderCol) {
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, w - 12, h - 12);
  }

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const cols = lines.length;
  for (let c = 0; c < cols; c++) {
    const str = lines[c];
    const cx = w * (1 - (c + 0.5) / cols);
    const step = (h - 56) / Math.max(1, str.length);
    const fontSize = Math.min(Math.round((w / cols) * 0.62), Math.round(step * 0.86));
    ctx.font = `900 ${fontSize}px "Noto Sans JP", "Hiragino Sans", serif`;
    for (let i = 0; i < str.length; i++) {
      ctx.fillText(str[i], cx, 32 + step * (i + 0.5));
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createNoboriTexture(bg, fg, accent, text, w = 128, h = 384) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, w, 26);
  ctx.fillRect(0, h - 22, w, 22);

  // Subtle cloth shading
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.12)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.08)');
  g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  const step = (h - 76) / Math.max(1, chars.length);
  const fSize = Math.min(64, Math.round(step * 0.86));
  ctx.font = `900 ${fSize}px "Noto Sans JP", sans-serif`;
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, w * 0.5, 42 + step * (idx + 0.5));
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createNorenTexture(bg, fg, text, panels = 4, w = 512, h = 160) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle linen weave
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 4) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Split gaps between noren curtains
  const pw = w / panels;
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  for (let i = 1; i < panels; i++) {
    ctx.fillRect(i * pw - 3, h * 0.24, 6, h * 0.76);
  }

  // Subtle top hanging sleeve seam
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 0, w, h * 0.12);

  // Text distributed across panels
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  ctx.font = `900 ${Math.round(h * 0.42)}px "Noto Sans JP", serif`;
  if (chars.length <= panels) {
    chars.forEach((ch, idx) => {
      const pIdx = Math.floor(idx + (panels - chars.length) * 0.5);
      ctx.fillText(ch, (pIdx + 0.5) * pw, h * 0.56);
    });
  } else {
    ctx.fillText(text, w * 0.5, h * 0.56, w - 48);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function drawAoiMon(ctx, cx, cy, r, strokeCol, fillCol) {
  ctx.save();
  ctx.translate(cx, cy);

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  if (fillCol) {
    ctx.fillStyle = fillCol;
    ctx.fill();
  }
  ctx.lineWidth = Math.max(2, r * 0.14);
  ctx.strokeStyle = strokeCol;
  ctx.stroke();

  // Three stylized Tokugawa hollyhock (葵) heart-leaves converging inward
  ctx.fillStyle = strokeCol;
  for (let k = 0; k < 3; k++) {
    ctx.save();
    ctx.rotate((k * Math.PI * 2) / 3 + Math.PI / 6);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.12);
    ctx.bezierCurveTo(r * 0.42, -r * 0.18, r * 0.48, -r * 0.68, 0, -r * 0.72);
    ctx.bezierCurveTo(-r * 0.48, -r * 0.68, -r * 0.42, -r * 0.18, 0, -r * 0.12);
    ctx.fill();
    // Leaf inner vein
    ctx.strokeStyle = fillCol || '#1a1510';
    ctx.lineWidth = Math.max(1.5, r * 0.045);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.22);
    ctx.lineTo(0, -r * 0.56);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function createAoiMonMedallionTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#2d3136';
  ctx.fillRect(0, 0, size, size);
  drawAoiMon(ctx, size * 0.5, size * 0.5, size * 0.44, '#e2be4a', '#24272c');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createAoiMakuTexture(w = 512, h = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Crisp ceremonial white temple entry curtain (幕) with Tokugawa Aoi-mon crests
  ctx.fillStyle = '#f2eee4';
  ctx.fillRect(0, 0, w, h);

  // Subtle top & bottom woven bands (dark espresso/gold)
  ctx.fillStyle = '#28221d';
  ctx.fillRect(0, 0, w, h * 0.14);
  ctx.fillStyle = '#d8b343';
  ctx.fillRect(0, h * 0.13, w, h * 0.04);
  ctx.fillRect(0, h * 0.91, w, h * 0.04);

  // Vertical fabric pleat shading
  for (let i = 0; i < 16; i++) {
    const x0 = (i / 16) * w;
    const x1 = ((i + 1) / 16) * w;
    const p = ctx.createLinearGradient(x0, 0, x1, 0);
    p.addColorStop(0, 'rgba(0,0,0,0.08)');
    p.addColorStop(0.5, 'rgba(255,255,255,0.06)');
    p.addColorStop(1, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = p;
    ctx.fillRect(x0, h * 0.14, x1 - x0, h * 0.86);
  }

  // Row of golden/indigo Aoi-mon crests
  for (let i = 0; i < 5; i++) {
    const cx = w * ((i + 0.5) / 5);
    drawAoiMon(ctx, cx, h * 0.54, h * 0.25, '#2b241d', '#e4c356');
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSanomaruWelcomeTexture(w = 256, h = 384) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Crisp bright welcome panel background
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, '#fffaf0');
  bgGrad.addColorStop(1, '#ffe8bc');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Decorative top & bottom crimson/gold festival bands
  ctx.fillStyle = '#c83428';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillRect(0, h - 54, w, 54);
  ctx.fillStyle = '#f2c14e';
  ctx.fillRect(0, 46, w, 6);
  ctx.fillRect(0, h - 60, w, 6);

  // Border frame
  ctx.strokeStyle = '#9b3a2c';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  // Header text
  ctx.fillStyle = '#fff9ee';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 26px "Noto Sans JP", sans-serif';
  ctx.fillText('ようこそ佐野へ！', w * 0.5, 25);

  const cx = w * 0.5;
  const cy = h * 0.49;

  // Stylized Sanomaru mascot silhouette: ramen bowl hat, imofurai skewer ears, smiling dog face
  // Twin imofurai skewer swords on back/ears
  ctx.strokeStyle = '#8b5a2b';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(cx - 58, cy - 82);
  ctx.lineTo(cx - 72, cy - 28);
  ctx.moveTo(cx + 58, cy - 82);
  ctx.lineTo(cx + 72, cy - 28);
  ctx.stroke();

  ctx.fillStyle = '#d48b35';
  for (const [sx, sy] of [
    [-62, -68],
    [-66, -50],
    [62, -68],
    [66, -50],
  ]) {
    ctx.beginPath();
    ctx.ellipse(cx + sx, cy + sy, 10, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Body (white fluffy coat with gold-trimmed navy hakama belt)
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#3a2e25';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 72, 54, 52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Waist sash & red crest dot
  ctx.fillStyle = '#1f446e';
  ctx.fillRect(cx - 46, cy + 68, 92, 16);
  ctx.fillStyle = '#e4b73c';
  ctx.fillRect(cx - 46, cy + 64, 92, 5);

  // Round white head
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 62, 54, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cheerful eyes, rosy cheeks, nose, smile
  ctx.fillStyle = '#241c17';
  ctx.beginPath();
  ctx.arc(cx - 21, cy - 4, 6.5, 0, Math.PI * 2);
  ctx.arc(cx + 21, cy - 4, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f28b82';
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.ellipse(cx - 35, cy + 10, 10, 6, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + 35, cy + 10, 10, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#241c17';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 8, 7, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#241c17';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(cx, cy + 16, 14, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  // Inverted ramen bowl hat (vermilion rim + soy-soup cream dome + blue meander)
  ctx.fillStyle = '#d43628';
  ctx.beginPath();
  ctx.ellipse(cx, cy - 36, 70, 26, 0, Math.PI, Math.PI * 2);
  ctx.lineTo(cx + 70, cy - 28);
  ctx.quadraticCurveTo(cx, cy - 18, cx - 70, cy - 28);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#3a2e25';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.fillStyle = '#f7efe0';
  ctx.beginPath();
  ctx.ellipse(cx, cy - 44, 58, 18, 0, Math.PI, Math.PI * 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2b5f8c';
  ctx.fillRect(cx - 56, cy - 46, 112, 6);

  // Footer text
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 26px "Noto Sans JP", sans-serif';
  ctx.fillText('さのまる', w * 0.5, h - 35);
  ctx.font = '700 16px "Noto Sans JP", sans-serif';
  ctx.fillStyle = '#ffe5a3';
  ctx.fillText('グッズ ・ 観光案内', w * 0.5, h - 13);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCityHallTileTexture(repeatX = 1, repeatY = 1) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  // Fine light warm-cream mortar background matching _2016_1_Sano_City_Hall_on_Jan_1_2016.jpg
  ctx.fillStyle = '#dac9bc';
  ctx.fillRect(0, 0, size, size);

  // Horizontal Japanese 二丁掛 terracotta ceramic tiles (wider than tall, fine coursing)
  const palette = ['#be8363', '#c99071', '#b17456', '#c48a6b', '#b87c5d', '#ce9778'];
  const cols = 8;
  const rows = 24;
  const cw = size / cols;
  const ch = size / rows;
  const gapX = 3.0;
  const gapY = 2.6;
  for (let r = 0; r < rows; r++) {
    const stagger = (r % 2) * cw * 0.5;
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + stagger;
      const y = r * ch;
      const h = Math.abs(Math.sin(r * 19.7 + (c + 2) * 43.3));
      const baseHex = palette[Math.floor(h * palette.length) % palette.length];
      ctx.fillStyle = baseHex;
      ctx.fillRect(x + gapX * 0.5, y + gapY * 0.5, cw - gapX, ch - gapY);
      // Subtle ceramic top highlight & lower shadow lip for realistic mortar depth
      ctx.fillStyle = 'rgba(255,244,232,0.14)';
      ctx.fillRect(x + gapX * 0.5, y + gapY * 0.5, cw - gapX, 2.0);
      ctx.fillStyle = 'rgba(72,40,26,0.16)';
      ctx.fillRect(x + gapX * 0.5, y + ch - gapY * 0.5 - 2.0, cw - gapX, 2.0);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeWorldTiledBox(w, h, d, tileSpanU = 2.2, tileSpanV = 2.2) {
  const geom = new THREE.BoxGeometry(w, h, d);
  const uv = geom.attributes.uv;
  // BoxGeometry face vertex order (4 verts per face): 0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z, 5:-Z
  const faceDims = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [fw, fh] = faceDims[f];
    const su = fw / tileSpanU;
    const sv = fh / tileSpanV;
    const base = f * 4;
    for (let i = 0; i < 4; i++) {
      uv.setXY(base + i, uv.getX(base + i) * su, uv.getY(base + i) * sv);
    }
  }
  uv.needsUpdate = true;
  return geom;
}

function createCityHallSkybannerTexture(w = 1024, h = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fafaf6';
  ctx.fillRect(0, 0, w, h);

  // Subtle top/bottom frame rule
  ctx.strokeStyle = '#c8c5be';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  // Small red/green-blue city emblem accents flanking the title (matching _2016_1_Sano_City_Hall_on_Jan_1_2016.jpg)
  ctx.fillStyle = '#c94032';
  ctx.beginPath();
  ctx.arc(w * 0.13, h * 0.5, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fafaf6';
  ctx.beginPath();
  ctx.arc(w * 0.13, h * 0.5, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1b66b2';
  ctx.beginPath();
  ctx.arc(w * 0.87, h * 0.5, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e0662a';
  ctx.beginPath();
  ctx.arc(w * 0.885, h * 0.44, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1d1f24';
  ctx.font = '900 72px "Noto Sans JP", "Hiragino Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = ['佐', '野', '市', '新', '庁', '舎'];
  chars.forEach((ch, i) => {
    ctx.fillText(ch, w * 0.24 + i * ((w * 0.52) / 5), h * 0.53);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createGraniteFlagstoneTexture(repeatX = 1, repeatY = 1) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  // Mortar seam groove color
  ctx.fillStyle = '#84867f';
  ctx.fillRect(0, 0, size, size);

  const slabColors = ['#c2c2ba', '#b8b8b0', '#cbcbc3', '#bebdb5', '#c6c5bd', '#b4b5ad'];
  const cols = 4;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;
  const gap = 3.5;

  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * cw * 0.5;
    for (let c = -1; c <= cols; c++) {
      const sx = c * cw + off;
      const sy = r * ch;
      const hash = Math.abs(Math.sin(r * 13.7 + (c + 3) * 29.1));
      ctx.fillStyle = slabColors[Math.floor(hash * slabColors.length) % slabColors.length];
      ctx.fillRect(sx + gap * 0.5, sy + gap * 0.5, cw - gap, ch - gap);
      // Subtle top/left chisel highlight
      ctx.fillStyle = 'rgba(255,255,250,0.16)';
      ctx.fillRect(sx + gap * 0.5, sy + gap * 0.5, cw - gap, 2.0);
    }
  }
  // Fine granite mineral speckle grain
  for (let i = 0; i < 3600; i++) {
    const px = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    const py = Math.abs(Math.sin(i * 78.233) * 19341.123) % 1;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(65,67,62,0.13)' : 'rgba(248,248,242,0.16)';
    ctx.fillRect(px * size, py * size, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCityHallFasciaTexture(w = 1024, h = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c9c5be';
  ctx.fillRect(0, 0, w, h);

  // Subtle precast concrete seam lines
  ctx.strokeStyle = 'rgba(110,106,99,0.28)';
  ctx.lineWidth = 2;
  for (let x = 128; x < w; x += 256) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Tri-color Sano City 'S' emblem (teal-green / blue / orange)
  const ex = w * 0.305;
  const ey = h * 0.5;
  ctx.save();
  ctx.translate(ex, ey);
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#1b8a5a';
  ctx.beginPath();
  ctx.arc(-2, -11, 15, Math.PI * 0.65, Math.PI * 1.92);
  ctx.stroke();
  ctx.strokeStyle = '#1b66b2';
  ctx.beginPath();
  ctx.arc(2, 11, 15, -Math.PI * 0.35, Math.PI * 0.92);
  ctx.stroke();
  ctx.fillStyle = '#e0662a';
  ctx.beginPath();
  ctx.arc(16, -2, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Dark bronze spaced lettering '佐 野 市 役 所'
  ctx.fillStyle = '#3c342d';
  ctx.font = '800 50px "Noto Sans JP", "Hiragino Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = ['佐', '野', '市', '役', '所'];
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, w * 0.375 + idx * 82, ey + 2);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createPartedMakuTexture(w = 1024, h = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Draped two-wing parted ceremonial curtain (opening as inverted V in the center)
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.beginPath();
    if (side < 0) {
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 0.495, 0);
      ctx.quadraticCurveTo(w * 0.36, h * 0.52, w * 0.14, h * 0.96);
      ctx.lineTo(0, h * 0.88);
    } else {
      ctx.moveTo(w, 0);
      ctx.lineTo(w * 0.505, 0);
      ctx.quadraticCurveTo(w * 0.64, h * 0.52, w * 0.86, h * 0.96);
      ctx.lineTo(w, h * 0.88);
    }
    ctx.closePath();
    ctx.fillStyle = '#ebe9e2';
    ctx.fill();

    ctx.clip();
    // Subtle soft fabric drape folds
    for (let i = 0; i < 9; i++) {
      const fx = side < 0 ? (i / 9) * w * 0.48 : w - (i / 9) * w * 0.48;
      const g = ctx.createLinearGradient(fx, 0, fx + side * 42, h * 0.35);
      g.addColorStop(0, 'rgba(0,0,0,0.09)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.08)');
      g.addColorStop(1, 'rgba(0,0,0,0.08)');
      ctx.fillStyle = g;
      ctx.fillRect(side < 0 ? 0 : w * 0.5, 0, w * 0.5, h);
    }
    // Thin top rod hem
    ctx.fillStyle = '#d3cfc6';
    ctx.fillRect(0, 0, w, 12);
    ctx.restore();
  }

  // Two large dark navy/indigo circular Tokugawa Aoi-mon crests (#1d2738)
  drawAoiMon(ctx, w * 0.23, h * 0.46, h * 0.29, '#1d2738', '#ebe9e2');
  drawAoiMon(ctx, w * 0.77, h * 0.46, h * 0.29, '#1d2738', '#ebe9e2');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createKaramonCarvingTexture(w = 512, h = 192) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Deep swirling blue cloud backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#1e354f');
  bg.addColorStop(1, '#122234');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Swirling cyan/teal cloud lines
  ctx.strokeStyle = '#4e96a8';
  ctx.lineWidth = 6;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    const y0 = 32 + i * 28;
    ctx.moveTo(16, y0);
    ctx.bezierCurveTo(w * 0.28, y0 - 24, w * 0.58, y0 + 26, w - 16, y0 - 8);
    ctx.stroke();
  }

  // Emerald carved foliage arcs
  ctx.fillStyle = '#3a8c5c';
  for (const [fx, fy, rx, ry, rot] of [
    [w * 0.28, h * 0.52, 68, 28, -0.35],
    [w * 0.72, h * 0.52, 68, 28, 0.35],
    [w * 0.4, h * 0.42, 48, 22, -0.55],
    [w * 0.6, h * 0.42, 48, 22, 0.55],
    [w * 0.5, h * 0.35, 36, 20, 0],
  ]) {
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#9fe0b0';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  // White, crimson, and gold polychrome chrysanthemums
  const drawMum = (mx, my, r, petalCol, centerCol) => {
    ctx.save();
    ctx.translate(mx, my);
    for (let k = 0; k < 14; k++) {
      ctx.rotate((Math.PI * 2) / 14);
      ctx.fillStyle = petalCol;
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.62, r * 0.22, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = centerCol;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawMum(w * 0.5, h * 0.58, 34, '#b82a2a', '#e4b842');
  drawMum(w * 0.33, h * 0.55, 28, '#f5f2e9', '#d8a632');
  drawMum(w * 0.67, h * 0.55, 28, '#f5f2e9', '#d8a632');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createBonjiRingTexture(w = 512, h = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#a4a8a8';
  ctx.fillRect(0, 0, w, h);

  // Subtle granite grain & 5 horizontal seam rings
  for (let i = 1; i < 5; i++) {
    const ry = (i / 5) * h;
    ctx.fillStyle = '#606464';
    ctx.fillRect(0, ry - 3, w, 5);
  }
  const glyphs = ['अ', 'व', 'र', 'ह', 'ख'];
  ctx.fillStyle = '#dfbb42';
  ctx.strokeStyle = '#9c7818';
  ctx.lineWidth = 2;
  ctx.font = '700 34px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let c = 0; c < 4; c++) {
    const cx = w * ((c + 0.5) / 4);
    glyphs.forEach((g, r) => {
      const cy = h * ((r + 0.5) / 5);
      ctx.fillText(g, cx, cy);
    });
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSanomaruDiecutTexture(w = 320, h = 480) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  const cx = w * 0.5;
  // White shaped die-cut backing card silhouette
  ctx.fillStyle = '#f8f9fa';
  ctx.strokeStyle = '#333638';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(cx - 122, h - 10);
  ctx.lineTo(cx + 122, h - 10);
  ctx.lineTo(cx + 122, h - 120);
  ctx.quadraticCurveTo(cx + 136, h - 220, cx + 108, h - 280);
  ctx.quadraticCurveTo(cx + 148, 128, cx + 102, 58);
  ctx.quadraticCurveTo(cx, 6, cx - 102, 58);
  ctx.quadraticCurveTo(cx - 148, 128, cx - 108, h - 280);
  ctx.quadraticCurveTo(cx - 136, h - 220, cx - 122, h - 120);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Imofurai skewer swords tucked into right hand
  ctx.save();
  ctx.translate(cx + 38, 290);
  ctx.rotate(0.45);
  ctx.strokeStyle = '#3b2e26';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-40, 20);
  ctx.lineTo(95, -20);
  ctx.stroke();
  ctx.fillStyle = '#eab642';
  for (const bx of [10, 38, 66]) {
    ctx.beginPath();
    ctx.ellipse(bx, -bx * 0.25, 19, 14, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#7e2a28';
  ctx.fillRect(-5, -14, 72, 10);
  ctx.restore();

  // Brown pleated hakama skirt
  ctx.fillStyle = '#8b7468';
  ctx.strokeStyle = '#2d2825';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(cx - 72, 272);
  ctx.lineTo(cx + 72, 272);
  ctx.lineTo(cx + 96, 366);
  ctx.lineTo(cx - 96, 366);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  for (const px of [-42, -16, 16, 42]) {
    ctx.beginPath();
    ctx.moveTo(cx + px * 0.72, 278);
    ctx.lineTo(cx + px, 364);
    ctx.stroke();
  }
  // Waist knot
  ctx.fillStyle = '#7d6558';
  ctx.fillRect(cx - 66, 268, 132, 16);
  ctx.strokeRect(cx - 66, 268, 132, 16);

  // Cute round head
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(cx, 178, 86, 72, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Golden ramen noodle bangs
  ctx.strokeStyle = '#c89e2e';
  ctx.lineWidth = 5;
  for (const nx of [-12, 0, 12]) {
    ctx.beginPath();
    ctx.moveTo(cx + nx, 126);
    ctx.quadraticCurveTo(cx + nx - 5, 140, cx + nx, 152);
    ctx.stroke();
  }

  // Eyes, pink cheeks, smile
  ctx.fillStyle = '#1e1c1a';
  ctx.beginPath();
  ctx.arc(cx - 32, 176, 10, 0, Math.PI * 2);
  ctx.arc(cx + 32, 176, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx - 35, 172, 3.2, 0, Math.PI * 2);
  ctx.arc(cx + 29, 172, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f29eb0';
  ctx.beginPath();
  ctx.ellipse(cx - 54, 198, 14, 9, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + 54, 198, 14, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1e1c1a';
  ctx.beginPath();
  ctx.ellipse(cx, 192, 9, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1e1c1a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx - 12, 204, 12, 0, Math.PI * 0.9);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + 12, 204, 12, Math.PI * 0.1, Math.PI);
  ctx.stroke();

  // Inverted white ramen bowl hat with red 'SANOSANOSAN' stripe
  ctx.fillStyle = '#fcfcfc';
  ctx.strokeStyle = '#2d2825';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(cx, 120, 104, 62, 0, Math.PI, Math.PI * 2);
  ctx.lineTo(cx + 104, 128);
  ctx.quadraticCurveTo(cx, 106, cx - 104, 128);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.fillStyle = '#d42e2a';
  ctx.font = '900 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.translate(cx, 96);
  ctx.rotate(-0.08);
  ctx.fillText('SANOSANOSAN', 0, 0);
  ctx.restore();

  // Base label '佐野ブランドキャラクター さのまる'
  ctx.fillStyle = '#222426';
  ctx.textAlign = 'center';
  ctx.font = '700 20px "Noto Sans JP", sans-serif';
  ctx.fillText('佐野ブランドキャラクター', cx, h - 78);
  ctx.font = '900 42px "Noto Sans JP", sans-serif';
  ctx.fillText('さのまる', cx, h - 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createBussanGlassDecalTexture(text, color = '#f2f3f5', w = 96, h = 384) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#243542';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  const step = (h - 32) / Math.max(1, chars.length);
  ctx.font = `900 ${Math.min(54, Math.round(step * 0.85))}px "Noto Sans JP", sans-serif`;
  chars.forEach((ch, i) => ctx.fillText(ch, w * 0.5, 16 + step * (i + 0.5)));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createWhiteNorenCrestTexture(panels = 7, w = 700, h = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f0eee8';
  ctx.fillRect(0, 0, w, h);

  // Top hanging rod sleeve seam
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(0, 0, w, 12);

  const pw = w / panels;
  for (let i = 0; i < panels; i++) {
    if (i > 0) {
      ctx.fillStyle = '#231c18';
      ctx.fillRect(i * pw - 3, 20, 6, h - 20);
    }
    const cx = (i + 0.5) * pw;
    const cy = h * 0.58;
    const r = Math.min(pw, h) * 0.31;
    ctx.strokeStyle = '#1f1d1b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#1f1d1b';
    ctx.font = `900 ${Math.round(r * 1.32)}px "Noto Sans JP", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('林', cx, cy + 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createAraiyaSignTexture(w = 1024, h = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#2f1f18';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#1d1410';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, w - 14, h - 14);

  // Top line '心楽し 新井屋の'
  ctx.fillStyle = '#f4f2ec';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 54px "Noto Sans JP", "Hiragino Mincho ProN", serif';
  ctx.fillText('心楽し 新井屋の', w * 0.52, h * 0.28);

  // Circled (林) crest
  ctx.strokeStyle = '#f4f2ec';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(w * 0.14, h * 0.66, 52, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = '900 66px "Noto Sans JP", serif';
  ctx.fillText('林', w * 0.14, h * 0.67);

  // Bold main line '味噌まんじゅう'
  ctx.font = '900 94px "Noto Sans JP", serif';
  ctx.fillText('味噌まんじゅう', w * 0.55, h * 0.68);

  // Small red square seal at bottom-right
  ctx.fillStyle = '#a82d26';
  ctx.fillRect(w - 72, h - 68, 38, 38);
  ctx.fillStyle = '#f4f2ec';
  ctx.font = '900 22px serif';
  ctx.fillText('林', w - 53, h - 48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createBrickTileTexture(baseHex, mortarHex, vertical = true, repeatX = 4, repeatY = 2) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = mortarHex;
  ctx.fillRect(0, 0, size, size);

  const base = new THREE.Color(baseHex);
  const cols = vertical ? 16 : 8;
  const rows = vertical ? 6 : 16;
  const cw = size / cols;
  const ch = size / rows;
  const gap = 2;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const off = (r % 2) * (vertical ? 0 : cw * 0.5);
      const offY = (c % 2) * (vertical ? ch * 0.5 : 0);
      const x = (c * cw + off) % size;
      const y = (r * ch + offY) % size;
      const v = (Math.sin(r * 19.3 + c * 37.7) * 0.5 + 0.5 - 0.5) * 0.12;
      const col = base.clone().offsetHSL(0, v * 0.25, v);
      ctx.fillStyle = `#${col.getHexString()}`;
      ctx.fillRect(x + gap * 0.5, y + gap * 0.5, cw - gap, ch - gap);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createClapboardTexture(baseHex = '#dfb8b4', lineHex = '#b58e8a', repeatX = 2, repeatY = 2) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const bands = 16;
  const bh = size / bands;
  for (let i = 0; i < bands; i++) {
    const y = i * bh;
    const g = ctx.createLinearGradient(0, y, 0, y + bh);
    g.addColorStop(0, baseHex);
    g.addColorStop(0.75, baseHex);
    g.addColorStop(1, lineHex);
    ctx.fillStyle = g;
    ctx.fillRect(0, y, size, bh);

    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, y + bh - 1.5, size, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createRibbedRoofTexture(
  baseHex = '#3d4347',
  seamHex = '#1e2226',
  ribs = 16,
  repeatX = 3,
  repeatY = 2,
) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const rw = size / ribs;
  for (let i = 0; i < ribs; i++) {
    const x = i * rw;
    const g = ctx.createLinearGradient(x, 0, x + rw, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.26)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.08)');
    g.addColorStop(0.65, 'rgba(255,255,255,0.04)');
    g.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, rw, size);

    ctx.fillStyle = seamHex;
    ctx.fillRect(x, 0, 2, size);
  }

  // Subtle horizontal tile courses
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < size; y += 32) {
    ctx.fillRect(0, y, size, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.ribbedRoofMeta = { baseHex, repeatX, repeatY };
  return tex;
}

function createLatticeTexture(bg = '#3d4440', bar = '#ece7dc', repeatX = 2, repeatY = 2) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = bar;
  const step = 16;
  for (let x = 0; x < size; x += step) {
    ctx.fillRect(x, 0, 4, size);
  }
  for (let y = 0; y < size; y += step * 2) {
    ctx.fillRect(0, y, size, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createClockFaceTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.46;

  const grad = ctx.createRadialGradient(cx, cy * 0.85, size * 0.04, cx, cy, r);
  grad.addColorStop(0, '#fffdf7');
  grad.addColorStop(0.88, '#f1ecde');
  grad.addColorStop(1, '#dfd6be');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#9c7834';
  ctx.lineWidth = size * 0.032;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(29,39,51,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.87, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI * 0.5;
    const isHour = i % 5 === 0;
    const r0 = isHour ? r * 0.72 : r * 0.81;
    const r1 = r * 0.87;
    ctx.strokeStyle = isHour ? '#1c2633' : '#505b68';
    ctx.lineWidth = isHour ? size * 0.022 : size * 0.008;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = '#1b2633';
  ctx.font = `800 ${Math.round(size * 0.125)}px "Noto Sans JP", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('12', cx, cy - r * 0.56);
  ctx.fillText('3', cx + r * 0.58, cy + 2);
  ctx.fillText('6', cx, cy + r * 0.58);
  ctx.fillText('9', cx - r * 0.58, cy + 2);

  ctx.fillStyle = '#7a5c24';
  ctx.font = `700 ${Math.round(size * 0.072)}px "Noto Sans JP", sans-serif`;
  ctx.fillText('SANO', cx, cy - r * 0.25, size * 0.45);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createNamakoWallTexture(w = 256, h = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#26292e';
  ctx.fillRect(0, 0, w, h);

  const step = 32;
  ctx.strokeStyle = '#ece7db';
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  for (let x = -h; x <= w + h; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h, h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + h, 0);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1.5;
  for (let x = -h; x <= w + h; x += step) {
    ctx.beginPath();
    ctx.moveTo(x + 4, 0);
    ctx.lineTo(x + h + 4, h);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 0.85);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCorrugatedSteelNormal(w = 64, h = 128) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const rib = Math.cos((y / h) * Math.PI * 36);
    const ny = THREE.MathUtils.clamp(rib * 0.28, -1, 1);
    const nz = Math.sqrt(Math.max(0.01, 1 - ny * ny));
    const gy = Math.round((ny * 0.5 + 0.5) * 255);
    const gz = Math.round((nz * 0.5 + 0.5) * 255);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i + 0] = 128;
      data[i + 1] = gy;
      data[i + 2] = gz;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an authentic concave curved Japanese kawara/copper hipped roof (寄棟/入母屋 silhouette)
 * with upturned eaves corners (反り) and a flat central ridge line.
 */
function createCurvedJapaneseRoofGeometry(
  width,
  depth,
  height,
  flair = 0.28,
  segU = 10,
  segV = 6,
  curvePow = 1.48,
  uScaleOverride = null,
  ridgeHalfXOverride = null,
) {
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const ridgeHalfX = ridgeHalfXOverride !== null ? ridgeHalfXOverride : Math.max(0.18, halfW - halfD * 0.72);

  const positions = [];
  const uvs = [];
  const indices = [];

  const evalPoint = (side, u, v) => {
    const curveY = height * Math.pow(1 - v, curvePow);
    let x = 0;
    let z = 0;
    const cornerFactor = Math.pow(Math.abs(u * 2 - 1), 2.4) * Math.pow(v, 2.0);

    if (side === 0) {
      const rx = THREE.MathUtils.lerp(-ridgeHalfX, ridgeHalfX, u);
      const ex = THREE.MathUtils.lerp(-halfW, halfW, u);
      x = THREE.MathUtils.lerp(rx, ex, v);
      z = v * halfD;
    } else if (side === 1) {
      const rx = THREE.MathUtils.lerp(ridgeHalfX, -ridgeHalfX, u);
      const ex = THREE.MathUtils.lerp(halfW, -halfW, u);
      x = THREE.MathUtils.lerp(rx, ex, v);
      z = -v * halfD;
    } else if (side === 2) {
      const ez = THREE.MathUtils.lerp(halfD, -halfD, u);
      x = THREE.MathUtils.lerp(ridgeHalfX, halfW, v);
      z = THREE.MathUtils.lerp(0, ez, v);
    } else {
      const ez = THREE.MathUtils.lerp(-halfD, halfD, u);
      x = THREE.MathUtils.lerp(-ridgeHalfX, -halfW, v);
      z = THREE.MathUtils.lerp(0, ez, v);
    }

    const y = curveY + flair * cornerFactor;
    return [x, y, z];
  };

  let vOffset = 0;
  for (let side = 0; side < 4; side++) {
    const uSteps = side < 2 ? segU : Math.max(6, Math.round(segU * 0.7));
    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      for (let iu = 0; iu <= uSteps; iu++) {
        const u = iu / uSteps;
        const [x, y, z] = evalPoint(side, u, v);
        positions.push(x, y, z);
        const uMul =
          uScaleOverride !== null
            ? side < 2
              ? uScaleOverride
              : uScaleOverride * (depth / width)
            : side < 2
              ? width * 0.25
              : depth * 0.25;
        const vMul = uScaleOverride !== null ? depth * 0.14 : depth * 0.25;
        uvs.push(u * uMul, v * vMul);
      }
    }
    const stride = uSteps + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < uSteps; iu++) {
        const a = vOffset + iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    vOffset += (segV + 1) * stride;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  const normAttr = geom.attributes.normal;
  for (let i = 0; i < normAttr.count; i++) {
    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);
    if (
      !Number.isFinite(nx) ||
      !Number.isFinite(ny) ||
      !Number.isFinite(nz) ||
      nx * nx + ny * ny + nz * nz < 1e-4
    ) {
      normAttr.setXYZ(i, 0, 1, 0);
    }
  }
  normAttr.needsUpdate = true;
  return geom;
}

/**
 * Generates a gabled Japanese/Western roof prism running along X with optional eave curve.
 */
function createGabledRoofMesh(width, depth, height, mat, gableMat = null) {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-depth * 0.5, 0);
  shape.lineTo(0, height);
  shape.lineTo(depth * 0.5, 0);
  shape.closePath();

  const extrudeGeom = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  extrudeGeom.translate(0, 0, -width * 0.5);
  extrudeGeom.rotateY(Math.PI * 0.5);

  const roofSlopeLen = Math.hypot(depth * 0.5, height) + 0.35;
  const slopeAngle = Math.atan2(height, depth * 0.5);

  const body = new THREE.Mesh(extrudeGeom, gableMat || mat);
  g.add(body);

  // Two crisp sloped outer roof planes so ribbed textures run downhill cleanly
  const planeGeom = new THREE.BoxGeometry(width + 0.48, 0.16, roofSlopeLen);
  for (const s of [-1, 1]) {
    const slope = new THREE.Mesh(planeGeom, mat);
    slope.position.set(0, height * 0.5 + 0.08, s * depth * 0.25);
    slope.rotation.x = s * slopeAngle;
    g.add(slope);
  }
  return g;
}

/**
 * Adds a row of traditional projecting roof rafters (垂木) along the underside eaves of a Japanese roof.
 */
function addRafterEaves(parent, width, depth, yPos, mat, spacing = 0.72, rafterH = 0.11, rafterW = 0.09) {
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const countX = Math.max(4, Math.floor(width / spacing));
  const countZ = Math.max(4, Math.floor(depth / spacing));

  const geomFB = new THREE.BoxGeometry(rafterW, rafterH, 1.05);
  const geomLR = new THREE.BoxGeometry(1.05, rafterH, rafterW);

  for (let i = 1; i < countX; i++) {
    const x = -halfW + (i / countX) * width;
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(geomFB, mat);
      r.position.set(x, yPos, s * (halfD - 0.35));
      r.rotation.x = s * 0.22;
      r.userData.noShadowCast = true;
      parent.add(r);
    }
  }
  for (let i = 1; i < countZ; i++) {
    const z = -halfD + (i / countZ) * depth;
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(geomLR, mat);
      r.position.set(s * (halfW - 0.35), yPos, z);
      r.rotation.z = -s * 0.22;
      r.userData.noShadowCast = true;
      parent.add(r);
    }
  }
}

function addNoboriFlag(
  parent,
  x,
  y,
  z,
  yaw,
  bg,
  fg,
  accent,
  text,
  poleMat,
  flagMeshes,
  phaseSeed = 0,
  noboriAtlas = null,
  noboriEntries = null,
) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 2.55, 6), poleMat);
  pole.position.set(x, y + 1.27, z);
  pole.userData.noShadowCast = true;
  parent.add(pole);

  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.62, 6), poleMat);
  arm.rotation.z = Math.PI * 0.5;
  arm.position.set(x + Math.cos(yaw) * 0.3, y + 2.48, z - Math.sin(yaw) * 0.3);
  arm.rotation.y = yaw;
  arm.userData.noShadowCast = true;
  parent.add(arm);

  const tex = createNoboriTexture(bg, fg, accent, text);
  if (noboriAtlas && noboriEntries) {
    const entry = noboriAtlas.add(tex.image, bg);
    tex.dispose();
    noboriEntries.push({
      parent,
      x: x + Math.cos(yaw) * 0.31,
      y: y + 1.6,
      z: z - Math.sin(yaw) * 0.31,
      baseYaw: yaw,
      phase: phaseSeed,
      amp: 0.12,
      entry,
    });
    return;
  }

  // Two back-to-back FrontSide faces so kanji reads forward (non-mirrored) from BOTH sides
  const fMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, side: THREE.FrontSide });
  const flagGroup = new THREE.Group();
  flagGroup.position.set(x + Math.cos(yaw) * 0.31, y + 1.6, z - Math.sin(yaw) * 0.31);
  flagGroup.rotation.y = yaw;
  flagGroup.userData.dynamic = true;
  const front = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 1.72, 2, 1), fMat);
  front.position.z = 0.004;
  front.userData.skipGtao = true;
  front.userData.noShadowCast = true;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 1.72, 2, 1), fMat);
  back.rotation.y = Math.PI;
  back.position.z = -0.004;
  back.userData.skipGtao = true;
  back.userData.noShadowCast = true;
  flagGroup.add(front, back);
  parent.add(flagGroup);
  flagMeshes.push({ mesh: flagGroup, baseYaw: yaw, phase: phaseSeed, amp: 0.12 });
}

export class SanoLandmarks {
  constructor(scene, terrain, cityManager, meta) {
    this.scene = scene;
    this.terrain = terrain;
    this.cityManager = cityManager;
    this.meta = meta;

    this.group = new THREE.Group();
    this.group.name = 'SanoHeroLandmarks';
    this.scene.add(this.group);

    this.emissiveMaterials = [];
    this.lanternSwayGroups = [];
    this.flagMeshes = [];
    this.clockHands = [];
    this.beaconMaterials = [];
    this.trainGroup = null;
    this.trainPhase = 0;
    this.animTime = 0;

    // Shared canvas atlases for non-repeating signs, static decals, and nobori banners
    this.signAtlas = new CanvasAtlas(2048, 8, true);
    this.decalAtlas = new CanvasAtlas(1024, 8, true);
    this.noboriAtlas = new CanvasAtlas(1024, 8, true);
    this.cutoutAtlas = new CanvasAtlas(1024, 8, true, true);
    this._noboriEntries = [];
    this._noboriBatches = [];
    this._lanternInstances = null;
    this._clockHandInstances = null;
    this._cityFlagInstances = null;
    this._cullEntries = [];
    this._tempMatrix = new THREE.Matrix4();
    this._tempMatrix2 = new THREE.Matrix4();
    this._tempQuat = new THREE.Quaternion();
    this._tempEuler = new THREE.Euler();
    this._tempPos = new THREE.Vector3();
    this._tempScale = new THREE.Vector3(1, 1, 1);

    // Shared MapSynth micro-surface PBR normal/roughness maps (relative URLs for GH Pages!)
    this.texPaverNor = loadTiledTexture('textures/mapsynth/paver_nor.webp', 3, 3);
    this.texPaverNorFine = loadTiledTexture('textures/mapsynth/paver_nor.webp', 6, 4);
    this.texPaverRough = loadTiledTexture('textures/mapsynth/paver_rough.webp', 3, 3);
    this.texFacadeNor = loadTiledTexture('textures/mapsynth/facade_nor.webp', 4, 2);
    this.texBarkNor = loadTiledTexture('textures/mapsynth/bark_nor.webp', 1.5, 3);
    this.texGrassNor = loadTiledTexture('textures/mapsynth/grass_nor.webp', 4, 4);
    this.texAsphaltNor = loadTiledTexture('textures/mapsynth/asphalt_nor.webp', 2, 12);

    // Procedural architectural surface textures
    this.texRoofRibbed = createRibbedRoofTexture('#ffffff', '#686868', 16, 1, 1);
    this.texKawaraDark = createRibbedRoofTexture('#343940', '#181b1f', 18, 4, 2);
    this.texKawaraCharcoal = createRibbedRoofTexture('#2d3136', '#15181c', 20, 4, 2);
    this.texHondoKawara = createRibbedRoofTexture('#4f565f', '#191c22', 12, 1, 1);
    this.texGraniteFlagstone = createGraniteFlagstoneTexture(1, 1);
    this.texVerdigris = createRibbedRoofTexture('#4b6f6a', '#2c4642', 16, 4, 2);
    this.texVerdigrisBright = createRibbedRoofTexture('#2e4e44', '#1d342d', 18, 4, 2);
    this.texVerdigrisSoft = createRibbedRoofTexture('#8fb29d', '#5c7a69', 16, 4, 2);
    this.texBussanBrick = createBrickTileTexture('#aa6b44', '#c9bdb2', true, 6, 2);
    this.texPalportBrick = createBrickTileTexture('#c89c78', '#dcd5c9', true, 4, 2);
    this.texCityHallTile = createCityHallTileTexture(1, 1);
    this.texSanomaruBrick = createBrickTileTexture('#a85c44', '#d8cbbd', false, 3, 2);
    this.texChurchClapboard = createClapboardTexture('#dfb8b4', '#b88f8b', 3, 2);
    this.texLattice = createLatticeTexture('#3d2f24', '#8e7864', 4, 3);

    this.cityManager?.registerCustomHeroIds?.(
      [1, 10, 27, 53, 90, 99, 223, 466, 484, 503, 1582, 2141, 2511, 3080, 3696, 4274, 4488, 4621],
      { keepFootprintCollider: false },
    );

    this._buildAll();
    this._finalizeAtlasesAndDynamicBatches();
    this._applyRealTimeShadows();
    this._batchAllSubgroups();
    this._initCullingEntries();
  }

  _registerAtlasMat(atlas, tex, fallbackBg = null, matProps = {}) {
    const entry = atlas.add(tex.image, fallbackBg);
    tex.dispose();
    const proxy = new THREE.MeshStandardMaterial(matProps);
    proxy.userData.atlasRef = { atlas, entry };
    return proxy;
  }

  _makeLitSignMat(bg, fg, border, title, sub, w = 512, h = 160, noBorder = false) {
    const tex = createSignCanvasTexture(bg, fg, border, title, sub, w, h, noBorder);
    return this._registerAtlasMat(this.signAtlas, tex, bg, {
      color: '#ffffff',
      roughness: 0.36,
      metalness: 0.05,
    });
  }

  _buildAll() {
    this._buildRailwaysAndTrain();
    // Note: Sano Station / Palport / South Plaza are now built by SanoStationPlaza (stationPlaza.js)
    this._buildSanoCityHallAndSanomaru();
    this._buildNttSanoBuilding();
    this._buildReiheishiHeritageAndRamen();
    this._buildOhashiBridge();
    this._buildSanoChurch();
    this._buildSanoYakuyokeDaishiAndBussankan();
    this._buildShiroyamaPark();
  }

  _finalizeAtlasesAndDynamicBatches() {
    const signMat = this.signAtlas.build({
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.22,
      useEmissiveMap: true,
      roughness: 0.34,
      metalness: 0.05,
    });
    if (signMat) {
      this.emissiveMaterials.push({ mat: signMat, day: 0.14, night: 0.96 });
    }

    this.decalAtlas.build({
      roughness: 0.62,
      metalness: 0.16,
      side: THREE.FrontSide,
    });

    this.cutoutAtlas.build({
      alphaTest: 0.5,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });

    const noboriMat = this.noboriAtlas.build({
      roughness: 0.72,
      side: THREE.FrontSide,
    });

    // Build 1 single dynamic BufferGeometry mesh per parent for all nobori flags sharing noboriAtlas.
    // Each flag uses two back-to-back FrontSide planes (+0.004 / -0.004 rotated PI) so kanji reads
    // forward (non-mirrored) from BOTH viewing sides with accurate outward normals.
    if (noboriMat && this._noboriEntries.length > 0) {
      const byParent = new Map();
      for (const e of this._noboriEntries) {
        if (!byParent.has(e.parent)) byParent.set(e.parent, []);
        byParent.get(e.parent).push(e);
      }
      for (const [parent, list] of byParent) {
        const parts = [];
        const records = [];
        let vertOffset = 0;
        for (const e of list) {
          const gFront = new THREE.PlaneGeometry(0.58, 1.72, 2, 1);
          const ngFront = gFront.index ? gFront.toNonIndexed() : gFront.clone();
          gFront.dispose();
          remapUvToRect(ngFront, e.entry);
          ngFront.translate(0, 0, 0.004);

          const gBack = new THREE.PlaneGeometry(0.58, 1.72, 2, 1);
          const ngBack = gBack.index ? gBack.toNonIndexed() : gBack.clone();
          gBack.dispose();
          ngBack.rotateY(Math.PI);
          remapUvToRect(ngBack, e.entry);
          ngBack.translate(0, 0, -0.004);

          const ng = mergeGeometries([ngFront, ngBack], false);
          ngFront.dispose();
          ngBack.dispose();

          const pos = ng.attributes.position;
          const localCoords = new Float32Array(pos.array);
          const vertCount = pos.count;
          ng.translate(e.x, e.y, e.z);
          parts.push(ng);
          records.push({
            cx: e.x,
            cy: e.y,
            cz: e.z,
            baseYaw: e.baseYaw,
            phase: e.phase,
            amp: e.amp,
            vertOffset,
            vertCount,
            localCoords,
          });
          vertOffset += vertCount;
        }
        const merged = mergeGeometries(parts, false);
        for (const g of parts) g.dispose();
        if (merged) {
          const mesh = new THREE.Mesh(merged, noboriMat);
          mesh.userData.dynamic = true;
          mesh.userData.skipGtao = true;
          mesh.userData.noShadowCast = true;
          mesh.frustumCulled = false;
          parent.add(mesh);
          this._noboriBatches.push({ parent, mesh, records });
        }
      }
    }
  }

  /**
   * Enable crisp grounded real-time shadows across all solid architectural meshes.
   * Skips transparent glass, glow planes/sprites, thin wires, and flat ground paving casters.
   */
  _applyRealTimeShadows() {
    this.group.traverse((obj) => {
      if (!obj.isMesh && !obj.isInstancedMesh) return;
      if (obj.isPoints || obj.isLine || obj.isSprite) return;

      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const isTransparent = !!(mat && mat.transparent && mat.opacity < 0.9);
      const isFlatGround = !!obj.userData.noShadowCast;

      if (isTransparent) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.userData.skipGtao = true;
        return;
      }

      if (obj.isInstancedMesh) {
        obj.castShadow = !isFlatGround;
        obj.receiveShadow = true;
        return;
      }

      if (isFlatGround) {
        obj.castShadow = false;
        obj.receiveShadow = true;
        return;
      }

      obj.castShadow = true;
      obj.receiveShadow = true;
    });
  }

  _batchAllSubgroups() {
    for (const sg of this.group.children) {
      if (sg.isGroup) this._batchStaticSubgroup(sg);
    }
    // Batch the 123 static child meshes inside the moving trainGroup as well,
    // keeping trainGroup itself tagged dynamic so it translates smoothly as one unit.
    if (this.trainGroup) {
      this._batchStaticSubgroup(this.trainGroup);
    }
  }

  _batchStaticSubgroup(subgroup) {
    subgroup.updateWorldMatrix(true, true);
    const invSubgroupWorld = new THREE.Matrix4().copy(subgroup.matrixWorld).invert();
    const relMat = new THREE.Matrix4();

    const animatedMatSet = new Set([
      ...this.emissiveMaterials.map((e) => e.mat.uuid),
      ...this.beaconMaterials.map((m) => m.uuid),
    ]);

    // Check dynamic ancestors strictly below subgroup so trainGroup can be batched internally
    const isUnderDynamicBelow = (obj) => {
      let cur = obj;
      while (cur && cur !== subgroup) {
        if (cur.userData && cur.userData.dynamic === true) return true;
        cur = cur.parent;
      }
      return false;
    };

    const candidates = [];
    subgroup.traverse((obj) => {
      if (!obj.isMesh || obj.isInstancedMesh || obj.isPoints || obj.isLine || obj.isSprite) return;
      if (Array.isArray(obj.material)) return;
      if (isUnderDynamicBelow(obj)) return;
      candidates.push(obj);
    });

    const buckets = new Map();
    const proxyDisposables = new Set();

    for (const mesh of candidates) {
      let mat = mesh.material;
      let atlasEntry = null;
      let isSignAtlas = false;
      let isDecalAtlas = false;
      let isCutoutAtlas = false;
      if (mat.userData && mat.userData.atlasRef) {
        const ref = mat.userData.atlasRef;
        proxyDisposables.add(mat);
        mat = ref.atlas.material;
        atlasEntry = ref.entry;
        isSignAtlas = ref.atlas === this.signAtlas;
        isDecalAtlas = ref.atlas === this.decalAtlas;
        isCutoutAtlas = ref.atlas === this.cutoutAtlas;
      }

      // Thin mounted signs/plaques/decals/cutouts never need to cast separate shadow-pass draw calls
      const castShadow = isSignAtlas || isDecalAtlas || isCutoutAtlas ? false : Boolean(mesh.castShadow);
      const receiveShadow = Boolean(mesh.receiveShadow);
      const skipGtao = isDecalAtlas || isCutoutAtlas ? false : Boolean(mesh.userData.skipGtao);
      let shadowZone = '';
      if (castShadow) {
        let cur = mesh;
        while (cur && cur !== subgroup) {
          if (cur.userData && cur.userData.shadowZone) {
            shadowZone = String(cur.userData.shadowZone);
            break;
          }
          cur = cur.parent;
        }
      }
      const flagKey = `${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}|${skipGtao ? 1 : 0}|${shadowZone}`;

      let key;
      let baseKey = '';
      let useVertexColor = false;
      let sharedMat = mat;
      let vcMeta = null;
      let ribbedMeta = null;

      if (isSignAtlas || isDecalAtlas || isCutoutAtlas) {
        baseKey = `ATLAS|${mat.uuid}`;
        key = `${baseKey}|${flagKey}`;
      } else if (
        mat.isMeshStandardMaterial &&
        !animatedMatSet.has(mat.uuid) &&
        mat.map &&
        mat.map.userData &&
        mat.map.userData.ribbedRoofMeta &&
        !mat.emissiveMap &&
        !mat.transparent
      ) {
        ribbedMeta = mat.map.userData.ribbedRoofMeta;
        useVertexColor = true;
        baseKey = `RIBBED|${mat.side}`;
        key = `${baseKey}|${flagKey}`;
        vcMeta = { isMetal: false, side: mat.side, isRibbedRoof: true };
        sharedMat = null;
      } else if (
        mat.isMeshStandardMaterial &&
        !animatedMatSet.has(mat.uuid) &&
        !mat.map &&
        !mat.emissiveMap &&
        !mat.transparent &&
        (!mat.emissive || mat.emissive.getHex() === 0)
      ) {
        const isMetal = mat.metalness >= 0.45;
        useVertexColor = true;
        baseKey = `VC|${isMetal ? 'M' : 'D'}|${mat.side}`;
        key = `${baseKey}|${flagKey}`;
        vcMeta = { isMetal, side: mat.side };
        sharedMat = null;
      } else if (
        mat.isMeshStandardMaterial &&
        animatedMatSet.has(mat.uuid) &&
        !mat.map &&
        !mat.emissiveMap &&
        !mat.transparent
      ) {
        const isMetal = mat.metalness >= 0.45;
        const emBright = mat.emissive && mat.emissive.getHex() > 0xaaaaaa ? 'B' : 'W';
        const emEntry = this.emissiveMaterials.find((e) => e.mat === mat);
        if (emEntry && !this.beaconMaterials.includes(mat)) {
          useVertexColor = true;
          baseKey = `VC_EM|${isMetal ? 'M' : 'D'}|${emBright}`;
          key = `${baseKey}|${flagKey}`;
          vcMeta = {
            isMetal,
            side: mat.side,
            emissive: mat.emissive,
            day: emEntry.day,
            night: emEntry.night,
            roughness: mat.roughness,
            metalness: mat.metalness,
          };
          sharedMat = null;
        } else {
          baseKey = `MAT|${mat.uuid}`;
          key = `${baseKey}|${flagKey}`;
        }
      } else {
        baseKey = `MAT|${mat.uuid}`;
        key = `${baseKey}|${flagKey}`;
      }

      if (!buckets.has(key)) {
        buckets.set(key, {
          baseKey,
          items: [],
          mat: sharedMat,
          useVertexColor,
          vcMeta,
          castShadow,
          receiveShadow,
          skipGtao,
          shadowZone,
        });
      }
      buckets
        .get(key)
        .items.push({ mesh, rawMat: mesh.material, atlasEntry, ribbedMeta, flipDoubleSide: false });
    }

    // Coalesce unzoned castShadow=0 buckets into matching castShadow=1 buckets to cut draw calls
    for (const [k, b] of Array.from(buckets.entries())) {
      if (b.castShadow || b.shadowZone !== '') continue;
      if (!b.useVertexColor) continue;
      const targetKey = `${b.baseKey}|1|${b.receiveShadow ? 1 : 0}|${b.skipGtao ? 1 : 0}|`;
      if (buckets.has(targetKey)) {
        buckets.get(targetKey).items.push(...b.items);
        buckets.delete(k);
        continue;
      }
      // For Daishi tiny unzoned non-shadow ribbed roof pieces, fold each item into the nearest
      // zoned ribbed roof bucket whose combined bounding-box radius stays <= 38m.
      if (b.vcMeta && b.vcMeta.isRibbedRoof) {
        const zonedCandidates = Array.from(buckets.values()).filter(
          (t) =>
            t !== b &&
            t.vcMeta &&
            t.vcMeta.isRibbedRoof &&
            t.vcMeta.side === b.vcMeta.side &&
            t.receiveShadow === b.receiveShadow &&
            t.skipGtao === b.skipGtao &&
            t.shadowZone !== '',
        );
        if (zonedCandidates.length > 0) {
          const tmpBox = new THREE.Box3();
          const remaining = [];
          const zoneBoxes = new Map();
          for (const z of zonedCandidates) {
            const zb = new THREE.Box3();
            for (const zit of z.items) {
              tmpBox.setFromObject(zit.mesh);
              zb.union(tmpBox);
            }
            zoneBoxes.set(z, zb);
          }
          for (const it of b.items) {
            tmpBox.setFromObject(it.mesh);
            let bestZone = null;
            let bestRad = Infinity;
            for (const z of zonedCandidates) {
              const zb = zoneBoxes.get(z);
              const union = zb.clone().union(tmpBox);
              const rad = Math.hypot(union.max.x - union.min.x, union.max.z - union.min.z) * 0.5;
              if (rad <= 37.5 && rad < bestRad) {
                bestRad = rad;
                bestZone = z;
              }
            }
            if (bestZone) {
              bestZone.items.push(it);
              zoneBoxes.get(bestZone).union(tmpBox);
            } else {
              remaining.push(it);
            }
          }
          if (remaining.length === 0) {
            buckets.delete(k);
          } else {
            b.items = remaining;
          }
        }
      }
    }

    // Fold DoubleSide VC buckets into matching FrontSide VC buckets with outward-wound backfaces
    for (const [k, b] of Array.from(buckets.entries())) {
      if (!b.useVertexColor || !b.vcMeta || b.vcMeta.isRibbedRoof || b.vcMeta.emissive) continue;
      if (b.vcMeta.side !== THREE.DoubleSide) continue;
      const fsBase = b.baseKey.replace(/\|2$/, '|0');
      const fsKey = `${fsBase}|${b.castShadow ? 1 : 0}|${b.receiveShadow ? 1 : 0}|${b.skipGtao ? 1 : 0}|${b.shadowZone}`;
      if (buckets.has(fsKey)) {
        const target = buckets.get(fsKey);
        for (const it of b.items) {
          target.items.push({ ...it, flipDoubleSide: true });
        }
        buckets.delete(k);
      }
    }

    const toRemove = [];
    for (const bucket of buckets.values()) {
      const { items, useVertexColor, vcMeta, castShadow, receiveShadow, skipGtao, shadowZone } = bucket;
      if (items.length < 2 && !items[0].atlasEntry && !useVertexColor) continue;

      const geoms = [];
      let hasAnyUv = false;
      let hasAnyColor = useVertexColor;

      // First pass: check attribute presence & clone/transform geometries
      let roughSum = 0;
      let metalSum = 0;
      let weightSum = 0;

      for (const { mesh, rawMat, atlasEntry, ribbedMeta, flipDoubleSide } of items) {
        const src = mesh.geometry;
        const g = src.index ? src.toNonIndexed() : src.clone();
        if (atlasEntry) remapUvToRect(g, atlasEntry);
        if (ribbedMeta && g.attributes.uv) {
          const uv = g.attributes.uv;
          for (let i = 0; i < uv.count; i++) {
            uv.setXY(i, uv.getX(i) * ribbedMeta.repeatX, uv.getY(i) * ribbedMeta.repeatY);
          }
          uv.needsUpdate = true;
        }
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
          const col = ribbedMeta
            ? new THREE.Color(ribbedMeta.baseHex)
            : rawMat.color || new THREE.Color('#ffffff');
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
        if (flipDoubleSide) {
          const back = g.clone();
          const bPos = back.attributes.position;
          const bNor = back.attributes.normal;
          const bUv = back.attributes.uv;
          const bCol = back.attributes.color;
          for (let i = 0; i < bPos.count; i += 3) {
            const i1 = i + 1;
            const i2 = i + 2;
            const px = bPos.getX(i1),
              py = bPos.getY(i1),
              pz = bPos.getZ(i1);
            bPos.setXYZ(i1, bPos.getX(i2), bPos.getY(i2), bPos.getZ(i2));
            bPos.setXYZ(i2, px, py, pz);
            if (bNor) {
              const nx = bNor.getX(i1),
                ny = bNor.getY(i1),
                nz = bNor.getZ(i1);
              bNor.setXYZ(i1, bNor.getX(i2), bNor.getY(i2), bNor.getZ(i2));
              bNor.setXYZ(i2, nx, ny, nz);
              for (let k = i; k < i + 3; k++) {
                bNor.setXYZ(k, -bNor.getX(k), -bNor.getY(k), -bNor.getZ(k));
              }
            }
            if (bUv) {
              const ux = bUv.getX(i1),
                uy = bUv.getY(i1);
              bUv.setXY(i1, bUv.getX(i2), bUv.getY(i2));
              bUv.setXY(i2, ux, uy);
            }
            if (bCol) {
              const r = bCol.getX(i1),
                gg = bCol.getY(i1),
                b = bCol.getZ(i1);
              bCol.setXYZ(i1, bCol.getX(i2), bCol.getY(i2), bCol.getZ(i2));
              bCol.setXYZ(i2, r, gg, b);
            }
          }
          geoms.push(back);
        }
      }

      // Normalize attributes strictly across every geometry in the bucket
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
        const avgRough = weightSum > 0 ? roughSum / weightSum : vcMeta.isMetal ? 0.34 : 0.74;
        const avgMetal = weightSum > 0 ? metalSum / weightSum : vcMeta.isMetal ? 0.72 : 0.06;
        if (vcMeta.isRibbedRoof) {
          finalMat = new THREE.MeshStandardMaterial({
            color: '#ffffff',
            map: this.texRoofRibbed,
            vertexColors: true,
            roughness: avgRough,
            metalness: avgMetal,
            side: vcMeta.side,
          });
        } else if (vcMeta.emissive) {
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
      if (shadowZone) mergedMesh.userData.shadowZone = shadowZone;
      subgroup.add(mergedMesh);

      for (const { mesh } of items) toRemove.push(mesh);
    }

    for (const mesh of toRemove) {
      if (mesh.parent) mesh.parent.remove(mesh);
    }

    // Prune now-empty static child Groups to keep scene traversal fast
    const pruneEmpty = (node) => {
      for (let i = node.children.length - 1; i >= 0; i--) {
        const child = node.children[i];
        if (child.isGroup && (!child.userData || child.userData.dynamic !== true)) {
          pruneEmpty(child);
          if (child.children.length === 0) node.remove(child);
        }
      }
    };
    pruneEmpty(subgroup);

    for (const pMat of proxyDisposables) pMat.dispose();
  }

  _initCullingEntries() {
    // [subgroupName, centerX, centerZ, cullDist, shadowDist]
    const specs = [
      ['NttSanoBuildingAndTower', -23.1, 397.1, 900, 38],
      ['SanoCityHall', -52.5, 204.5, 900, 38],
      ['ShiroyamaParkLandmarks', 0, -290, 900, 38],
      ['RailwaysAndTrain', 0, -58, 480, 38],
      ['ReiheishiHeritageAndRamen', -437.3, 280.0, 480, 38],
      ['OhashiBridge', -817.6, 267.8, 900, 38],
      ['SanoChurchHeritage', -102.56, 559.77, 480, 38],
      ['SanoYakuyokeDaishiAndBussankan', -650, 565, 480, 38],
    ];

    const byName = new Map();
    for (const sg of this.group.children) byName.set(sg.name, sg);

    const box = new THREE.Box3();
    const casterBox = new THREE.Box3();
    for (const [name, cx, cz, cullDist, shadowDist] of specs) {
      const sg = byName.get(name);
      if (!sg) continue;
      sg.updateWorldMatrix(true, true);
      const shadowCasters = [];
      const shadowCasterItems = [];
      sg.traverse((obj) => {
        if ((obj.isMesh || obj.isInstancedMesh) && obj.castShadow) {
          shadowCasters.push(obj);
          casterBox.setFromObject(obj);
          shadowCasterItems.push({
            mesh: obj,
            minX: Number.isFinite(casterBox.min.x) ? casterBox.min.x : cx,
            maxX: Number.isFinite(casterBox.max.x) ? casterBox.max.x : cx,
            minZ: Number.isFinite(casterBox.min.z) ? casterBox.min.z : cz,
            maxZ: Number.isFinite(casterBox.max.z) ? casterBox.max.z : cz,
          });
        }
      });
      box.setFromObject(sg);
      const minX = Number.isFinite(box.min.x) ? box.min.x : cx;
      const maxX = Number.isFinite(box.max.x) ? box.max.x : cx;
      const minZ = Number.isFinite(box.min.z) ? box.min.z : cz;
      const maxZ = Number.isFinite(box.max.z) ? box.max.z : cz;
      this._cullEntries.push({
        subgroup: sg,
        cx,
        cz,
        cullDist,
        shadowDist,
        minX,
        maxX,
        minZ,
        maxZ,
        shadowCasters,
        shadowCasterItems,
        usePerCasterShadowCull: name === 'SanoYakuyokeDaishiAndBussankan',
        shadowsOn: true,
      });
    }
  }

  _buildRailwaysAndTrain() {
    const railGroup = new THREE.Group();
    railGroup.name = 'RailwaysAndTrain';
    const ballastMat = new THREE.MeshStandardMaterial({
      color: '#5b564f',
      roughness: 0.94,
      normalMap: this.texAsphaltNor,
      normalScale: new THREE.Vector2(0.55, 0.55),
    });
    const tieMat = new THREE.MeshStandardMaterial({
      color: '#473629',
      roughness: 0.88,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.4, 0.4),
    });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#9ca5ad', metalness: 0.84, roughness: 0.26 });
    const gantryMat = new THREE.MeshStandardMaterial({ color: '#6b757d', metalness: 0.65, roughness: 0.42 });
    const wireMat = new THREE.MeshBasicMaterial({ color: '#2b3036' });
    const insulatorMat = new THREE.MeshStandardMaterial({ color: '#d8dee4', roughness: 0.35 });

    const railways = this.meta.railways || [];
    for (const path of railways) {
      for (let i = 0; i < path.length - 1; i++) {
        const [x0, z0] = path[i];
        const [x1, z1] = path[i + 1];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 1.0) continue;
        const mx = 0.5 * (x0 + x1);
        const mz = 0.5 * (z0 + z1);
        const my = this.terrain.getHeightAt(mx, mz) + 0.08;
        const yaw = Math.atan2(x1 - x0, z1 - z0);

        const bed = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.16, len + 0.35), ballastMat);
        bed.position.set(mx, my, mz);
        bed.rotation.y = yaw;
        bed.userData.noShadowCast = true;
        railGroup.add(bed);

        for (const offset of [-0.54, 0.54]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, len + 0.25), steelMat);
          rail.position.set(mx + Math.cos(yaw) * offset, my + 0.125, mz - Math.sin(yaw) * offset);
          rail.rotation.y = yaw;
          rail.userData.noShadowCast = true;
          railGroup.add(rail);
        }
      }
    }

    // Wooden railroad ties near Sano Station track segment (x: -110..110, z = -58)
    const tieGeom = new THREE.BoxGeometry(0.24, 0.09, 2.05);
    const tieCount = Math.floor(220 / 0.85);
    const ties = new THREE.InstancedMesh(tieGeom, tieMat, tieCount);
    ties.userData.noShadowCast = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tieCount; i++) {
      const tx = -110 + i * 0.85;
      dummy.position.set(tx, this.terrain.getHeightAt(tx, -58) + 0.15, -58);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ties.setMatrixAt(i, dummy.matrix);
    }
    ties.instanceMatrix.needsUpdate = true;
    railGroup.add(ties);

    // Overhead steel catenary gantries (架線柱・架線) along the Sano Station rail corridor
    const gantryFootMat = new THREE.MeshStandardMaterial({ color: '#9c9e9a', roughness: 0.85 });
    const gantryXs = [-168, -134, -100, -66, -34, 32, 66, 100, 134, 168];
    for (const gx of gantryXs) {
      const gy = this.terrain.getHeightAt(gx, -58);
      for (const gz of [-53.2, -65.2]) {
        const mast = new THREE.Mesh(new THREE.BoxGeometry(0.28, 7.6, 0.28), gantryMat);
        mast.position.set(gx, gy + 3.8, gz);
        railGroup.add(mast);
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.45, 0.56), gantryFootMat);
        foot.position.set(gx, gy + 0.22, gz);
        railGroup.add(foot);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 12.6), gantryMat);
      beam.position.set(gx, gy + 6.95, -59.2);
      railGroup.add(beam);

      // Ceramic insulator pendants over the main track
      const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.42, 8), insulatorMat);
      ins.position.set(gx, gy + 6.55, -58.0);
      railGroup.add(ins);
    }

    // Continuous contact & messenger overhead catenary wires (架線)
    const wireSpan = 350;
    const wireY = this.terrain.getHeightAt(0, -58) + 5.95;
    for (const wz of [-58.0, -62.4]) {
      const contact = new THREE.Mesh(new THREE.BoxGeometry(wireSpan, 0.035, 0.035), wireMat);
      contact.position.set(0, wireY, wz);
      contact.userData.noShadowCast = true;
      contact.userData.skipGtao = true;
      const messenger = new THREE.Mesh(new THREE.BoxGeometry(wireSpan, 0.028, 0.028), wireMat);
      messenger.position.set(0, wireY + 0.58, wz);
      messenger.userData.noShadowCast = true;
      messenger.userData.skipGtao = true;
      railGroup.add(contact, messenger);
    }

    // Detailed 2-car JR Ryomo 211-Series Shonan-stripe commuter train
    const train = new THREE.Group();
    const corrugatedNor = createCorrugatedSteelNormal();
    corrugatedNor.repeat.set(6, 1);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#dce2e8',
      metalness: 0.72,
      roughness: 0.25,
      normalMap: corrugatedNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: '#2b3138',
      metalness: 0.55,
      roughness: 0.42,
    });
    const greenBand = new THREE.MeshStandardMaterial({ color: '#1b6b42', roughness: 0.34, metalness: 0.18 });
    const orangeBand = new THREE.MeshStandardMaterial({ color: '#e66a17', roughness: 0.34, metalness: 0.18 });
    const roofAcMat = new THREE.MeshStandardMaterial({ color: '#aeb5bc', metalness: 0.35, roughness: 0.52 });
    const doorMat = new THREE.MeshStandardMaterial({ color: '#c8d0d8', metalness: 0.68, roughness: 0.3 });
    const winMat = new THREE.MeshStandardMaterial({
      color: '#203242',
      emissive: new THREE.Color('#ffe0a3'),
      emissiveIntensity: 0.25,
      roughness: 0.1,
      metalness: 0.58,
    });
    const headLightMat = new THREE.MeshStandardMaterial({
      color: '#fff9e6',
      emissive: new THREE.Color('#fff1bd'),
      emissiveIntensity: 0.9,
      roughness: 0.1,
    });
    const tailLightMat = new THREE.MeshStandardMaterial({
      color: '#a31c1c',
      emissive: new THREE.Color('#ff3322'),
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    this.emissiveMaterials.push({ mat: winMat, day: 0.16, night: 1.25 });
    this.emissiveMaterials.push({ mat: headLightMat, day: 0.55, night: 1.8 });
    this.emissiveMaterials.push({ mat: tailLightMat, day: 0.25, night: 1.35 });

    const destSignMat = this._makeLitSignMat(
      '#11161c',
      '#ffe28a',
      '#303942',
      '小 山  OYAMA',
      'JR両毛線',
      256,
      72,
    );

    for (let c = 0; c < 2; c++) {
      const carX = (c - 0.5) * 19.2;
      const carGroup = new THREE.Group();
      carGroup.position.set(carX, 0, 0);

      const chassis = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.56, 2.52), darkMetalMat);
      chassis.position.set(0, 0.64, 0);
      carGroup.add(chassis);

      for (const bx of [-5.8, 5.8]) {
        const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.42, 2.2), darkMetalMat);
        bogie.position.set(bx, 0.46, 0);
        carGroup.add(bogie);
        for (const wx of [-0.88, 0.88]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.56, 12), steelMat);
          wheel.rotation.x = Math.PI * 0.5;
          wheel.position.set(bx + wx, 0.38, 0);
          carGroup.add(wheel);
        }
      }

      const carBody = new THREE.Mesh(new THREE.BoxGeometry(18.4, 2.95, 2.86), bodyMat);
      carBody.position.set(0, 2.24, 0);
      carGroup.add(carBody);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(18.46, 0.34, 2.66), darkMetalMat);
      roof.position.set(0, 3.82, 0);
      carGroup.add(roof);

      const stripeG = new THREE.Mesh(new THREE.BoxGeometry(18.46, 0.44, 2.91), greenBand);
      stripeG.position.set(0, 1.58, 0);
      const stripeO = new THREE.Mesh(new THREE.BoxGeometry(18.48, 0.24, 2.93), orangeBand);
      stripeO.position.set(0, 1.88, 0);
      const topStripeG = new THREE.Mesh(new THREE.BoxGeometry(18.44, 0.14, 2.9), greenBand);
      topStripeG.position.set(0, 3.36, 0);
      carGroup.add(stripeG, stripeO, topStripeG);

      const doorXs = [-5.4, 0, 5.4];
      for (const sideZ of [-1.45, 1.45]) {
        for (const dx of doorXs) {
          const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.38, 2.15, 0.06), doorMat);
          doorFrame.position.set(dx, 2.02, sideZ);
          carGroup.add(doorFrame);
          for (const paneOff of [-0.3, 0.3]) {
            const dPane = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.72, 0.08), winMat);
            dPane.position.set(dx + paneOff, 2.48, sideZ);
            carGroup.add(dPane);
          }
        }
        for (const wx of [-7.55, -2.7, 2.7, 7.55]) {
          const wLen = Math.abs(wx) > 6 ? 2.1 : 3.2;
          const wFrame = new THREE.Mesh(new THREE.BoxGeometry(wLen + 0.12, 0.96, 0.05), darkMetalMat);
          wFrame.position.set(wx, 2.52, sideZ);
          const wGlass = new THREE.Mesh(new THREE.BoxGeometry(wLen, 0.84, 0.08), winMat);
          wGlass.position.set(wx, 2.52, sideZ);
          carGroup.add(wFrame, wGlass);
        }
        const sideDest = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.32, 0.06), destSignMat);
        sideDest.position.set(c === 0 ? -4.1 : 4.1, 3.22, sideZ);
        carGroup.add(sideDest);
      }

      for (const ax of [-3.6, 3.6]) {
        const ac = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.42, 1.55), roofAcMat);
        ac.position.set(ax, 4.15, 0);
        carGroup.add(ac);
        const grille = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 1.05), darkMetalMat);
        grille.position.set(ax, 4.38, 0);
        carGroup.add(grille);
      }

      if (c === 0) {
        const pBase = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 1.2), darkMetalMat);
        pBase.position.set(-0.2, 4.02, 0);
        const arm1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.25, 0.1), steelMat);
        arm1.position.set(0.15, 4.55, 0);
        arm1.rotation.z = -0.58;
        const arm2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.25, 0.1), steelMat);
        arm2.position.set(-0.15, 5.25, 0);
        arm2.rotation.z = 0.62;
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 1.65), steelMat);
        shoe.position.set(0.28, 5.75, 0);
        carGroup.add(pBase, arm1, arm2, shoe);
      }

      const isOuterRight = c === 1;
      const cabDir = isOuterRight ? 1 : -1;
      const endX = cabDir * 9.22;
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.78, 2.78), darkMetalMat);
      mask.position.set(endX, 2.26, 0);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.96, 2.38), winMat);
      windshield.position.set(endX + cabDir * 0.02, 2.66, 0);
      const frontDest = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 1.15), destSignMat);
      frontDest.position.set(endX + cabDir * 0.03, 3.36, 0);
      const fGreen = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 2.76), greenBand);
      fGreen.position.set(endX + cabDir * 0.02, 1.56, 0);
      const fOrange = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 2.76), orangeBand);
      fOrange.position.set(endX + cabDir * 0.02, 1.88, 0);
      carGroup.add(mask, windshield, frontDest, fGreen, fOrange);

      const lampMat = isOuterRight ? headLightMat : tailLightMat;
      for (const lz of [-0.95, 0.95]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.32), lampMat);
        lamp.position.set(endX + cabDir * 0.04, 1.18, lz);
        carGroup.add(lamp);
      }

      train.add(carGroup);
    }

    const bellows = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.35, 1.92), darkMetalMat);
    bellows.position.set(0, 2.18, 0);
    train.add(bellows);

    const railY = this.terrain.getHeightAt(0, -58);
    train.position.set(0, railY + 0.15, -58);
    train.userData.dynamic = true;
    this.trainGroup = train;
    railGroup.add(train);
    this.group.add(railGroup);
  }

  _buildSanoStationAndPalport() {
    const st = new THREE.Group();
    st.name = 'SanoStationAndPalport';
    const baseY = this.terrain.getHeightAt(-2, -32);

    // Real Sano Station palette (pois_ekimae.json): warm ivory-beige panel + cool metallic roof + slate fascia
    const ivoryMat = new THREE.MeshStandardMaterial({
      color: '#dedad0',
      roughness: 0.7,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const deckPaveMat = new THREE.MeshStandardMaterial({
      color: '#cfcdc6',
      roughness: 0.82,
      normalMap: this.texPaverNorFine,
      normalScale: new THREE.Vector2(0.45, 0.45),
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: '#2b3a42',
      metalness: 0.56,
      roughness: 0.34,
    });
    const brushedSteelMat = new THREE.MeshStandardMaterial({
      color: '#cdd6da',
      metalness: 0.78,
      roughness: 0.26,
    });
    const stationRoofMat = new THREE.MeshStandardMaterial({
      color: '#d5e2dd',
      metalness: 0.42,
      roughness: 0.38,
    });
    const silverBridgeMat = new THREE.MeshStandardMaterial({
      color: '#dde0e2',
      metalness: 0.48,
      roughness: 0.32,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.22, 0.22),
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#3f627d',
      emissive: new THREE.Color('#ffdea8'),
      emissiveIntensity: 0.14,
      roughness: 0.12,
      metalness: 0.58,
    });
    const railGlassMat = new THREE.MeshStandardMaterial({
      color: '#88b2d4',
      roughness: 0.1,
      metalness: 0.55,
      transparent: true,
      opacity: 0.65,
    });
    const warmSoffitMat = new THREE.MeshStandardMaterial({
      color: '#fff4dc',
      emissive: new THREE.Color('#ffd38c'),
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });
    const tactileMat = new THREE.MeshStandardMaterial({ color: '#e2b622', roughness: 0.78 });
    this.emissiveMaterials.push({ mat: glassMat, day: 0.08, night: 0.94 });
    this.emissiveMaterials.push({ mat: warmSoffitMat, day: 0.25, night: 1.55 });

    // Island passenger platform below bridge station (z = -54..-49)
    const platY = this.terrain.getHeightAt(-2, -52);
    const platform = new THREE.Mesh(new THREE.BoxGeometry(68, 1.15, 5.2), deckPaveMat);
    platform.position.set(-2, platY + 0.57, -53.2);
    platform.userData.noShadowCast = true;
    const tactStrip = new THREE.Mesh(new THREE.BoxGeometry(67.2, 0.04, 0.36), tactileMat);
    tactStrip.position.set(-2, platY + 1.16, -55.3);
    tactStrip.userData.noShadowCast = true;
    st.add(platform, tactStrip);

    const platCanopyRoof = new THREE.Mesh(
      new THREE.BoxGeometry(58, 0.28, 4.9),
      new THREE.MeshStandardMaterial({ color: '#a8acaa', roughness: 0.52, metalness: 0.32 }),
    );
    platCanopyRoof.position.set(-2, platY + 4.35, -53.2);
    st.add(platCanopyRoof);
    for (let px = -28; px <= 24; px += 8.6) {
      const pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 3.2, 8), darkTrimMat);
      pPost.position.set(px, platY + 2.75, -53.2);
      st.add(pPost);
    }

    // Elevated bridge station hall spanning tracks (z = -72 to -24)
    const hall = new THREE.Mesh(new THREE.BoxGeometry(26, 6.5, 48), ivoryMat);
    hall.position.set(-2, baseY + 7.8, -48);
    st.add(hall);

    for (const sideX of [-15.1, 11.1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.8, 48.2), darkTrimMat);
      fin.position.set(sideX, baseY + 7.8, -48);
      st.add(fin);
    }

    // South dark-glass curtain wall & crisp mullions
    const glassFront = new THREE.Mesh(new THREE.BoxGeometry(23.6, 5.4, 0.45), glassMat);
    glassFront.position.set(-2, baseY + 7.65, -23.95);
    st.add(glassFront);

    for (let mx = -13.5; mx <= 9.5; mx += 2.3) {
      const vMul = new THREE.Mesh(new THREE.BoxGeometry(0.16, 5.55, 0.62), darkTrimMat);
      vMul.position.set(mx, baseY + 7.65, -23.9);
      st.add(vMul);
    }
    for (const my of [5.85, 7.65, 9.45, 10.35]) {
      const hMul = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.16, 0.64), darkTrimMat);
      hMul.position.set(-2, baseY + my, -23.88);
      st.add(hMul);
    }

    // Roof parapet & sweeping arched canopy
    const roofMain = new THREE.Mesh(new THREE.BoxGeometry(30.6, 0.78, 52), stationRoofMat);
    roofMain.position.set(-2, baseY + 11.35, -48);
    const roofEdge = new THREE.Mesh(new THREE.BoxGeometry(30.9, 0.28, 52.3), darkTrimMat);
    roofEdge.position.set(-2, baseY + 11.05, -48);
    st.add(roofMain, roofEdge);

    const archShape = new THREE.Shape();
    archShape.moveTo(-16.0, 0);
    archShape.quadraticCurveTo(0, 2.85, 16.0, 0);
    archShape.lineTo(16.0, -0.58);
    archShape.quadraticCurveTo(0, 2.05, -16.0, -0.58);
    archShape.closePath();
    const archGeom = new THREE.ExtrudeGeometry(archShape, {
      depth: 8.6,
      bevelEnabled: true,
      bevelSize: 0.08,
      bevelThickness: 0.08,
      bevelSegments: 2,
    });
    const archRoof = new THREE.Mesh(archGeom, brushedSteelMat);
    archRoof.position.set(-2, baseY + 11.15, -29.2);
    st.add(archRoof);

    for (const lx of [-10, -2, 6]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, 0.35), warmSoffitMat);
      strip.position.set(lx, baseY + 11.08, -22.2);
      strip.userData.noShadowCast = true;
      strip.userData.skipGtao = true;
      st.add(strip);
    }

    // Ground lobby shifted slightly West so adjacent Palport has clean breathing space
    const groundLobby = new THREE.Mesh(new THREE.BoxGeometry(14.0, 4.6, 11.2), ivoryMat);
    groundLobby.position.set(-7.2, baseY + 2.3, -29.0);
    st.add(groundLobby);

    const lobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.3, 0.3), glassMat);
    lobbyGlass.position.set(-7.2, baseY + 1.65, -23.32);
    st.add(lobbyGlass);
    for (const dx of [-10.8, -7.2, -3.6]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.45, 0.42), darkTrimMat);
      frame.position.set(dx, baseY + 1.72, -23.28);
      st.add(frame);
    }
    this.cityManager.addCustomBoxCollider(-7.2, -29.0, 7.2, 5.8);

    // Pedestrian Deck (南口ペデストリアンデッキ)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(28.4, 0.72, 13.0), deckPaveMat);
    deck.position.set(-2, baseY + 4.8, -18.0);
    st.add(deck);
    const deckFascia = new THREE.Mesh(new THREE.BoxGeometry(28.7, 0.34, 13.3), brushedSteelMat);
    deckFascia.position.set(-2, baseY + 5.02, -18.0);
    st.add(deckFascia);

    const southBalustrade = new THREE.Mesh(new THREE.BoxGeometry(28.2, 1.05, 0.12), railGlassMat);
    southBalustrade.position.set(-2, baseY + 5.68, -11.62);
    const southRailTop = new THREE.Mesh(new THREE.BoxGeometry(28.5, 0.1, 0.16), brushedSteelMat);
    southRailTop.position.set(-2, baseY + 6.24, -11.62);
    st.add(southBalustrade, southRailTop);

    for (let sx = -16.0; sx <= 12.0; sx += 2.8) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.15, 0.14), darkTrimMat);
      post.position.set(sx, baseY + 5.68, -11.62);
      st.add(post);
    }
    for (const sideX of [-16.1, 12.1]) {
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.05, 12.6), railGlassMat);
      sideGlass.position.set(sideX, baseY + 5.68, -18.0);
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 12.8), brushedSteelMat);
      sideRail.position.set(sideX, baseY + 6.24, -18.0);
      st.add(sideGlass, sideRail);
    }

    for (const px of [-13, -2, 9]) {
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.45, 14), deckPaveMat);
      plinth.position.set(px, baseY + 0.22, -14.5);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.58, 4.7, 14), ivoryMat);
      col.position.set(px, baseY + 2.45, -14.5);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.54, 0.45, 14), darkTrimMat);
      cap.position.set(px, baseY + 4.35, -14.5);
      st.add(plinth, col, cap);
      this.cityManager.addCustomBoxCollider(px, -14.5, 0.85, 0.85);
    }

    // Pedestrian Staircase descending west
    const stairGroup = new THREE.Group();
    const stairSteps = 14;
    const stairLen = 8.4;
    const stairTopY = baseY + 4.8;
    const stairBotY = this.terrain.getHeightAt(-24.6, -22.2);
    for (let i = 0; i < stairSteps; i++) {
      const t = i / (stairSteps - 1);
      const sx = THREE.MathUtils.lerp(-16.4, -24.4, t);
      const sy = THREE.MathUtils.lerp(stairTopY - 0.15, stairBotY + 0.12, t);
      const tread = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 2.3), deckPaveMat);
      tread.position.set(sx, sy, -22.2);
      stairGroup.add(tread);
    }
    const slopeAngle = Math.atan2(stairTopY - stairBotY, stairLen);
    const stringerLen = Math.hypot(stairLen, stairTopY - stairBotY);
    for (const sz of [-23.4, -21.0]) {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(stringerLen + 0.4, 0.32, 0.18), darkTrimMat);
      stringer.position.set(-20.4, 0.5 * (stairTopY + stairBotY) - 0.1, sz);
      stringer.rotation.z = slopeAngle;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(stringerLen + 0.4, 0.08, 0.12), brushedSteelMat);
      rail.position.set(-20.4, 0.5 * (stairTopY + stairBotY) + 0.96, sz);
      rail.rotation.z = slopeAngle;
      stairGroup.add(stringer, rail);
    }
    st.add(stairGroup);

    // Station Name Signboard ("佐野駅 SANO STATION / JR両毛線・東武佐野線")
    const signFrame = new THREE.Mesh(new THREE.BoxGeometry(12.6, 3.55, 0.32), darkTrimMat);
    signFrame.position.set(-2, baseY + 9.45, -23.58);
    const signMat = this._makeLitSignMat(
      '#243442',
      '#ffffff',
      '#8bbbe0',
      '佐野駅  SANO STATION',
      'JR両毛線 ・ 東武佐野線',
    );
    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(12.1, 3.1), signMat);
    signBoard.position.set(-2, baseY + 9.45, -23.4);
    signBoard.userData.noShadowCast = true;
    st.add(signFrame, signBoard);

    // === 佐野駅前交流プラザ ぱるぽーと (OSM way/737396032: x=12.46, z=-31.81) ===
    const ppX = 12.8;
    const ppZ = -32.2;
    const ppY = this.terrain.getHeightAt(ppX, ppZ);
    const ppBrickMat = new THREE.MeshStandardMaterial({
      map: this.texPalportBrick,
      roughness: 0.72,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const pp = new THREE.Group();
    pp.position.set(ppX, ppY, ppZ);

    const ppBase = new THREE.Mesh(new THREE.BoxGeometry(22.6, 0.55, 14.8), deckPaveMat);
    ppBase.position.y = 0.27;
    const pp1F = new THREE.Mesh(new THREE.BoxGeometry(21.8, 4.1, 13.8), ivoryMat);
    pp1F.position.y = 2.6;
    const pp2F = new THREE.Mesh(new THREE.BoxGeometry(22.2, 4.3, 14.2), ppBrickMat);
    pp2F.position.y = 6.8;
    const ppRoof = new THREE.Mesh(
      new THREE.BoxGeometry(22.8, 0.52, 14.8),
      new THREE.MeshStandardMaterial({ color: '#c9cbc6', roughness: 0.65 }),
    );
    ppRoof.position.y = 9.2;
    pp.add(ppBase, pp1F, pp2F, ppRoof);

    // Smoked-glass 1F atrium + 2F ribbon windows on south plaza facade (+Z)
    const ppGlass1 = new THREE.Mesh(new THREE.BoxGeometry(17.6, 3.3, 0.3), glassMat);
    ppGlass1.position.set(0, 2.2, 6.9);
    const ppGlass2 = new THREE.Mesh(new THREE.BoxGeometry(18.6, 2.1, 0.3), glassMat);
    ppGlass2.position.set(0, 6.9, 7.12);
    pp.add(ppGlass1, ppGlass2);
    for (let mx = -8.5; mx <= 8.5; mx += 3.4) {
      const mul = new THREE.Mesh(new THREE.BoxGeometry(0.22, 8.2, 0.42), brushedSteelMat);
      mul.position.set(mx, 4.7, 7.05);
      pp.add(mul);
    }

    // Welcoming projecting canopy + blue-teal Palport fascia sign
    const ppCanopy = new THREE.Mesh(new THREE.BoxGeometry(18.8, 0.28, 3.1), brushedSteelMat);
    ppCanopy.position.set(0, 4.35, 8.3);
    const ppFasciaMat = this._makeLitSignMat(
      '#2f6b8a',
      '#ffffff',
      '#b8dfee',
      '佐野駅前交流プラザ ぱるぽーと',
      '観光案内所・らーめんミニ博物館',
      512,
      128,
    );
    const ppFascia = new THREE.Mesh(new THREE.BoxGeometry(11.8, 1.18, 0.22), ppFasciaMat);
    ppFascia.position.set(0, 4.95, 9.75);
    pp.add(ppCanopy, ppFascia);
    this.cityManager.addCustomBoxCollider(ppX, ppZ, 11.4, 7.4);
    st.add(pp);

    // === Bright Silver-White 佐野駅 北口（城山公園口）連絡自由通路 (way/448899095) ===
    const nb = new THREE.Group();
    const nbY = this.terrain.getHeightAt(4.0, -88.0);
    // Elevated silver-white concourse spanning northward from station hall (-72) to -102
    const nbHall = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.8, 30.5), silverBridgeMat);
    nbHall.position.set(4.5, nbY + 7.2, -87.0);
    const nbRoof = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.36, 31.4), stationRoofMat);
    nbRoof.position.set(4.5, nbY + 9.28, -87.0);
    nb.add(nbHall, nbRoof);

    // Glazed side ribbon windows on East & West flanks of the north bridge
    for (const sx of [0.85, 8.15]) {
      const nGlass = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.9, 26.0), glassMat);
      nGlass.position.set(sx, nbY + 7.3, -87.0);
      nb.add(nGlass);
    }

    // Support piers straddling rail corridor cleanly
    for (const pz of [-78, -94]) {
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 6.2, 12), ivoryMat);
      pier.position.set(4.5, nbY + 2.8, pz);
      nb.add(pier);
    }

    // Elevator tower & covered stair descending east toward Shiroyama Park Sannomaru plaza
    const evTower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 10.6, 4.4), silverBridgeMat);
    evTower.position.set(6.2, nbY + 5.1, -101.6);
    const evGlass = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.4, 0.25), glassMat);
    evGlass.position.set(6.2, nbY + 5.3, -103.85);
    const northSignMat = this._makeLitSignMat(
      '#2b4a66',
      '#ffffff',
      '#b8d7f2',
      '佐野駅 北口',
      '城山公園口（佐野城跡）',
      384,
      128,
    );
    const northSign = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.25, 0.22), northSignMat);
    northSign.position.set(4.5, nbY + 9.5, -102.6);
    nb.add(evTower, evGlass, northSign);

    const nStairSteps = 14;
    const nStairTop = nbY + 5.6;
    const nStairBot = this.terrain.getHeightAt(15.2, -101.6);
    for (let i = 0; i < nStairSteps; i++) {
      const t = i / (nStairSteps - 1);
      const tx = THREE.MathUtils.lerp(7.8, 15.8, t);
      const ty = THREE.MathUtils.lerp(nStairTop, nStairBot + 0.14, t);
      const tr = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 2.8), deckPaveMat);
      tr.position.set(tx, ty, -101.6);
      nb.add(tr);
    }
    const nCanopy = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.22, 3.6), brushedSteelMat);
    nCanopy.position.set(11.8, 0.5 * (nStairTop + nStairBot) + 2.55, -101.6);
    nCanopy.rotation.z = -Math.atan2(nStairTop - nStairBot, 8.0);
    nb.add(nCanopy);
    this.cityManager.addCustomBoxCollider(6.2, -101.6, 2.3, 2.3);
    st.add(nb);

    // Rotary Taxi / Bus Shelter Canopy on east rotary apron (16.0, 2.5)
    const shX = 16.0;
    const shZ = 2.5;
    const shY = this.terrain.getHeightAt(shX, shZ);
    const shelter = new THREE.Group();
    shelter.position.set(shX, shY, shZ);
    shelter.rotation.y = -0.18;

    const shelterRoof = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 9.2), railGlassMat);
    shelterRoof.position.set(0, 3.05, 0);
    const shelterFascia = new THREE.Mesh(new THREE.BoxGeometry(3.38, 0.22, 9.4), darkTrimMat);
    shelterFascia.position.set(0, 3.02, 0);
    shelter.add(shelterRoof, shelterFascia);

    for (const pz of [-3.6, 0, 3.6]) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 3.05, 10), brushedSteelMat);
      sp.position.set(1.05, 1.52, pz);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.14), darkTrimMat);
      beam.position.set(0.1, 2.95, pz);
      shelter.add(sp, beam);
    }
    const backWind = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.1, 8.6), railGlassMat);
    backWind.position.set(1.12, 1.45, 0);
    shelter.add(backWind);

    const stopSignMat = this._makeLitSignMat(
      '#1d4b82',
      '#ffffff',
      '#7cc4ff',
      'タクシー・バス乗場',
      'TAXI / BUS STOP',
      384,
      112,
    );
    const stopSign = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 2.6), stopSignMat);
    stopSign.position.set(-1.55, 3.05, 0);
    shelter.add(stopSign);
    this.cityManager.addCustomBoxCollider(shX, shZ, 1.8, 4.7, -0.18);
    st.add(shelter);

    // Rotary Clock Tower & Multi-Tier Flower Planter Island at South Plaza (8.5, 4)
    const plazaY = this.terrain.getHeightAt(8.5, 4);
    const planterBase = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.9, 0.52, 24), deckPaveMat);
    planterBase.position.set(8.5, plazaY + 0.26, 4);
    const planterRim = new THREE.Mesh(new THREE.CylinderGeometry(3.7, 3.7, 0.16, 24), ivoryMat);
    planterRim.position.set(8.5, plazaY + 0.56, 4);
    st.add(planterBase, planterRim);

    const bushMat = new THREE.MeshStandardMaterial({
      color: '#3c6e3b',
      roughness: 0.88,
      normalMap: this.texGrassNor,
      normalScale: new THREE.Vector2(0.55, 0.55),
    });
    const bushMain = new THREE.Mesh(new THREE.CylinderGeometry(2.95, 3.2, 0.42, 20), bushMat);
    bushMain.position.set(8.5, plazaY + 0.74, 4);
    st.add(bushMain);

    const flowerCols = ['#e8688c', '#f5c542', '#ebe6f5', '#e35555'];
    const flowerMats = flowerCols.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 }));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), flowerMats[i % flowerMats.length]);
      tuft.scale.set(1.2, 0.65, 1.2);
      tuft.position.set(8.5 + Math.cos(a) * 2.25, plazaY + 0.98, 4 + Math.sin(a) * 2.25);
      st.add(tuft);
    }

    const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 1.15, 14), darkTrimMat);
    towerBase.position.set(8.5, plazaY + 1.1, 4);
    const clockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 5.4, 14), darkTrimMat);
    clockPole.position.set(8.5, plazaY + 4.1, 4);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14), brushedSteelMat);
    collar.position.set(8.5, plazaY + 5.75, 4);
    st.add(towerBase, clockPole, collar);

    const clockHeadY = plazaY + 6.9;
    const clockHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.96, 0.42, 24), darkTrimMat);
    clockHousing.rotation.x = Math.PI * 0.5;
    clockHousing.position.set(8.5, clockHeadY, 4);
    st.add(clockHousing);

    const dialTex = createClockFaceTexture(256);
    const dialMat = this._registerAtlasMat(this.signAtlas, dialTex, '#f1ecde', {
      color: '#ffffff',
      roughness: 0.25,
    });

    const handMat = new THREE.MeshStandardMaterial({ color: '#1b222a', roughness: 0.35, metalness: 0.6 });
    const pinMat = new THREE.MeshStandardMaterial({ color: '#c89b3c', roughness: 0.25, metalness: 0.85 });
    const handEntries = [];

    for (const faceDir of [1, -1]) {
      const faceZ = 4 + faceDir * 0.22;
      const dial = new THREE.Mesh(new THREE.CircleGeometry(0.86, 24), dialMat);
      dial.position.set(8.5, clockHeadY, faceZ);
      if (faceDir < 0) dial.rotation.y = Math.PI;
      dial.userData.noShadowCast = true;
      st.add(dial);

      const hOffset = new THREE.Matrix4().compose(
        new THREE.Vector3(0, 0.2, 0),
        new THREE.Quaternion(),
        new THREE.Vector3(0.08, 0.46, 0.02),
      );
      handEntries.push({
        px: 8.5,
        py: clockHeadY,
        pz: faceZ + faceDir * 0.025,
        faceDir,
        isHour: true,
        localOffsetMat: hOffset,
      });

      const mOffset = new THREE.Matrix4().compose(
        new THREE.Vector3(0, 0.28, 0),
        new THREE.Quaternion(),
        new THREE.Vector3(0.055, 0.64, 0.02),
      );
      handEntries.push({
        px: 8.5,
        py: clockHeadY,
        pz: faceZ + faceDir * 0.04,
        faceDir,
        isHour: false,
        localOffsetMat: mOffset,
      });

      const capPin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10), pinMat);
      capPin.rotation.x = Math.PI * 0.5;
      capPin.position.set(8.5, clockHeadY, faceZ + faceDir * 0.045);
      capPin.userData.noShadowCast = true;
      st.add(capPin);
    }

    const handMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), handMat, handEntries.length);
    handMesh.userData.noShadowCast = true;
    handMesh.userData.dynamic = true;
    handMesh.frustumCulled = false;
    const handInitMat = new THREE.Matrix4();
    handEntries.forEach((e, i) => {
      handInitMat.makeTranslation(e.px, e.py, e.pz).multiply(e.localOffsetMat);
      handMesh.setMatrixAt(i, handInitMat);
    });
    handMesh.instanceMatrix.needsUpdate = true;
    st.add(handMesh);
    this._clockHandInstances = { mesh: handMesh, entries: handEntries };

    const welMat = this._makeLitSignMat(
      '#19334d',
      '#fff8e8',
      '#c89d46',
      'ようこそ佐野市へ',
      'WELCOME TO SANO',
      320,
      96,
    );
    const welBox = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.62, 0.16), welMat);
    welBox.position.set(8.5, plazaY + 5.15, 4);
    st.add(welBox);

    this.cityManager.addCustomBoxCollider(8.5, 4, 3.8, 3.8);
    this.group.add(st);
  }

  _buildSanoCityHallAndSanomaru() {
    // 2015+ 7F Sano City Hall (b.id=1): warm terracotta-tile grid monolith, south (+Z) 12-bay facade,
    // 3-bay x 4-story hollow central sky-atrium void, 5F glass skybridge, cantilevered concrete portico.
    const ch = new THREE.Group();
    ch.name = 'SanoCityHall';
    const cx = -52.56;
    const cz = 204.48;
    const yaw = -0.0314; // +X tilts slightly south matching footprint [(-78.26,230.19) -> (-28.58,231.75)]
    const y0 = this.terrain.getHeightAt(cx, cz);

    const bldg = new THREE.Group();
    bldg.position.set(cx, y0, cz);
    bldg.rotation.y = yaw;

    const terracottaMat = new THREE.MeshStandardMaterial({
      map: this.texCityHallTile,
      roughness: 0.66,
      metalness: 0.02,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#d2cec7',
      roughness: 0.62,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.16, 0.16),
    });
    const cedarSoffitMat = new THREE.MeshStandardMaterial({
      color: '#9c6d40',
      roughness: 0.72,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const graniteMat = new THREE.MeshStandardMaterial({
      color: '#84878a',
      roughness: 0.76,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.4, 0.4),
    });
    const apronMat = new THREE.MeshStandardMaterial({
      color: '#c4c3be',
      roughness: 0.8,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: this.texPaverRough,
    });
    const asphaltMat = new THREE.MeshStandardMaterial({
      color: '#34363a',
      roughness: 0.9,
      normalMap: this.texAsphaltNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const darkBronzeMat = new THREE.MeshStandardMaterial({
      color: '#38322e',
      roughness: 0.42,
      metalness: 0.45,
    });
    const silverMat = new THREE.MeshStandardMaterial({ color: '#cdd1d6', roughness: 0.28, metalness: 0.72 });
    const whiteMullionMat = new THREE.MeshStandardMaterial({
      color: '#eceae4',
      roughness: 0.34,
      metalness: 0.18,
    });
    const louverMat = new THREE.MeshStandardMaterial({ color: '#a89270', roughness: 0.64 });
    const blindMat = new THREE.MeshStandardMaterial({ color: '#be9a58', roughness: 0.58 });
    const blindLowerMat = new THREE.MeshStandardMaterial({ color: '#a88a50', roughness: 0.66 });
    const whiteSpandrelMat = new THREE.MeshStandardMaterial({
      color: '#e6e8ec',
      roughness: 0.36,
      metalness: 0.15,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#466178',
      emissive: new THREE.Color('#ffdca3'),
      emissiveIntensity: 0.08,
      roughness: 0.1,
      metalness: 0.62,
    });
    const atriumGlassMat = new THREE.MeshStandardMaterial({
      color: '#2b424c',
      emissive: new THREE.Color('#ffe2b0'),
      emissiveIntensity: 0.12,
      roughness: 0.1,
      metalness: 0.65,
    });
    const frostedGlassMat = new THREE.MeshStandardMaterial({
      color: '#9db8b4',
      roughness: 0.25,
      metalness: 0.3,
      transparent: true,
      opacity: 0.68,
    });
    const solarMat = new THREE.MeshStandardMaterial({ color: '#1b2d42', metalness: 0.7, roughness: 0.22 });
    const hedgeMat = new THREE.MeshStandardMaterial({ color: '#3c5630', roughness: 0.88 });
    const goldFinialMat = new THREE.MeshStandardMaterial({
      color: '#e5b842',
      metalness: 0.86,
      roughness: 0.2,
    });

    this.emissiveMaterials.push({ mat: glassMat, day: 0.07, night: 0.86 });
    this.emissiveMaterials.push({ mat: atriumGlassMat, day: 0.12, night: 1.25 });

    const W = 49.8;
    const D = 53.0;
    const H = 31.0;
    const halfW = W * 0.5;
    const halfD = D * 0.5;
    const bayW = W / 12; // 4.15m
    const floorYs = [0, 4.6, 8.4, 12.2, 16.0, 19.8, 23.6, 27.6, 31.0];
    const voidX0 = -halfW + 5 * bayW; // -4.15
    const voidX1 = -halfW + 8 * bayW; // +8.30
    const voidW = voidX1 - voidX0; // 12.45
    const voidCenterX = (voidX0 + voidX1) * 0.5; // +2.075
    const voidDepth = 11.0; // z from +15.5 to +26.5

    // === 4 solid structural terracotta blocks creating a TRUE HOLLOW 3F-6F sky-atrium void ===
    const rearD = D - voidDepth; // 42.0
    const rearBlock = new THREE.Mesh(makeWorldTiledBox(W, H, rearD, 2.0, 2.0), terracottaMat);
    rearBlock.position.set(0, H * 0.5, -halfD + rearD * 0.5);
    const leftW = voidX0 - -halfW; // 20.75
    const leftWing = new THREE.Mesh(makeWorldTiledBox(leftW, H, voidDepth, 2.0, 2.0), terracottaMat);
    leftWing.position.set(-halfW + leftW * 0.5, H * 0.5, halfD - voidDepth * 0.5);
    const rightW = halfW - voidX1; // 16.60
    const rightWing = new THREE.Mesh(makeWorldTiledBox(rightW, H, voidDepth, 2.0, 2.0), terracottaMat);
    rightWing.position.set(voidX1 + rightW * 0.5, H * 0.5, halfD - voidDepth * 0.5);
    const lowerInfill = new THREE.Mesh(makeWorldTiledBox(voidW, 8.4, voidDepth, 2.0, 2.0), terracottaMat);
    lowerInfill.position.set(voidCenterX, 4.2, halfD - voidDepth * 0.5);
    const upperBridgeH = H - 23.6; // 7.4 (7F + parapet)
    const upperBridge = new THREE.Mesh(
      makeWorldTiledBox(voidW, upperBridgeH, voidDepth, 2.0, 2.0),
      terracottaMat,
    );
    upperBridge.position.set(voidCenterX, 23.6 + upperBridgeH * 0.5, halfD - voidDepth * 0.5);
    bldg.add(rearBlock, leftWing, rightWing, lowerInfill, upperBridge);

    // Subtle roof slab slightly recessed behind parapet
    const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(W - 1.4, 0.3, D - 1.4), concreteMat);
    roofDeck.position.set(0, H - 0.85, 0);
    bldg.add(roofDeck);

    // === Inside hollow atrium void: cedar soffit, glass curtain walls, oval skylight opening, 5F skybridge ===
    const atriumCeiling = new THREE.Mesh(
      new THREE.BoxGeometry(voidW + 0.1, 0.24, voidDepth + 0.1),
      cedarSoffitMat,
    );
    atriumCeiling.position.set(voidCenterX, 23.5, halfD - voidDepth * 0.5);
    bldg.add(atriumCeiling);

    const skylightRing = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 0.34, 24), whiteMullionMat);
    skylightRing.scale.set(1.2, 1.0, 0.85);
    skylightRing.position.set(voidCenterX, 23.45, halfD - voidDepth * 0.52);
    const skylightGlow = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.36, 24), atriumGlassMat);
    skylightGlow.scale.set(1.2, 1.0, 0.85);
    skylightGlow.position.set(voidCenterX, 23.43, halfD - voidDepth * 0.52);
    skylightGlow.userData.noShadowCast = true;
    bldg.add(skylightRing, skylightGlow);

    // Rear & side atrium curtain walls + dark steel mullions
    const backCW = new THREE.Mesh(new THREE.BoxGeometry(voidW - 0.1, 15.1, 0.22), atriumGlassMat);
    backCW.position.set(voidCenterX, 16.0, halfD - voidDepth + 0.12);
    bldg.add(backCW);
    for (const sx of [voidX0 + 0.12, voidX1 - 0.12]) {
      const sideCW = new THREE.Mesh(new THREE.BoxGeometry(0.22, 15.1, voidDepth - 0.1), atriumGlassMat);
      sideCW.position.set(sx, 16.0, halfD - voidDepth * 0.5);
      bldg.add(sideCW);
      for (let zOff = 2.0; zOff < voidDepth; zOff += 2.6) {
        const mull = new THREE.Mesh(new THREE.BoxGeometry(0.32, 15.2, 0.16), darkBronzeMat);
        mull.position.set(sx, 16.0, halfD - zOff);
        bldg.add(mull);
      }
    }
    for (let fl = 3; fl <= 6; fl++) {
      const yBeam = floorYs[fl];
      const beamBack = new THREE.Mesh(new THREE.BoxGeometry(voidW, 0.28, 0.36), darkBronzeMat);
      beamBack.position.set(voidCenterX, yBeam, halfD - voidDepth + 0.2);
      bldg.add(beamBack);
      for (const sx of [voidX0 + 0.18, voidX1 - 0.18]) {
        const beamSide = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, voidDepth), darkBronzeMat);
        beamSide.position.set(sx, yBeam, halfD - voidDepth * 0.5);
        bldg.add(beamSide);
      }
    }

    // 5F Enclosed glass-and-steel skybridge (連絡通路) spanning across hollow atrium
    const skybridgeY = 17.6;
    const skyFloor = new THREE.Mesh(new THREE.BoxGeometry(voidW, 0.34, 2.9), silverMat);
    skyFloor.position.set(voidCenterX, skybridgeY - 1.4, halfD - 4.4);
    const skyRoof = new THREE.Mesh(new THREE.BoxGeometry(voidW, 0.3, 2.9), silverMat);
    skyRoof.position.set(voidCenterX, skybridgeY + 1.4, halfD - 4.4);
    const skyGlass = new THREE.Mesh(new THREE.BoxGeometry(voidW - 0.1, 2.52, 2.5), atriumGlassMat);
    skyGlass.position.set(voidCenterX, skybridgeY, halfD - 4.4);
    for (let smx = -5.0; smx <= 5.0; smx += 2.0) {
      const sMull = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.6, 0.12), whiteMullionMat);
      sMull.position.set(voidCenterX + smx, skybridgeY, halfD - 3.12);
      bldg.add(sMull);
    }
    const skyBannerTex = createCityHallSkybannerTexture(1024, 128);
    const skyBannerMat = this._registerAtlasMat(this.signAtlas, skyBannerTex, '#fafaf6', {
      color: '#ffffff',
      roughness: 0.34,
    });
    const skyBanner = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 1.18), skyBannerMat);
    skyBanner.position.set(voidCenterX, skybridgeY - 0.42, halfD - 2.96);
    skyBanner.userData.noShadowCast = true;
    const skyBannerBack = new THREE.Mesh(new THREE.BoxGeometry(10.7, 1.24, 0.08), whiteMullionMat);
    skyBannerBack.position.set(voidCenterX, skybridgeY - 0.42, halfD - 3.01);
    bldg.add(skyFloor, skyRoof, skyGlass, skyBannerBack, skyBanner);

    // === South (+Z) main 12-bay recessed terracotta coffer grid & windows ===
    for (let i = 0; i <= 12; i++) {
      const px = -halfW + i * bayW;
      const isVoidInner = i === 6 || i === 7;
      if (!isVoidInner) {
        const pier = new THREE.Mesh(makeWorldTiledBox(0.5, H, 0.56, 2.0, 2.0), terracottaMat);
        pier.position.set(px, H * 0.5, halfD + 0.22);
        bldg.add(pier);
      } else {
        // Pier only on 1F-2F and 7F-parapet around void
        const pTop = new THREE.Mesh(makeWorldTiledBox(0.5, 7.4, 0.56, 2.0, 2.0), terracottaMat);
        pTop.position.set(px, 27.3, halfD + 0.22);
        bldg.add(pTop);
      }
    }
    for (let fl = 0; fl < floorYs.length; fl++) {
      const fy = floorYs[fl];
      if (fl >= 3 && fl <= 5) {
        const bL = new THREE.Mesh(makeWorldTiledBox(leftW, 0.54, 0.56, 2.0, 2.0), terracottaMat);
        bL.position.set(-halfW + leftW * 0.5, fy, halfD + 0.22);
        const bR = new THREE.Mesh(makeWorldTiledBox(rightW, 0.54, 0.56, 2.0, 2.0), terracottaMat);
        bR.position.set(voidX1 + rightW * 0.5, fy, halfD + 0.22);
        bldg.add(bL, bR);
      } else {
        const bh = fl === 8 ? 0.64 : 0.54;
        const bFull = new THREE.Mesh(makeWorldTiledBox(W, bh, 0.58, 2.0, 2.0), terracottaMat);
        bFull.position.set(0, fl === 8 ? fy - 0.3 : fy, halfD + 0.22);
        bldg.add(bFull);
      }
    }

    // Window layout across South bays 0..11 with crisp off-white aluminum mullions (#eceae4)
    for (let b = 0; b < 12; b++) {
      const bx = -halfW + (b + 0.5) * bayW;
      const isNarrow = b === 0 || b === 1 || b === 2 || b === 10 || b === 11;
      const isVoidBay = b >= 5 && b <= 7;
      for (let fl = 0; fl < 7; fl++) {
        if (isVoidBay && fl >= 2 && fl <= 5) continue;
        if (isVoidBay && fl <= 1) continue; // Covered by projecting 1F-2F concrete portico
        const fy = floorYs[fl];
        const fh = floorYs[fl + 1] - fy;
        const wy = fy + fh * 0.5;
        const winH = fh - 0.72;
        if (isNarrow) {
          const edgeSign = b === 0 || b === 11 ? (b === 0 ? -1 : 1) : b === 1 || b === 2 ? 1 : -1;
          const wx = bx + edgeSign * (bayW * 0.31);
          const nw = 0.88;
          const frame = new THREE.Mesh(new THREE.BoxGeometry(nw + 0.14, winH + 0.08, 0.18), whiteMullionMat);
          frame.position.set(wx, wy, halfD + 0.04);
          const paneTop = new THREE.Mesh(new THREE.BoxGeometry(nw, winH * 0.48, 0.2), glassMat);
          paneTop.position.set(wx, wy + winH * 0.24, halfD + 0.06);
          const paneBot = new THREE.Mesh(new THREE.BoxGeometry(nw, winH * 0.48, 0.2), whiteSpandrelMat);
          paneBot.position.set(wx, wy - winH * 0.24, halfD + 0.06);
          const midTransom = new THREE.Mesh(new THREE.BoxGeometry(nw + 0.1, 0.12, 0.24), whiteMullionMat);
          midTransom.position.set(wx, wy, halfD + 0.09);
          bldg.add(frame, paneTop, paneBot, midTransom);
        } else {
          const winW = bayW - 0.76;
          // Crisp dark reveal backing + off-white aluminum outer frame
          const darkBacking = new THREE.Mesh(
            new THREE.BoxGeometry(winW + 0.14, winH + 0.1, 0.14),
            darkBronzeMat,
          );
          darkBacking.position.set(bx, wy, halfD + 0.02);
          const frameTop = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.1, 0.12, 0.24), whiteMullionMat);
          frameTop.position.set(bx, wy + winH * 0.5 - 0.04, halfD + 0.09);
          const frameBot = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.1, 0.12, 0.24), whiteMullionMat);
          frameBot.position.set(bx, wy - winH * 0.5 + 0.04, halfD + 0.09);
          const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.11, winH, 0.24), whiteMullionMat);
          frameL.position.set(bx - winW * 0.5 + 0.04, wy, halfD + 0.09);
          const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.11, winH, 0.24), whiteMullionMat);
          frameR.position.set(bx + winW * 0.5 - 0.04, wy, halfD + 0.09);
          // Upper sky-reflecting glass & lower warm-tan blind/spandrel panel
          const upperH = winH * 0.64;
          const lowerH = winH * 0.3;
          const transomY = wy - winH * 0.5 + lowerH + 0.06;
          const pane = new THREE.Mesh(new THREE.BoxGeometry(winW - 0.06, upperH, 0.18), glassMat);
          pane.position.set(bx, wy + winH * 0.5 - upperH * 0.5 - 0.06, halfD + 0.06);
          const lower = new THREE.Mesh(new THREE.BoxGeometry(winW - 0.06, lowerH, 0.19), louverMat);
          lower.position.set(bx, wy - winH * 0.5 + lowerH * 0.5 + 0.04, halfD + 0.065);
          // Crisp off-white horizontal transom & vertical center aluminum mullions
          const mullH = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.04, 0.14, 0.25), whiteMullionMat);
          mullH.position.set(bx, transomY, halfD + 0.105);
          const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.12, winH, 0.25), whiteMullionMat);
          mullV.position.set(bx, wy, halfD + 0.105);
          bldg.add(darkBacking, frameTop, frameBot, frameL, frameR, pane, lower, mullH, mullV);
        }
      }
    }

    // === Projecting 1F-2F crisp precast concrete portico box (#d2cec7) ===
    const pW = 21.5;
    const pProj = 4.2;
    const pZFront = halfD + pProj;
    const pCenterX = voidCenterX;
    // Outer concrete frame: roof slab, side cheeks, fascia beam
    const pRoof = new THREE.Mesh(new THREE.BoxGeometry(pW, 0.72, pProj + 0.4), concreteMat);
    pRoof.position.set(pCenterX, 8.04, halfD + pProj * 0.5);
    const pFascia = new THREE.Mesh(new THREE.BoxGeometry(pW, 0.92, 0.75), concreteMat);
    pFascia.position.set(pCenterX, 4.18, pZFront - 0.36);
    const pFasciaTex = createCityHallFasciaTexture(1024, 128);
    const pFasciaSignMat = this._registerAtlasMat(this.signAtlas, pFasciaTex, '#d2cec7', {
      color: '#ffffff',
      roughness: 0.52,
    });
    const pFasciaSign = new THREE.Mesh(new THREE.PlaneGeometry(pW - 0.6, 0.88), pFasciaSignMat);
    pFasciaSign.position.set(pCenterX, 4.18, pZFront + 0.03);
    pFasciaSign.userData.noShadowCast = true;
    const pCeiling2F = new THREE.Mesh(new THREE.BoxGeometry(pW - 0.8, 0.24, pProj + 0.2), cedarSoffitMat);
    pCeiling2F.position.set(pCenterX, 3.68, halfD + pProj * 0.5);
    bldg.add(pRoof, pFascia, pFasciaSign, pCeiling2F);

    for (const sx of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.95, 8.4, pProj + 0.4), concreteMat);
      cheek.position.set(pCenterX + sx * (pW * 0.5 - 0.475), 4.2, halfD + pProj * 0.5);
      bldg.add(cheek);
    }

    // 2F continuous golden-blind glass ribbon w/ 6 prominent crisp white structural mullions + lower transom!
    const p2FW = pW - 1.9;
    const p2FH = 3.08;
    const p2FY = 6.16;
    const p2FGlass = new THREE.Mesh(new THREE.BoxGeometry(p2FW, p2FH, 0.16), glassMat);
    p2FGlass.position.set(pCenterX, p2FY, pZFront - 0.46);
    const p2FBlindsTop = new THREE.Mesh(new THREE.BoxGeometry(p2FW - 0.1, 2.02, 0.14), blindMat);
    p2FBlindsTop.position.set(pCenterX, p2FY + 0.46, pZFront - 0.34);
    const p2FBlindsBot = new THREE.Mesh(new THREE.BoxGeometry(p2FW - 0.1, 0.96, 0.14), blindLowerMat);
    p2FBlindsBot.position.set(pCenterX, p2FY - 1.02, pZFront - 0.34);
    // Crisp white perimeter rails + lower horizontal transom proudly in front of blinds (zero z-fighting)
    const p2FTopRail = new THREE.Mesh(new THREE.BoxGeometry(p2FW + 0.08, 0.14, 0.24), whiteMullionMat);
    p2FTopRail.position.set(pCenterX, p2FY + p2FH * 0.5 - 0.05, pZFront - 0.2);
    const p2FBotRail = new THREE.Mesh(new THREE.BoxGeometry(p2FW + 0.08, 0.14, 0.24), whiteMullionMat);
    p2FBotRail.position.set(pCenterX, p2FY - p2FH * 0.5 + 0.05, pZFront - 0.2);
    const p2FTransom = new THREE.Mesh(new THREE.BoxGeometry(p2FW + 0.08, 0.16, 0.26), whiteMullionMat);
    p2FTransom.position.set(pCenterX, p2FY - 0.52, pZFront - 0.18);
    bldg.add(p2FGlass, p2FBlindsTop, p2FBlindsBot, p2FTopRail, p2FBotRail, p2FTransom);
    // 6 prominent crisp vertical white structural mullions evenly spaced across the 7 ribbon bays
    const p2FBays = 7;
    for (let mi = 1; mi < p2FBays; mi++) {
      const mx = -p2FW * 0.5 + (mi / p2FBays) * p2FW;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.18, p2FH + 0.06, 0.28), whiteMullionMat);
      m.position.set(pCenterX + mx, p2FY, pZFront - 0.18);
      bldg.add(m);
    }

    // 3F clear frameless glass balustrade terrace above portico roof
    const pTerraceRail = new THREE.Mesh(new THREE.BoxGeometry(pW - 0.4, 1.05, 0.1), frostedGlassMat);
    pTerraceRail.position.set(pCenterX, 8.95, pZFront - 0.25);
    bldg.add(pTerraceRail);

    // 1F colonnade: 3 flamed-granite square columns + bronze vertical strips & medallions + glass entry doors
    for (const colOff of [-6.8, 0, 6.8]) {
      const gCol = new THREE.Mesh(new THREE.BoxGeometry(0.76, 3.68, 0.76), graniteMat);
      gCol.position.set(pCenterX + colOff, 1.84, pZFront - 0.52);
      const bStrip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.4, 0.8), darkBronzeMat);
      bStrip.position.set(pCenterX + colOff, 1.78, pZFront - 0.52);
      const med = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.82), darkBronzeMat);
      med.position.set(pCenterX + colOff, 3.22, pZFront - 0.52);
      bldg.add(gCol, bStrip, med);
    }
    const entryDoor = new THREE.Mesh(new THREE.BoxGeometry(10.8, 3.2, 0.24), atriumGlassMat);
    entryDoor.position.set(pCenterX, 1.6, halfD + 0.18);
    bldg.add(entryDoor);

    // Stainless bollards along portico apron
    for (let bx = -14; bx <= 14; bx += 3.5) {
      const boll = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.82, 8), silverMat);
      boll.position.set(pCenterX + bx, 0.41, pZFront + 1.25);
      bldg.add(boll);
    }

    // === East (+X), West (-X), North (-Z) facades: world-tiled terracotta grid + recessed white-mullioned windows ===
    const addSideGrid = (isXFace, sign) => {
      const span = isXFace ? D : W;
      const bays = isXFace ? 10 : 12;
      const step = span / bays;
      const facePos = sign * (isXFace ? halfW : halfD);
      for (let i = 0; i <= bays; i++) {
        const t = -span * 0.5 + i * step;
        const pier = new THREE.Mesh(
          makeWorldTiledBox(isXFace ? 0.52 : 0.46, H, isXFace ? 0.46 : 0.52, 2.0, 2.0),
          terracottaMat,
        );
        pier.position.set(isXFace ? facePos + sign * 0.18 : t, H * 0.5, isXFace ? t : facePos + sign * 0.18);
        bldg.add(pier);
      }
      for (let fl = 1; fl < floorYs.length; fl++) {
        const fy = floorYs[fl];
        const bh = fl === 8 ? 0.62 : 0.5;
        const beam = new THREE.Mesh(
          makeWorldTiledBox(isXFace ? 0.52 : span, bh, isXFace ? span : 0.52, 2.0, 2.0),
          terracottaMat,
        );
        beam.position.set(
          isXFace ? facePos + sign * 0.18 : 0,
          fl === 8 ? fy - 0.3 : fy,
          isXFace ? 0 : facePos + sign * 0.18,
        );
        bldg.add(beam);
      }
      for (let b = 0; b < bays; b++) {
        const t = -span * 0.5 + (b + 0.5) * step;
        const isCore = b >= 2 && b < bays - 2;
        for (let fl = 0; fl < 7; fl++) {
          const fy = floorYs[fl];
          const fh = floorYs[fl + 1] - fy;
          const wy = fy + fh * 0.5;
          const winW = isCore ? step - 0.88 : 0.88;
          const winH = fh - 0.82;
          const win = new THREE.Mesh(
            new THREE.BoxGeometry(isXFace ? 0.2 : winW, winH, isXFace ? winW : 0.2),
            glassMat,
          );
          win.position.set(isXFace ? facePos + sign * 0.05 : t, wy, isXFace ? t : facePos + sign * 0.05);
          bldg.add(win);
          if (isCore) {
            // Crisp off-white aluminum horizontal transom & vertical center mullion
            const hMull = new THREE.Mesh(
              new THREE.BoxGeometry(isXFace ? 0.24 : winW + 0.04, 0.13, isXFace ? winW + 0.04 : 0.24),
              whiteMullionMat,
            );
            hMull.position.set(
              isXFace ? facePos + sign * 0.08 : t,
              wy - winH * 0.22,
              isXFace ? t : facePos + sign * 0.08,
            );
            const vMull = new THREE.Mesh(
              new THREE.BoxGeometry(isXFace ? 0.24 : 0.11, winH, isXFace ? 0.11 : 0.24),
              whiteMullionMat,
            );
            vMull.position.set(isXFace ? facePos + sign * 0.08 : t, wy, isXFace ? t : facePos + sign * 0.08);
            bldg.add(hMull, vMull);
          }
          if (isCore && fl <= 2) {
            const louv = new THREE.Mesh(
              new THREE.BoxGeometry(isXFace ? 0.22 : winW, 0.72, isXFace ? winW : 0.22),
              louverMat,
            );
            louv.position.set(
              isXFace ? facePos + sign * 0.06 : t,
              fy + 0.78,
              isXFace ? t : facePos + sign * 0.06,
            );
            bldg.add(louv);
          }
        }
      }
    };
    addSideGrid(true, 1); // East (+X) facing 駅前通り
    addSideGrid(true, -1); // West (-X)
    addSideGrid(false, -1); // North (-Z)

    // East side low flat grey entrance canopy walkway facing 駅前通り
    const eCanopy = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.32, 11.4), concreteMat);
    eCanopy.position.set(halfW + 1.6, 3.8, -1.5);
    bldg.add(eCanopy);
    for (const czOff of [-6.0, 3.0]) {
      const ecPost = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.8, 0.28), darkBronzeMat);
      ecPost.position.set(halfW + 2.9, 1.9, czOff);
      bldg.add(ecPost);
    }

    // === Rooftop: west solar arrays, oval skylight dome, low penthouse, 3 lightning rods ===
    for (let sx = -18.5; sx <= -5.5; sx += 4.0) {
      for (const sz of [-14, -4, 6]) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.1, 5.2), solarMat);
        panel.position.set(sx, H - 0.1, sz);
        panel.rotation.x = 0.24;
        bldg.add(panel);
      }
    }
    const penthouse = new THREE.Mesh(new THREE.BoxGeometry(11.0, 2.2, 9.5), concreteMat);
    penthouse.position.set(11.0, H + 0.2, -11.0);
    bldg.add(penthouse);
    const roofSkylight = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 4.4, 0.8, 24), atriumGlassMat);
    roofSkylight.scale.set(1.2, 1.0, 0.85);
    roofSkylight.position.set(voidCenterX, H - 0.2, halfD - voidDepth * 0.52);
    bldg.add(roofSkylight);
    for (const lx of [-6.2, 0.4, 7.2]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, 6.2, 6), silverMat);
      rod.position.set(lx, H + 2.9, halfD - 0.5);
      bldg.add(rod);
    }

    ch.add(bldg);

    // === Civic Plaza South Forecourt (drop-off loop, frosted glass windscreen, clock monument, 3 west flagpoles, milestone) ===
    const plazaY = this.terrain.getHeightAt(cx, 240.0);
    const apron = new THREE.Mesh(new THREE.BoxGeometry(46.0, 0.14, 14.0), apronMat);
    apron.position.set(cx + 2.0, plazaY + 0.05, 237.5);
    apron.userData.noShadowCast = true;
    const dropOffRoad = new THREE.Mesh(new THREE.BoxGeometry(34.0, 0.08, 6.2), asphaltMat);
    dropOffRoad.position.set(cx + 2.0, plazaY + 0.04, 242.2);
    dropOffRoad.userData.noShadowCast = true;
    ch.add(apron, dropOffRoad);

    // Curved frosted-glass entrance wind-break screen island right in front of South portico
    const islandCurb = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.22, 2.4), graniteMat);
    islandCurb.position.set(cx + 2.0, plazaY + 0.11, 239.2);
    const windScreen = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.75, 0.14), frostedGlassMat);
    windScreen.position.set(cx + 2.0, plazaY + 1.08, 239.2);
    const windFrame = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.12, 0.2), silverMat);
    windFrame.position.set(cx + 2.0, plazaY + 1.98, 239.2);
    ch.add(islandCurb, windScreen, windFrame);

    // Double-arch brushed stainless-steel clock monument (SE forecourt, sano_cityhall_sw_2014.jpg)
    const clkX = -37.2;
    const clkZ = 240.2;
    const clkY = this.terrain.getHeightAt(clkX, clkZ);
    const clkPlinth = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 1.4), graniteMat);
    clkPlinth.position.set(clkX, clkY + 0.67, clkZ);
    const archGeom = new THREE.TorusGeometry(0.95, 0.09, 10, 24, Math.PI);
    const arch1 = new THREE.Mesh(archGeom, silverMat);
    arch1.position.set(clkX, clkY + 2.65, clkZ - 0.18);
    const arch2 = new THREE.Mesh(archGeom, silverMat);
    arch2.position.set(clkX, clkY + 2.65, clkZ + 0.18);
    for (const sx of [-0.95, 0.95]) {
      for (const sz of [-0.18, 0.18]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.35, 8), silverMat);
        leg.position.set(clkX + sx, clkY + 2.0, clkZ + sz);
        ch.add(leg);
      }
    }
    const clkFaceTex = createClockFaceTexture(128);
    const clkFaceMat = this._registerAtlasMat(this.signAtlas, clkFaceTex, '#f1ecde', {
      color: '#ffffff',
      roughness: 0.3,
    });
    const clkDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.24, 18), darkBronzeMat);
    clkDrum.rotation.x = Math.PI * 0.5;
    clkDrum.position.set(clkX, clkY + 3.85, clkZ);
    const clkF = new THREE.Mesh(new THREE.CircleGeometry(0.42, 18), clkFaceMat);
    clkF.position.set(clkX, clkY + 3.85, clkZ + 0.13);
    const clkB = new THREE.Mesh(new THREE.CircleGeometry(0.42, 18), clkFaceMat);
    clkB.rotation.y = Math.PI;
    clkB.position.set(clkX, clkY + 3.85, clkZ - 0.13);
    ch.add(clkPlinth, arch1, arch2, clkDrum, clkF, clkB);

    // Three ceremonial tall silver flagpoles along WEST forecourt edge (sano_cityhall_sw_2014.jpg)
    const flagCols = ['#1b5e43', '#1c4f91', '#c82b2e'];
    const cityFlagMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const cityFlagGeom = new THREE.PlaneGeometry(1.75, 1.05, 4, 1);
    const cityFlagMesh = new THREE.InstancedMesh(cityFlagGeom, cityFlagMat, flagCols.length);
    cityFlagMesh.userData.skipGtao = true;
    cityFlagMesh.userData.dynamic = true;
    cityFlagMesh.frustumCulled = false;
    const cityFlagEntries = [];
    const flagInitMat = new THREE.Matrix4();
    for (let i = 0; i < 3; i++) {
      const fx = -80.2;
      const fz = 233.5 + i * 2.8;
      const fy = this.terrain.getHeightAt(fx, fz);
      const fPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.45, 10), graniteMat);
      fPlinth.position.set(fx, fy + 0.22, fz);
      const fPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.085, 10.2, 8), silverMat);
      fPole.position.set(fx, fy + 5.2, fz);
      const fBall = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), goldFinialMat);
      fBall.position.set(fx, fy + 10.42, fz);
      ch.add(fPlinth, fPole, fBall);

      const x = fx + 0.92;
      const y = fy + 9.4;
      flagInitMat.makeTranslation(x, y, fz);
      cityFlagMesh.setMatrixAt(i, flagInitMat);
      cityFlagMesh.setColorAt(i, new THREE.Color(flagCols[i]));
      cityFlagEntries.push({ x, y, z: fz, baseYaw: 0, phase: i * 1.4, amp: 0.14 });
    }
    cityFlagMesh.instanceMatrix.needsUpdate = true;
    if (cityFlagMesh.instanceColor) cityFlagMesh.instanceColor.needsUpdate = true;
    ch.add(cityFlagMesh);
    this._cityFlagInstances = { mesh: cityFlagMesh, entries: cityFlagEntries };

    // Covered steel bicycle shelter on east edge + low boxwood hedges
    const bikeRoof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.14, 2.8), frostedGlassMat);
    bikeRoof.position.set(-25.8, plazaY + 2.35, 239.0);
    ch.add(bikeRoof);
    for (const bx of [-28.8, -22.8]) {
      const bp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.35, 8), silverMat);
      bp.position.set(bx, plazaY + 1.18, 239.0);
      ch.add(bp);
    }
    for (const hx of [-74.0, -68.0, -32.0]) {
      const hedge = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.68, 1.1), hedgeMat);
      hedge.position.set(hx, plazaY + 0.34, 240.0);
      ch.add(hedge);
    }

    // 佐野町道路元標 (Historic carved granite milestone at -53.73, 296.38 bordering 例幣使街道)
    const msX = -53.73;
    const msZ = 296.38;
    const msY = this.terrain.getHeightAt(msX, msZ);
    const msBase = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.24, 0.68), graniteMat);
    msBase.position.set(msX, msY + 0.12, msZ);
    const msPillar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.92, 0.32), apronMat);
    msPillar.position.set(msX, msY + 0.66, msZ);
    const msTex = createVerticalSignTexture('#c8c5bc', '#262420', '#7c786e', ['佐野町道路元標'], 96, 256);
    const msMat = this._registerAtlasMat(this.decalAtlas, msTex, '#c8c5bc', {
      color: '#ffffff',
      roughness: 0.78,
    });
    const msFace = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.74), msMat);
    msFace.position.set(msX, msY + 0.68, msZ + 0.17);
    msFace.userData.noShadowCast = true;
    ch.add(msBase, msPillar, msFace);

    this.cityManager.addCustomBoxCollider(cx, cz, 24.9, 26.5, yaw);
    this.group.add(ch);
  }

  _buildNttSanoBuilding() {
    // OSM way/448900974: cx=-23.1, cz=397.1, 亀井町 (visible straight down Ekimae-dori / Reiheishi Kaido!)
    const ntt = new THREE.Group();
    ntt.name = 'NttSanoBuildingAndTower';
    const nx = -23.1;
    const nz = 397.1;
    const y0 = this.terrain.getHeightAt(nx, nz);

    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#c9cbc8',
      roughness: 0.72,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: '#454c54',
      metalness: 0.48,
      roughness: 0.42,
    });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#2b4358', roughness: 0.18, metalness: 0.52 });
    const redTowerMat = new THREE.MeshStandardMaterial({
      color: '#c9241e',
      roughness: 0.44,
      metalness: 0.32,
    });
    const whiteTowerMat = new THREE.MeshStandardMaterial({
      color: '#f2f3f5',
      roughness: 0.44,
      metalness: 0.28,
    });
    const dishMat = new THREE.MeshStandardMaterial({ color: '#e6e8eb', roughness: 0.36, metalness: 0.25 });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: '#ff2b1c',
      emissive: new THREE.Color('#ff1e10'),
      emissiveIntensity: 1.5,
      roughness: 0.15,
    });
    this.beaconMaterials.push(beaconMat);

    // 4F modernist telecom core shell + upper mechanical deck (cleanly wraps 56.1m x 31.6m OSM footprint)
    const body = new THREE.Mesh(new THREE.BoxGeometry(32.0, 17.2, 56.8), concreteMat);
    body.position.set(nx, y0 + 8.6, nz);
    const mainParapet = new THREE.Mesh(new THREE.BoxGeometry(32.6, 0.6, 57.4), darkMetalMat);
    mainParapet.position.set(nx, y0 + 17.3, nz);
    ntt.add(body, mainParapet);

    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(27.6, 6.2, 39.0), concreteMat);
    upperDeck.position.set(nx, y0 + 20.3, nz - 2.0);
    const roofParapet = new THREE.Mesh(new THREE.BoxGeometry(28.2, 0.65, 39.6), darkMetalMat);
    roofParapet.position.set(nx, y0 + 23.6, nz - 2.0);
    ntt.add(upperDeck, roofParapet);

    // Wrap vertical modernist concrete louver fins & recessed dark-blue ribbon windows on ALL 4 facades!
    for (const sx of [-1, 1]) {
      for (let fz = -25.6; fz <= 25.6; fz += 3.2) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.65, 16.4, 0.32), concreteMat);
        fin.position.set(nx + sx * 16.15, y0 + 8.6, nz + fz);
        ntt.add(fin);
      }
      for (const fy of [5.8, 10.2, 14.4]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.9, 50.0), glassMat);
        win.position.set(nx + sx * 16.05, y0 + fy, nz);
        ntt.add(win);
      }
      // Upper deck ventilation louver bands
      const uVent = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.4, 34.0), darkMetalMat);
      uVent.position.set(nx + sx * 13.86, y0 + 20.6, nz - 2.0);
      ntt.add(uVent);
    }
    for (const sz of [-1, 1]) {
      for (let fx = -12.8; fx <= 12.8; fx += 3.2) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 16.4, 0.65), concreteMat);
        fin.position.set(nx + fx, y0 + 8.6, nz + sz * 28.55);
        ntt.add(fin);
      }
      for (const fy of [5.8, 10.2, 14.4]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(27.0, 1.9, 0.28), glassMat);
        win.position.set(nx, y0 + fy, nz + sz * 28.45);
        ntt.add(win);
      }
      const uVentZ = new THREE.Mesh(new THREE.BoxGeometry(23.0, 1.4, 0.28), darkMetalMat);
      uVentZ.position.set(nx, y0 + 20.6, nz - 2.0 + sz * 19.56);
      ntt.add(uVentZ);
    }

    // Crisp NTT blue corporate fascia sign facing West (-X) and North (-Z)
    const nttSignMat = this._makeLitSignMat(
      '#0072bc',
      '#ffffff',
      '#7bc4ff',
      'NTT東日本 佐野ビル',
      'NTT EAST',
      512,
      140,
    );
    const nttSignW = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.2, 11.2), nttSignMat);
    nttSignW.position.set(nx - 16.2, y0 + 15.8, nz - 8.0);
    const nttSignN = new THREE.Mesh(new THREE.BoxGeometry(11.2, 2.2, 0.32), nttSignMat);
    nttSignN.position.set(nx, y0 + 15.8, nz - 28.55);
    ntt.add(nttSignW, nttSignN);

    // Iconic 7-band Red-and-White Steel Lattice Microwave Telecom Tower rising above roof (y0+23.6 -> y0+55.8 + 5.2m mast = 61m)
    const tower = new THREE.Group();
    const towerBaseY = y0 + 23.6;
    tower.position.set(nx - 1.5, towerBaseY, nz - 4.0);

    const bands = 7;
    const bandH = 4.6;
    const baseHalf = 4.6;
    const topHalf = 1.65;

    for (let b = 0; b < bands; b++) {
      const mat = b % 2 === 0 ? redTowerMat : whiteTowerMat;
      const yBot = b * bandH;
      const yTop = (b + 1) * bandH;
      const rBot = THREE.MathUtils.lerp(baseHalf, topHalf, b / bands);
      const rTop = THREE.MathUtils.lerp(baseHalf, topHalf, (b + 1) / bands);
      const rMid = 0.5 * (rBot + rTop);
      const legLen = Math.hypot(bandH, rBot - rTop);
      const tilt = Math.atan2(rBot - rTop, bandH);

      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
      for (const [sx, sz] of corners) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, legLen + 0.12, 8), mat);
        leg.position.set(sx * rMid, 0.5 * (yBot + yTop), sz * rMid);
        leg.rotation.z = sx * tilt;
        leg.rotation.x = -sz * tilt;
        tower.add(leg);
      }

      const span = rTop * 2;
      const diagLen = Math.hypot(span, bandH);
      const diagAng = Math.atan2(bandH, span);
      for (const s of [-1, 1]) {
        const hBarZ = new THREE.Mesh(new THREE.BoxGeometry(span, 0.16, 0.16), mat);
        hBarZ.position.set(0, yTop, s * rTop);
        const hBarX = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, span), mat);
        hBarX.position.set(s * rTop, yTop, 0);
        tower.add(hBarZ, hBarX);

        for (const dSign of [-1, 1]) {
          const diagZ = new THREE.Mesh(new THREE.BoxGeometry(diagLen, 0.1, 0.1), mat);
          diagZ.position.set(0, 0.5 * (yBot + yTop), s * rMid);
          diagZ.rotation.z = dSign * diagAng;
          const diagX = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, diagLen), mat);
          diagX.position.set(s * rMid, 0.5 * (yBot + yTop), 0);
          diagX.rotation.x = dSign * diagAng;
          tower.add(diagZ, diagX);
        }
      }
    }

    const totalH = bands * bandH;
    for (const [py, pRad, dishCount] of [
      [totalH * 0.62, 3.6, 3],
      [totalH * 0.9, 2.75, 3],
    ]) {
      const plat = new THREE.Mesh(new THREE.CylinderGeometry(pRad, pRad, 0.24, 8), darkMetalMat);
      plat.position.y = py;
      const rail = new THREE.Mesh(
        new THREE.CylinderGeometry(pRad + 0.05, pRad + 0.05, 0.95, 8, 1, true),
        darkMetalMat,
      );
      rail.position.y = py + 0.58;
      rail.userData.noShadowCast = true;
      tower.add(plat, rail);

      for (let d = 0; d < dishCount; d++) {
        const a = (d / dishCount) * Math.PI * 2 + py * 0.1;
        const dGroup = new THREE.Group();
        dGroup.position.set(Math.cos(a) * (pRad * 0.85), py + 1.15, Math.sin(a) * (pRad * 0.85));
        dGroup.rotation.y = -a + Math.PI * 0.5;
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.98, 0.72, 16), dishMat);
        drum.rotation.x = Math.PI * 0.5;
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 0.1, 16), whiteTowerMat);
        rim.rotation.x = Math.PI * 0.5;
        rim.position.z = 0.34;
        dGroup.add(drum, rim);
        tower.add(dGroup);
      }
    }

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 5.2, 8), whiteTowerMat);
    mast.position.y = totalH + 2.6;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), beaconMat);
    beacon.position.y = totalH + 5.35;
    beacon.userData.noShadowCast = true;
    tower.add(mast, beacon);

    ntt.add(tower);
    this.cityManager.addCustomBoxCollider(nx, nz, 16.0, 28.4);
    this.group.add(ntt);
  }

  _buildReiheishiHeritageAndRamen() {
    const rg = new THREE.Group();
    rg.name = 'ReiheishiHeritageAndRamen';

    const woodDarkMat = new THREE.MeshStandardMaterial({
      color: '#2f1f18',
      roughness: 0.72,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const cedarWainscotMat = new THREE.MeshStandardMaterial({
      color: '#4a3222',
      roughness: 0.78,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const darkAgedWallMat = new THREE.MeshStandardMaterial({ color: '#322e2b', roughness: 0.76 });
    const gablePlasterMat = new THREE.MeshStandardMaterial({
      color: '#4f5156',
      roughness: 0.84,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const plasterWhiteMat = new THREE.MeshStandardMaterial({ color: '#ece9e2', roughness: 0.82 });
    const stoneBaseMat = new THREE.MeshStandardMaterial({
      color: '#8e8c86',
      roughness: 0.86,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.55, 0.55),
    });
    const kawaraMat = new THREE.MeshStandardMaterial({
      map: this.texKawaraDark,
      metalness: 0.24,
      roughness: 0.48,
      side: THREE.DoubleSide,
    });
    const onigawaraMat = new THREE.MeshStandardMaterial({
      color: '#6b6f75',
      roughness: 0.55,
      metalness: 0.18,
    });
    const shojiMat = new THREE.MeshStandardMaterial({
      color: '#fff2d8',
      emissive: new THREE.Color('#ffbe6b'),
      emissiveIntensity: 0.34,
      roughness: 0.38,
    });
    const redBenchMat = new THREE.MeshStandardMaterial({ color: '#b82824', roughness: 0.72 });
    const hakamaMat = new THREE.MeshStandardMaterial({ color: '#6e5849', roughness: 0.78 });
    const bowlRedMat = new THREE.MeshStandardMaterial({ color: '#cf2d24', roughness: 0.42 });
    const darkIronMat = new THREE.MeshStandardMaterial({
      color: '#242628',
      roughness: 0.48,
      metalness: 0.55,
    });
    const solarMat = new THREE.MeshStandardMaterial({ color: '#203246', roughness: 0.22, metalness: 0.65 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#d0d5db', metalness: 0.65, roughness: 0.35 });
    this.emissiveMaterials.push({ mat: shojiMat, day: 0.16, night: 1.25 });

    // === 味噌まんじゅう 新井屋 佐野本町店 (EXACT corner parcel b.id=3080, cx=-437.26, cz=282.60, roofYaw=-0.024) ===
    const ax = -437.26;
    const az = 282.6;
    const ay = this.terrain.getHeightAt(ax, az);
    const araiyaYaw = -0.024;
    const araiya = new THREE.Group();
    araiya.position.set(ax, ay, az);
    araiya.rotation.y = araiyaYaw;

    // 11.7m (E-W) x 7.1m (N-S) hirairi kura-machiya facing South (+Z) onto 例幣使街道
    const w = 11.7;
    const d = 7.1;
    const aBase = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.36, d + 0.2), stoneBaseMat);
    aBase.position.y = 0.18;
    const aLower = new THREE.Mesh(new THREE.BoxGeometry(w, 3.0, d), cedarWainscotMat);
    aLower.position.y = 1.86;
    const aUpper = new THREE.Mesh(new THREE.BoxGeometry(w, 2.35, d), darkAgedWallMat);
    aUpper.position.y = 4.52;
    araiya.add(aBase, aLower, aUpper);

    // East gable weathered dark charcoal-grey plaster (#4f5156) framed by dark timber corner posts
    const ePlaster = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.1, d - 0.5), gablePlasterMat);
    ePlaster.position.set(w * 0.5 + 0.04, 2.9, 0);
    araiya.add(ePlaster);
    for (const pz of [-d * 0.5 + 0.12, d * 0.5 - 0.12]) {
      const cPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, 5.45, 0.24), woodDarkMat);
      cPost.position.set(w * 0.5 + 0.05, 2.9, pz);
      araiya.add(cPost);
    }

    // Heavy いぶし瓦 gabled roof (ridge E-W), thick stacked ridge + sculpted grey-white 鬼瓦 at East peak
    const aRoof = createGabledRoofMesh(w + 0.9, d + 1.35, 2.25, kawaraMat, gablePlasterMat);
    aRoof.position.y = 5.65;
    const aRidge = new THREE.Mesh(new THREE.BoxGeometry(w + 1.1, 0.42, 0.44), kawaraMat);
    aRidge.position.y = 7.98;
    const oniE = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.85, 0.72), onigawaraMat);
    oniE.position.set(w * 0.5 + 0.52, 8.15, 0);
    const oniW = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.72, 0.6), onigawaraMat);
    oniW.position.set(-w * 0.5 - 0.52, 8.08, 0);
    araiya.add(aRoof, aRidge, oniE, oniW);

    // Full-width 1F 下屋庇 tiled eave (proj 1.15m) + espresso wooden fascia + copper-cup rain chain (鎖樋) at west end
    const aEave = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.2, 1.48), kawaraMat);
    aEave.position.set(0, 3.22, d * 0.5 + 0.58);
    aEave.rotation.x = 0.25;
    const aFascia = new THREE.Mesh(new THREE.BoxGeometry(w + 0.65, 0.2, 0.14), woodDarkMat);
    aFascia.position.set(0, 3.0, d * 0.5 + 1.24);
    araiya.add(aEave, aFascia);

    // Copper-cup rain chain hanging at west eave corner
    for (let cy = 0.35; cy <= 2.9; cy += 0.24) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.032, 0.12, 8), darkIronMat);
      cup.position.set(-w * 0.5 + 0.25, cy, d * 0.5 + 1.12);
      araiya.add(cup);
    }

    // Leaning dark espresso roof signboard ('心楽し 新井屋の (林) 味噌まんじゅう') + LED uplights
    const signTex = createAraiyaSignTexture(1024, 256);
    const signMat = this._registerAtlasMat(this.signAtlas, signTex, '#2f1f18', {
      color: '#ffffff',
      roughness: 0.42,
    });
    const signGroup = new THREE.Group();
    signGroup.position.set(0.2, 4.32, d * 0.5 + 0.35);
    signGroup.rotation.x = -0.14;
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.65, 0.18), woodDarkMat);
    const signFace = new THREE.Mesh(new THREE.PlaneGeometry(7.05, 1.54), signMat);
    signFace.position.z = 0.1;
    signFace.userData.noShadowCast = true;
    signGroup.add(signBoard, signFace);
    for (const lx of [-2.4, 0, 2.4]) {
      const lampArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.28), darkIronMat);
      lampArm.position.set(lx, -0.82, 0.22);
      signGroup.add(lampArm);
    }
    araiya.add(signGroup);

    // Warm espresso sliding lattice/glass doors (引き戸)
    const aShoji = new THREE.Mesh(new THREE.BoxGeometry(8.2, 2.2, 0.14), shojiMat);
    aShoji.position.set(0.3, 1.38, d * 0.5 + 0.03);
    araiya.add(aShoji);
    for (let lx = -3.7; lx <= 4.3; lx += 0.52) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.28, 0.18), woodDarkMat);
      slat.position.set(lx, 1.38, d * 0.5 + 0.06);
      araiya.add(slat);
    }

    // Crisp WHITE/OFF-WHITE cotton noren (#f0eee8) with repeating black circular (林) crests (7 split panels)
    const wNorenTex = createWhiteNorenCrestTexture(7, 700, 128);
    const wNorenMat = this._registerAtlasMat(this.decalAtlas, wNorenTex, '#f0eee8', {
      color: '#ffffff',
      roughness: 0.78,
      side: THREE.FrontSide,
    });
    const wNorenF = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 0.58), wNorenMat);
    wNorenF.position.set(0.3, 2.66, d * 0.5 + 1.15);
    wNorenF.userData.skipGtao = true;
    wNorenF.userData.noShadowCast = true;
    const wNorenB = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 0.58), wNorenMat);
    wNorenB.rotation.y = Math.PI;
    wNorenB.position.set(0.3, 2.66, d * 0.5 + 1.13);
    wNorenB.userData.skipGtao = true;
    wNorenB.userData.noShadowCast = true;
    araiya.add(wNorenF, wNorenB);

    // West black vertical wood signboard + 'P ←' sign
    const wSignTex = createVerticalSignTexture(
      '#1f1916',
      '#f4f2ec',
      '#4a3a2e',
      ['味噌まんじゅう', '新井屋', 'P←'],
      144,
      512,
    );
    const wSignMat = this._registerAtlasMat(this.decalAtlas, wSignTex, '#1f1916', {
      color: '#ffffff',
      roughness: 0.55,
    });
    const wSignPost = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.45, 0.14), woodDarkMat);
    wSignPost.position.set(-w * 0.5 + 0.5, 1.48, d * 0.5 + 1.05);
    const wSignFace = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 2.34), wSignMat);
    wSignFace.position.set(-w * 0.5 + 0.5, 1.48, d * 0.5 + 1.13);
    wSignFace.userData.noShadowCast = true;
    araiya.add(wSignPost, wSignFace);

    // East full-height white cotton hanging shade banner (日よけ幕)
    const eBannerTex = createVerticalSignTexture(
      '#f4f2ec',
      '#1d1b18',
      '#d2cdc2',
      ['味噌まんじゅう', '心楽し 新井屋の'],
      192,
      512,
    );
    const eBannerMat = this._registerAtlasMat(this.decalAtlas, eBannerTex, '#f4f2ec', {
      color: '#ffffff',
      roughness: 0.82,
    });
    const eBanner = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.8), eBannerMat);
    eBanner.position.set(w * 0.5 - 0.85, 1.62, d * 0.5 + 1.05);
    eBanner.userData.noShadowCast = true;
    const eBannerE = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.8), eBannerMat);
    eBannerE.rotation.y = Math.PI * 0.5;
    eBannerE.position.set(w * 0.5 + 0.18, 1.62, 2.2);
    eBannerE.userData.noShadowCast = true;
    araiya.add(eBanner, eBannerE);

    // Two wooden benches draped in bright red cloth (#b82824) + seated 3D さのまる mascot on east bench!
    for (const bx of [-1.8, 1.7]) {
      const benchCloth = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.08, 0.56), redBenchMat);
      benchCloth.position.set(bx, 0.44, d * 0.5 + 0.65);
      araiya.add(benchCloth);
      for (const lx of [-0.65, 0.65]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.46), woodDarkMat);
        leg.position.set(bx + lx, 0.21, d * 0.5 + 0.65);
        araiya.add(leg);
      }
    }
    // Small solar panel leaning beside west bench (visible in t05116.jpg)
    const miniSolar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.04), solarMat);
    miniSolar.position.set(-2.95, 0.46, d * 0.5 + 0.68);
    miniSolar.rotation.x = -0.35;
    araiya.add(miniSolar);

    // Seated white-and-brown さのまる statue on east red bench
    const smX = 1.72;
    const smZ = d * 0.5 + 0.64;
    const smBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.4, 12), hakamaMat);
    smBody.position.set(smX, 0.68, smZ);
    const smHead = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 12), plasterWhiteMat);
    smHead.scale.set(1.06, 0.92, 0.95);
    smHead.position.set(smX, 1.04, smZ);
    const smHat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.31, 0.22, 14), plasterWhiteMat);
    smHat.position.set(smX, 1.28, smZ);
    const smRim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 14), bowlRedMat);
    smRim.position.set(smX, 1.18, smZ);
    araiya.add(smBody, smHead, smHat, smRim);

    // Dark crimson vertical のぼり flag ('味噌まんじゅう')
    addNoboriFlag(
      rg,
      ax + 5.9,
      ay,
      az + 5.1,
      0,
      '#7e2226',
      '#fff6e8',
      '#d8b343',
      '味噌まんじゅう',
      poleMat,
      this.flagMeshes,
      0.4,
      this.noboriAtlas,
      this._noboriEntries,
    );

    // Carved grey granite pillar reading '星宮神社 表参道' at SE corner sidewalk (t051115.jpg)
    const stX = ax + 6.15;
    const stZ = az + 4.35;
    const stY = this.terrain.getHeightAt(stX, stZ);
    const hoshiBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.46), stoneBaseMat);
    hoshiBase.position.set(stX, stY + 0.12, stZ);
    const hoshiPillar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.72, 0.28), stoneBaseMat);
    hoshiPillar.position.set(stX, stY + 1.08, stZ);
    const hoshiTex = createVerticalSignTexture('#9a9892', '#262420', '#66645e', ['星宮神社 表参道'], 96, 384);
    const hoshiMat = this._registerAtlasMat(this.decalAtlas, hoshiTex, '#9a9892', {
      color: '#ffffff',
      roughness: 0.8,
    });
    const hoshiFace = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 1.48), hoshiMat);
    hoshiFace.position.set(stX, stY + 1.1, stZ + 0.145);
    hoshiFace.userData.noShadowCast = true;
    rg.add(hoshiBase, hoshiPillar, hoshiFace);

    // === Rear 2F kawara annex b.id=2141 (cx=-437.44, cz=274.87, w=11.6, d=12.2) ===
    const rx = -437.44;
    const rz = 274.87;
    const ry = this.terrain.getHeightAt(rx, rz);
    const annex = new THREE.Group();
    annex.position.set(rx, ry, rz);
    annex.rotation.y = araiyaYaw;
    const annBody = new THREE.Mesh(new THREE.BoxGeometry(11.6, 5.4, 8.6), darkAgedWallMat);
    annBody.position.y = 2.7;
    const annRoof = createGabledRoofMesh(12.2, 9.4, 2.25, kawaraMat, gablePlasterMat);
    annRoof.position.y = 5.4;
    annex.add(annBody, annRoof);
    rg.add(annex);

    this.cityManager.addCustomBoxCollider(ax, az, 5.9, 3.6, araiyaYaw);
    this.cityManager.addCustomBoxCollider(rx, rz, 5.8, 4.3, araiyaYaw);
    rg.add(araiya);
    this.group.add(rg);
  }

  _buildOhashiBridge() {
    // 大橋（秋山川）: spans (-838.63, 264.96) west to (-796.65, 270.60) east (t051216.jpg, t051217.jpg)
    const br = new THREE.Group();
    br.name = 'OhashiBridge';

    const wx = -838.63;
    const wz = 264.96;
    const ex = -796.65;
    const ez = 270.6;
    const cx = 0.5 * (wx + ex);
    const cz = 0.5 * (wz + ez);
    const span = Math.hypot(ex - wx, ez - wz); // ~42.36m
    const yaw = -Math.atan2(ez - wz, ex - wx); // ~ -0.1335 rad
    const deckY = Math.max(this.terrain.getHeightAt(wx, wz), this.terrain.getHeightAt(ex, ez)) + 0.14;

    const grp = new THREE.Group();
    grp.position.set(cx, deckY, cz);
    grp.rotation.y = yaw;

    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#b4b2ac',
      roughness: 0.84,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.42, 0.42),
    });
    const pierDarkMat = new THREE.MeshStandardMaterial({ color: '#82817c', roughness: 0.88 });
    const tealSteelMat = new THREE.MeshStandardMaterial({
      color: '#4b7c84',
      roughness: 0.48,
      metalness: 0.42,
    });
    const verdigrisLanternMat = new THREE.MeshStandardMaterial({
      color: '#6d8e92',
      roughness: 0.45,
      metalness: 0.38,
    });
    const rustTrimMat = new THREE.MeshStandardMaterial({
      color: '#9e4a38',
      roughness: 0.65,
      metalness: 0.25,
    });
    const pedDeckMat = new THREE.MeshStandardMaterial({
      color: '#8c423c',
      roughness: 0.86,
      normalMap: this.texAsphaltNor,
      normalScale: new THREE.Vector2(0.3, 0.3),
    });
    const glassGlowMat = new THREE.MeshStandardMaterial({
      color: '#e8efd9',
      emissive: new THREE.Color('#ffda92'),
      emissiveIntensity: 0.18,
      roughness: 0.28,
    });
    this.emissiveMaterials.push({ mat: glassGlowMat, day: 0.08, night: 1.35 });

    // Art Deco reinforced concrete parapet walls with vertical cutout balustrade slots on North (-6.5) and South (+6.5)
    for (const sz of [-6.5, 6.5]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(span, 0.32, 0.46), concreteMat);
      curb.position.set(0, 0.16, sz);
      const topRailCap = new THREE.Mesh(new THREE.BoxGeometry(span, 0.2, 0.46), concreteMat);
      topRailCap.position.set(0, 0.98, sz);
      const topTube = new THREE.Mesh(new THREE.BoxGeometry(span, 0.08, 0.12), tealSteelMat);
      topTube.position.set(0, 1.18, sz);
      grp.add(curb, topRailCap, topTube);

      for (let bx = -span * 0.5 + 2.2; bx <= span * 0.5 - 2.2; bx += 1.05) {
        const bal = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.62, 0.32), concreteMat);
        bal.position.set(bx, 0.58, sz);
        grp.add(bal);
      }

      // 4 heavy fluted concrete end piers (親柱) with bronze '秋山川' plaque & verdigris cylindrical steel lantern caps
      const plaqueTex = createVerticalSignTexture('#383129', '#d2bc88', '#685940', ['秋山川'], 64, 192);
      const plaqueMat = this._registerAtlasMat(this.decalAtlas, plaqueTex, '#383129', {
        color: '#ffffff',
        roughness: 0.42,
        metalness: 0.55,
      });
      for (const sx of [-1, 1]) {
        const px = sx * (span * 0.5 - 0.7);
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, 1.15), concreteMat);
        pylon.position.set(px, 1.07, sz);
        const pylonCap = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.22, 1.28), concreteMat);
        pylonCap.position.set(px, 2.22, sz);
        grp.add(pylon, pylonCap);

        // Fluted vertical ribs on outer end faces
        for (const rOff of [-0.36, -0.12, 0.12, 0.36]) {
          const rib = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 1.2), concreteMat);
          rib.position.set(px + sx * 0.02, 1.65, sz + rOff * 0.85);
          grp.add(rib);
        }

        const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.72), plaqueMat);
        plaque.rotation.y = sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        plaque.position.set(px + sx * 0.59, 1.05, sz);
        plaque.userData.noShadowCast = true;
        grp.add(plaque);

        // Verdigris cylindrical steel lantern cap with lattice glass windows
        const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.55, 12), verdigrisLanternMat);
        lBase.position.set(px, 2.6, sz);
        const lGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.62, 12), glassGlowMat);
        lGlass.position.set(px, 3.16, sz);
        lGlass.userData.noShadowCast = true;
        const lTop = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 12), verdigrisLanternMat);
        lTop.position.set(px, 3.54, sz);
        grp.add(lBase, lGlass, lTop);
      }
    }

    // Separate parallel steel truss-girder pedestrian footbridge immediately on SOUTH side (z=+8.3m)
    const pedZ = 8.3;
    const pedDeck = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.26, 2.5), pedDeckMat);
    pedDeck.position.set(0, 0.02, pedZ);
    const pedGirder = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.58, 0.22), tealSteelMat);
    pedGirder.position.set(0, -0.32, pedZ + 1.18);
    const pedRustTrim = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.16, 2.62), rustTrimMat);
    pedRustTrim.position.set(0, 0.18, pedZ);
    grp.add(pedDeck, pedGirder, pedRustTrim);

    for (const rz of [pedZ - 1.18, pedZ + 1.18]) {
      const topR = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.1, 0.1), tealSteelMat);
      topR.position.set(0, 1.24, rz);
      const botR = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.08, 0.08), tealSteelMat);
      botR.position.set(0, 0.38, rz);
      grp.add(topR, botR);
      for (let px = -span * 0.5; px <= span * 0.5; px += 2.65) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.05, 0.1), tealSteelMat);
        post.position.set(px, 0.72, rz);
        grp.add(post);
      }
      for (let px = -span * 0.5 + 0.5; px <= span * 0.5 - 0.5; px += 0.52) {
        const picket = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.84, 0.03), tealSteelMat);
        picket.position.set(px, 0.8, rz);
        grp.add(picket);
      }
    }

    // 4 cylindrical concrete river piers standing beneath bridge + concrete energy-dissipating riverbed blocks
    for (const px of [-13.5, -4.5, 4.5, 13.5]) {
      const pierCap = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 17.2), pierDarkMat);
      pierCap.position.set(px, -0.58, 1.1);
      grp.add(pierCap);
      for (const pz of [-4.2, 2.2, 8.1]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.82, 4.8, 12), pierDarkMat);
        col.position.set(px, -3.2, pz);
        grp.add(col);
      }
    }
    for (let bx = -15; bx <= 15; bx += 3.2) {
      for (const bz of [-8.8, -11.4, 11.2, 13.8]) {
        const blk = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.9, 1.15), pierDarkMat);
        blk.position.set(bx, -5.0, bz);
        grp.add(blk);
      }
    }

    br.add(grp);
    this.group.add(br);
  }

  _buildSanoChurch() {
    // 国登録有形文化財『日本キリスト教団 佐野教会』(1934, main nave b.id=466: -102.56, 559.77; rear bell-tower annex b.id=4621: -105.57, 574.28)
    const ch = new THREE.Group();
    ch.name = 'SanoChurchHeritage';
    const cx = -102.56;
    const cz = 559.77;
    const churchYaw = -0.0526;
    const y0 = this.terrain.getHeightAt(cx, cz);
    ch.position.set(cx, y0, cz);
    ch.rotation.y = churchYaw;
    // Align entrance northward (-Z) facing 金屋仲町通り
    const wallMat = new THREE.MeshStandardMaterial({
      map: this.texChurchClapboard,
      roughness: 0.78,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#f4efe8', roughness: 0.72 });
    const slateMat = new THREE.MeshStandardMaterial({
      map: this.texKawaraDark,
      roughness: 0.52,
      side: THREE.DoubleSide,
    });
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#8a867e', roughness: 0.88 });
    const winMat = new THREE.MeshStandardMaterial({
      color: '#465e78',
      emissive: new THREE.Color('#ffdfb0'),
      emissiveIntensity: 0.25,
      roughness: 0.16,
      metalness: 0.45,
    });
    const crossMat = new THREE.MeshStandardMaterial({ color: '#f5f2ea', metalness: 0.35, roughness: 0.32 });
    this.emissiveMaterials.push({ mat: winMat, day: 0.12, night: 1.2 });

    // Stone plinth & pale rose-pink horizontal clapboard sanctuary nave (wraps 6.8m OSM height cleanly)
    const base = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.55, 9.6), stoneMat);
    base.position.y = 0.27;
    const nave = new THREE.Mesh(new THREE.BoxGeometry(6.8, 6.45, 9.2), wallMat);
    nave.position.y = 3.77;
    ch.add(base, nave);

    // Cream-white corner pilasters
    for (const sx of [-3.38, 3.38]) {
      for (const sz of [-4.58, 4.58]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(0.24, 6.6, 0.24), trimMat);
        pil.position.set(sx, 3.75, sz);
        pil.userData.noShadowCast = true;
        ch.add(pil);
      }
    }

    // Steep dark gabled sanctuary roof oriented along Z axis
    const naveRoof = createGabledRoofMesh(10.0, 7.8, 3.65, slateMat, wallMat);
    naveRoof.rotation.y = Math.PI * 0.5;
    naveRoof.position.y = 7.0;
    ch.add(naveRoof);

    // Gothic pointed-arch windows along East (+X) and West (-X) walls
    for (const side of [-1, 1]) {
      for (const wz of [-2.4, 0, 2.4]) {
        const wFrame = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.35, 1.08), trimMat);
        wFrame.position.set(side * 3.42, 3.55, wz);
        wFrame.userData.noShadowCast = true;
        const wPane = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.1, 0.8), winMat);
        wPane.position.set(side * 3.44, 3.55, wz);
        wPane.userData.noShadowCast = true;
        const arch = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.72, 4), trimMat);
        arch.rotation.y = Math.PI * 0.25;
        arch.scale.set(0.26, 1.0, 1.0);
        arch.position.set(side * 3.42, 4.92, wz);
        arch.userData.noShadowCast = true;
        ch.add(wFrame, wPane, arch);
      }
    }

    // Asymmetric North (-Z) entrance steeple bell tower + Christian cross spire
    const tower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 9.6, 2.6), wallMat);
    tower.position.set(-2.05, 4.9, -4.7);
    const towerBelt = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.24, 2.8), trimMat);
    towerBelt.position.set(-2.05, 6.9, -4.7);
    towerBelt.userData.noShadowCast = true;
    const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(2.15, 3.4, 4), slateMat);
    towerRoof.rotation.y = Math.PI * 0.25;
    towerRoof.position.set(-2.05, 11.35, -4.7);
    ch.add(tower, towerBelt, towerRoof);

    // Gleaming white steeple cross
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.65, 0.14), crossMat);
    crossV.position.set(-2.05, 13.6, -4.7);
    crossV.userData.noShadowCast = true;
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.14), crossMat);
    crossH.position.set(-2.05, 13.95, -4.7);
    crossH.userData.noShadowCast = true;
    ch.add(crossV, crossH);

    // Entrance door & heritage plaque facing North (-Z)
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 2.35, 0.2),
      new THREE.MeshStandardMaterial({ color: '#4d352a', roughness: 0.72 }),
    );
    door.position.set(1.0, 1.65, -4.52);
    door.userData.noShadowCast = true;
    const signMat = this._makeLitSignMat(
      '#40312b',
      '#f7f3eb',
      '#dfb8b4',
      '日本キリスト教団 佐野教会',
      '登録有形文化財（昭和9年建築）',
      384,
      112,
    );
    const sign = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.72, 0.12), signMat);
    sign.position.set(1.0, 3.35, -4.58);
    sign.userData.noShadowCast = true;
    ch.add(door, sign);

    this.cityManager.addCustomBoxCollider(cx, cz, 3.6, 5.0, churchYaw);
    this.group.add(ch);
  }

  _buildSanoYakuyokeDaishiAndBussankan() {
    const tg = new THREE.Group();
    tg.name = 'SanoYakuyokeDaishiAndBussankan';

    // Shared photo-verified materials (reused across all temple halls to keep draw calls minimal)
    const keyakiDarkMat = new THREE.MeshStandardMaterial({
      color: '#2e241d',
      roughness: 0.76,
      emissive: new THREE.Color('#0f0a06'),
      emissiveIntensity: 0.25,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.45, 0.45),
    });
    const espressoWoodMat = new THREE.MeshStandardMaterial({
      color: '#3b281c',
      roughness: 0.72,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.42, 0.42),
    });
    const vermilionMat = new THREE.MeshStandardMaterial({
      color: '#92211b',
      roughness: 0.44,
      metalness: 0.08,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.22, 0.22),
    });
    const fenceVermilionMat = new THREE.MeshStandardMaterial({ color: '#be1f1c', roughness: 0.48 });
    const plasterMat = new THREE.MeshStandardMaterial({
      color: '#eeece7',
      roughness: 0.8,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.3, 0.3),
    });
    const stoneBaseMat = new THREE.MeshStandardMaterial({
      color: '#94938d',
      roughness: 0.86,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: this.texPaverRough,
    });
    const graniteLightMat = new THREE.MeshStandardMaterial({
      color: '#c6c5be',
      roughness: 0.78,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.4, 0.4),
    });
    const boulderDarkMat = new THREE.MeshStandardMaterial({ color: '#4a4b49', roughness: 0.92 });
    const kawaraCharcoalMat = new THREE.MeshStandardMaterial({
      map: this.texKawaraCharcoal,
      metalness: 0.28,
      roughness: 0.44,
      side: THREE.DoubleSide,
    });
    const verdigrisMat = new THREE.MeshStandardMaterial({
      map: this.texVerdigris,
      metalness: 0.36,
      roughness: 0.5,
      side: THREE.DoubleSide,
    });
    const verdigrisMintMat = new THREE.MeshStandardMaterial({
      map: this.texVerdigrisSoft,
      metalness: 0.32,
      roughness: 0.48,
      side: THREE.DoubleSide,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#e0bc46',
      metalness: 0.9,
      roughness: 0.18,
      emissive: new THREE.Color('#6a4508'),
      emissiveIntensity: 0.12,
    });
    const bellGoldMat = new THREE.MeshStandardMaterial({
      color: '#d6b042',
      metalness: 0.92,
      roughness: 0.16,
      emissive: new THREE.Color('#7a5206'),
      emissiveIntensity: 0.16,
    });
    const darkIronMat = new THREE.MeshStandardMaterial({
      color: '#2b2d30',
      metalness: 0.65,
      roughness: 0.38,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#d8dde2', metalness: 0.68, roughness: 0.32 });
    const yellowBarrierMat = new THREE.MeshStandardMaterial({
      color: '#e2b82a',
      roughness: 0.48,
      metalness: 0.22,
    });
    const polyCanopyMat = new THREE.MeshStandardMaterial({
      color: '#e4e8ea',
      roughness: 0.36,
      metalness: 0.1,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
    });
    const foliageMat = new THREE.MeshStandardMaterial({ color: '#274624', roughness: 0.9 });
    const foliageMidMat = new THREE.MeshStandardMaterial({ color: '#35592e', roughness: 0.88 });
    const foliageLightMat = new THREE.MeshStandardMaterial({ color: '#456b35', roughness: 0.86 });
    const azaleaBlossomMat = new THREE.MeshStandardMaterial({ color: '#cf5e82', roughness: 0.82 });
    const azaleaBlossomSoftMat = new THREE.MeshStandardMaterial({ color: '#e287a4', roughness: 0.8 });
    const hondoKawaraMat = new THREE.MeshStandardMaterial({
      map: this.texHondoKawara,
      metalness: 0.36,
      roughness: 0.38,
      side: THREE.DoubleSide,
    });
    const sandoGraniteMat = new THREE.MeshStandardMaterial({
      map: this.texGraniteFlagstone,
      roughness: 0.8,
      metalness: 0.04,
      normalMap: this.texPaverNorFine,
      normalScale: new THREE.Vector2(0.26, 0.26),
    });
    const sandoCurbMat = new THREE.MeshStandardMaterial({ color: '#8a8d87', roughness: 0.82 });
    const sanctuaryDarkMat = new THREE.MeshStandardMaterial({ color: '#1b130e', roughness: 0.92 });
    const altarGlowMat = new THREE.MeshStandardMaterial({
      color: '#f5cf6e',
      emissive: new THREE.Color('#ffaa38'),
      emissiveIntensity: 0.72,
      roughness: 0.32,
      metalness: 0.55,
    });
    this.emissiveMaterials.push({ mat: altarGlowMat, day: 0.65, night: 1.85 });
    const bambooMat = new THREE.MeshStandardMaterial({ color: '#b79a5e', roughness: 0.82 });
    const hempRopeMat = new THREE.MeshStandardMaterial({ color: '#c4b18a', roughness: 0.9 });
    const postboxRedMat = new THREE.MeshStandardMaterial({
      color: '#cc2922',
      roughness: 0.4,
      metalness: 0.25,
    });

    const aoiMedallionTex = createAoiMonMedallionTexture(256);
    const aoiMedallionMat = this._registerAtlasMat(this.decalAtlas, aoiMedallionTex, '#2d3136', {
      color: '#ffffff',
      roughness: 0.32,
      metalness: 0.55,
    });
    const partedMakuTex = createPartedMakuTexture(1024, 256);
    const partedMakuMat = this._registerAtlasMat(this.cutoutAtlas, partedMakuTex, null, {
      color: '#ffffff',
      roughness: 0.78,
    });
    this.emissiveMaterials.push({ mat: goldMat, day: 0.12, night: 0.5 });
    this.emissiveMaterials.push({ mat: bellGoldMat, day: 0.14, night: 0.65 });

    const markNoShadow = (obj) => {
      obj.traverse((child) => {
        if (child.isMesh || child.isInstancedMesh) child.userData.noShadowCast = true;
      });
      return obj;
    };

    // Helper: gold-tipped circular 軒丸瓦 eave tiles & rectangular 垂木鼻 rafter ends along eaves
    const addGoldEaveTips = (parent, width, depth, yPos, spacing = 0.52, includeSides = false) => {
      const tileG = new THREE.CylinderGeometry(0.085, 0.085, 0.06, 8);
      tileG.rotateX(Math.PI * 0.5);
      const rafterG = new THREE.BoxGeometry(0.075, 0.075, 0.06);
      const countX = Math.max(4, Math.floor(width / spacing));
      for (let i = 0; i <= countX; i++) {
        const x = -width * 0.5 + (i / countX) * width;
        for (const s of [-1, 1]) {
          const t = new THREE.Mesh(tileG, goldMat);
          t.position.set(x, yPos + 0.14, s * (depth * 0.5 + 0.02));
          t.userData.noShadowCast = true;
          const r = new THREE.Mesh(rafterG, goldMat);
          r.position.set(x, yPos - 0.16, s * (depth * 0.5 - 0.12));
          r.userData.noShadowCast = true;
          parent.add(t, r);
        }
      }
      if (includeSides) {
        const tileGS = tileG.clone();
        tileGS.rotateY(Math.PI * 0.5);
        const countZ = Math.max(4, Math.floor(depth / spacing));
        for (let i = 0; i <= countZ; i++) {
          const z = -depth * 0.5 + (i / countZ) * depth;
          for (const s of [-1, 1]) {
            const t = new THREE.Mesh(tileGS, goldMat);
            t.position.set(s * (width * 0.5 + 0.02), yPos + 0.14, z);
            t.userData.noShadowCast = true;
            parent.add(t);
          }
        }
      }
    };

    // Helper: organic multi-cluster Japanese black pine (黒松 niwaki) w/ gnarled multi-segment trunk & layered needle pads
    const addNiwakiPine = (parent, x, y, z, scale = 1.0, yawSeed = 0) => {
      const tree = new THREE.Group();
      tree.position.set(x, y, z);
      tree.rotation.y = yawSeed;
      const gMats = [foliageMat, foliageMidMat, foliageLightMat];
      // Gnarled 3-segment curved trunk
      const tSegs = [
        [0.0, 0.55, 0.0, 0.22, 0.17, 1.25, 0.0, 0.24],
        [0.18, 1.55, 0.06, 0.17, 0.13, 1.1, 0.08, -0.34],
        [-0.08, 2.48, 0.02, 0.13, 0.09, 1.0, -0.06, 0.28],
      ];
      for (const [sx, sy, sz, rb, rt, len, rx, rz] of tSegs) {
        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(rt * scale, rb * scale, len * scale, 7),
          keyakiDarkMat,
        );
        seg.position.set(sx * scale, sy * scale, sz * scale);
        seg.rotation.set(rx, 0, rz);
        tree.add(seg);
      }
      // Spreading angular branches + overlapping irregular foliage tuft clusters per pad
      const padDefs = [
        [-0.95, 1.82, 0.42, 0.72, 0.14, 0.65],
        [0.98, 2.15, -0.28, 0.78, -0.1, 0.68],
        [-0.38, 2.65, -0.62, 0.68, 0.12, 0.6],
        [0.32, 3.08, 0.26, 0.76, -0.05, 0.68],
        [0.0, 3.45, -0.08, 0.64, 0.0, 0.58],
      ];
      padDefs.forEach(([px, py, pz, pr], pi) => {
        const brLen = Math.hypot(px, py * 0.25, pz) * scale;
        const br = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045 * scale, 0.085 * scale, brLen, 6),
          keyakiDarkMat,
        );
        br.position.set(px * 0.48 * scale, (py - 0.25) * scale, pz * 0.48 * scale);
        br.rotation.set(pz * 0.75, 0, -px * 0.85);
        tree.add(br);
        // Cluster 5 irregular flat needle tufts per pad (organic silhouette, zero pancake spheres!)
        for (let ti = 0; ti < 5; ti++) {
          const ang = ti * 1.256 + pi * 0.9;
          const dist = (ti === 0 ? 0.0 : pr * 0.42) * scale;
          const tr = (ti === 0 ? pr * 0.58 : pr * (0.36 + ((ti + pi) % 3) * 0.06)) * scale;
          const tuft = new THREE.Mesh(new THREE.IcosahedronGeometry(tr, 0), gMats[(ti + pi) % gMats.length]);
          tuft.scale.set(1.25 + (ti % 2) * 0.2, 0.34 + (ti % 3) * 0.06, 1.05 + ((ti + 1) % 2) * 0.22);
          tuft.position.set(
            px * scale + Math.cos(ang) * dist,
            py * scale + (ti === 0 ? 0.08 : -0.02 + (ti % 2) * 0.09) * scale,
            pz * scale + Math.sin(ang) * dist,
          );
          tuft.rotation.set(((ti % 3) - 1) * 0.12, ang, (((ti + pi) % 3) - 1) * 0.1);
          tree.add(tuft);
        }
      });
      markNoShadow(tree);
      parent.add(tree);
    };

    // Helper: lush deep-green clipped azalea & boxwood hedge bank w/ delicate natural pink blossom sprigs behind rope border
    const addClippedAzaleaBank = (parent, xStart, xEnd, zEdge, sideSign = -1) => {
      const gMats = [foliageMat, foliageMidMat, foliageLightMat];
      const len = Math.abs(xEnd - xStart);
      const xMin = Math.min(xStart, xEnd);
      const steps = Math.max(4, Math.floor(len / 1.15));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const px = xMin + t * len;
        const pz = zEdge + sideSign * (1.05 + Math.sin(i * 2.1) * 0.18);
        const py = this.terrain.getHeightAt(px, pz);
        // Layered rounded boxwood/azalea base mound (3 natural greens)
        for (let tier = 0; tier < 3; tier++) {
          const rad = 0.86 - tier * 0.16 + Math.abs(Math.sin(i * 3.7 + tier * 1.9)) * 0.2;
          const m = new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 1), gMats[(i + tier) % gMats.length]);
          m.scale.set(1.22, 0.56 + tier * 0.08, 1.05);
          m.position.set(
            px + (tier - 1) * 0.28,
            py + 0.34 + tier * 0.22 + (tier === 2 ? Math.abs(Math.sin(i * 1.7)) * 0.16 : 0),
            pz + sideSign * (tier * 0.42 + (i % 2) * 0.12),
          );
          m.rotation.set(tier * 0.18, i * 1.1, 0.12 * (tier - 1));
          m.userData.noShadowCast = true;
          parent.add(m);
        }
        // Subtle natural scattered small pink blossom sprigs tucked across the sunlit green face (Soushuuji_001.jpg!)
        const sprigCount = i % 2 === 0 ? 5 : 4;
        for (let b = 0; b < sprigCount; b++) {
          const hash = Math.sin(i * 17.3 + b * 41.7);
          const br = 0.1 + Math.abs(Math.cos(i * 7.1 + b * 11.3)) * 0.08;
          const sprig = new THREE.Mesh(
            new THREE.IcosahedronGeometry(br, 0),
            (i + b) % 2 === 0 ? azaleaBlossomMat : azaleaBlossomSoftMat,
          );
          sprig.scale.set(1.15, 0.72, 1.0);
          sprig.position.set(
            px + hash * 0.62,
            py + 0.42 + (b % 3) * 0.22 + Math.abs(hash) * 0.14,
            pz - sideSign * (0.38 + (b % 2) * 0.24),
          );
          sprig.userData.noShadowCast = true;
          parent.add(sprig);
        }
      }
      // Low cedar post-and-double-hemp-rope border hugging the sando curb edge
      const postCount = Math.max(3, Math.floor(len / 2.2));
      for (let p = 0; p <= postCount; p++) {
        const px = xMin + (p / postCount) * len;
        const py = this.terrain.getHeightAt(px, zEdge);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.86, 6), espressoWoodMat);
        post.position.set(px, py + 0.46, zEdge);
        post.userData.noShadowCast = true;
        parent.add(post);
        if (p < postCount) {
          const nx = xMin + ((p + 1) / postCount) * len;
          const ny = this.terrain.getHeightAt(nx, zEdge);
          const segLen = Math.hypot(nx - px, ny - py);
          const slopeAng = Math.atan2(ny - py, nx - px);
          for (const ry of [0.46, 0.76]) {
            const rope = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.032, 0.032), hempRopeMat);
            rope.position.set((px + nx) * 0.5, (py + ny) * 0.5 + ry, zEdge);
            rope.rotation.z = slopeAng;
            rope.userData.noShadowCast = true;
            parent.add(rope);
          }
        }
      }
    };

    // Shared alpha-cutout botanical zelkova/camphor leaf-sprig texture for temple & Bussankan trees (1 shared draw call)
    const leafCanvas = document.createElement('canvas');
    leafCanvas.width = 256;
    leafCanvas.height = 256;
    const lctx = leafCanvas.getContext('2d');
    if (lctx) {
      lctx.clearRect(0, 0, 256, 256);
      lctx.strokeStyle = '#3b2f24';
      lctx.lineCap = 'round';
      const twig = (x0, y0, x1, y1, w) => {
        lctx.lineWidth = w;
        lctx.beginPath();
        lctx.moveTo(x0, y0);
        lctx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 - 8, x1, y1);
        lctx.stroke();
      };
      twig(128, 244, 128, 38, 4.5);
      twig(128, 190, 48, 108, 3.0);
      twig(128, 178, 208, 98, 3.0);
      twig(128, 126, 60, 56, 2.4);
      twig(128, 118, 196, 52, 2.4);
      const greens = ['#23361b', '#2d4422', '#38522a', '#446133', '#52703c', '#5f7d45', '#314925'];
      for (let i = 0; i < 165; i++) {
        const s1 = Math.sin(i * 12.9898) * 43758.5453;
        const r1 = s1 - Math.floor(s1);
        const s2 = Math.sin(i * 78.233 + 1.7) * 29431.13;
        const r2 = s2 - Math.floor(s2);
        const s3 = Math.sin(i * 39.41 + 3.1) * 19387.71;
        const r3 = s3 - Math.floor(s3);
        const ang = r1 * Math.PI * 2;
        const dist = Math.pow(r2, 0.62) * 96;
        const lx = 128 + Math.cos(ang) * dist;
        const ly = 126 + Math.sin(ang) * dist * 0.92;
        lctx.save();
        lctx.translate(lx, ly);
        lctx.rotate(ang + (r3 - 0.5) * 1.2);
        lctx.fillStyle = greens[i % greens.length];
        lctx.beginPath();
        lctx.ellipse(0, 0, 12 + r3 * 7, 6 + r1 * 3.5, 0, 0, Math.PI * 2);
        lctx.fill();
        lctx.restore();
      }
    }
    const templeLeafTex = new THREE.CanvasTexture(leafCanvas);
    templeLeafTex.colorSpace = THREE.SRGBColorSpace;
    templeLeafTex.anisotropy = 4;
    const templeLeafCardMat = new THREE.MeshStandardMaterial({
      map: templeLeafTex,
      alphaTest: 0.42,
      roughness: 0.84,
      metalness: 0.01,
      side: THREE.DoubleSide,
    });

    // Helper: tall mature zelkova/ginkgo shade tree framing temple approach (Soushuuji_001.jpg)
    const addMatureShadeTree = (parent, x, z, height = 10.6, yawSeed = 0) => {
      const y = this.terrain.getHeightAt(x, z);
      const tree = new THREE.Group();
      tree.position.set(x, y, z);
      tree.rotation.y = yawSeed;
      // Flared base root collar + tall straight sturdy trunk
      const root = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.56, 1.4, 8), keyakiDarkMat);
      root.position.y = 0.65;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.39, height * 0.58, 9), keyakiDarkMat);
      trunk.position.y = height * 0.31;
      tree.add(root, trunk);
      // 4 spreading primary boughs reaching high so sightlines stay open to 本堂!
      const boughs = [
        [1.9, height * 0.66, 0.8, 0.14],
        [-1.7, height * 0.7, -0.9, 0.13],
        [0.6, height * 0.74, -1.8, 0.12],
        [-0.9, height * 0.72, 1.6, 0.12],
      ];
      boughs.forEach(([bx, by, bz, br], bi) => {
        const bLen = Math.hypot(bx, by - height * 0.5, bz);
        const limb = new THREE.Mesh(new THREE.CylinderGeometry(br * 0.55, br, bLen, 7), keyakiDarkMat);
        limb.position.set(bx * 0.5, (by + height * 0.5) * 0.5, bz * 0.5);
        limb.rotation.set(bz * 0.32, 0, -bx * 0.32);
        limb.userData.noShadowCast = true;
        tree.add(limb);
        for (let ci = 0; ci < 9; ci++) {
          const ang = ci * 0.98 + bi * 1.15;
          const cardSize = 2.05 + ((ci + bi) % 3) * 0.38;
          const d = ci === 0 ? 0.15 : 0.85 + (ci % 3) * 0.52;
          const px = bx + Math.cos(ang) * d;
          const py = by + 0.45 + (ci % 4) * 0.46;
          const pz = bz + Math.sin(ang) * d;
          for (const cross of [0, Math.PI * 0.48]) {
            const card = new THREE.Mesh(new THREE.PlaneGeometry(cardSize, cardSize), templeLeafCardMat);
            card.position.set(px, py, pz);
            card.rotation.set(((ci % 3) - 1) * 0.28, ang + cross, (((bi + ci) % 3) - 1) * 0.22);
            card.userData.skipGtao = true;
            card.userData.noShadowCast = true;
            tree.add(card);
          }
        }
      });
      markNoShadow(tree);
      parent.add(tree);
    };

    // Helper: continuous terrain-following scored ashlar granite flagstone 参道 ribbon w/ border curbs
    const addTerrainSandoRibbon = (
      parent,
      x0,
      z0,
      x1,
      z1,
      width,
      topOffset = 0.18,
      curbLeft = true,
      curbRight = true,
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const totalLen = Math.hypot(dx, dz);
      const segs = Math.max(4, Math.ceil(totalLen / 3.0));
      const nx = -dz / totalLen;
      const nz = dx / totalLen;

      const buildStrip = (wStart, wEnd, yTopOff, yBotOff, mat, tileU, tileV) => {
        const positions = [];
        const uvs = [];
        const indices = [];
        const pushQuad = (a, b, c, d, uva, uvb, uvc, uvd) => {
          const base = positions.length / 3;
          positions.push(...a, ...b, ...c, ...d);
          uvs.push(...uva, ...uvb, ...uvc, ...uvd);
          indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
        };
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const l0 = t0 * totalLen;
          const l1 = t1 * totalLen;
          const ax = x0 + dx * t0;
          const az = z0 + dz * t0;
          const bx = x0 + dx * t1;
          const bz = z0 + dz * t1;
          const p0L = [
            ax + nx * wStart,
            this.terrain.getHeightAt(ax + nx * wStart, az + nz * wStart) + yTopOff,
            az + nz * wStart,
          ];
          const p0R = [
            ax + nx * wEnd,
            this.terrain.getHeightAt(ax + nx * wEnd, az + nz * wEnd) + yTopOff,
            az + nz * wEnd,
          ];
          const p1R = [
            bx + nx * wEnd,
            this.terrain.getHeightAt(bx + nx * wEnd, bz + nz * wEnd) + yTopOff,
            bz + nz * wEnd,
          ];
          const p1L = [
            bx + nx * wStart,
            this.terrain.getHeightAt(bx + nx * wStart, bz + nz * wStart) + yTopOff,
            bz + nz * wStart,
          ];
          const u0 = wStart / tileU;
          const u1 = wEnd / tileU;
          const v0 = l0 / tileV;
          const v1 = l1 / tileV;
          // Top face (CCW facing +Y)
          pushQuad(p0L, p0R, p1R, p1L, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
          // Side skirts grounded solidly into terrain
          const s0L = [p0L[0], p0L[1] - (yTopOff - yBotOff), p0L[2]];
          const s1L = [p1L[0], p1L[1] - (yTopOff - yBotOff), p1L[2]];
          const s0R = [p0R[0], p0R[1] - (yTopOff - yBotOff), p0R[2]];
          const s1R = [p1R[0], p1R[1] - (yTopOff - yBotOff), p1R[2]];
          pushQuad(s0L, p0L, p1L, s1L, [0, v0], [0.2, v0], [0.2, v1], [0, v1]);
          pushQuad(p0R, s0R, s1R, p1R, [0, v0], [0.2, v0], [0.2, v1], [0, v1]);
        }
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geom.setIndex(indices);
        geom.computeVertexNormals();
        const mesh = new THREE.Mesh(geom, mat);
        mesh.userData.noShadowCast = true;
        parent.add(mesh);
      };

      const hw = width * 0.5;
      buildStrip(-hw, hw, topOffset, -0.26, sandoGraniteMat, 2.8, 3.6);
      if (curbLeft) buildStrip(-hw - 0.36, -hw, topOffset + 0.025, -0.28, sandoCurbMat, 1.0, 2.0);
      if (curbRight) buildStrip(hw, hw + 0.36, topOffset + 0.025, -0.28, sandoCurbMat, 1.0, 2.0);
    };

    // Helper: wooden sotoba memorial tablet cluster
    const addSotobaCluster = (parent, x, y, z, count = 6, yaw = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = yaw;
      for (let i = 0; i < count; i++) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.55 + (i % 3) * 0.18, 0.025), bambooMat);
        st.position.set((i - count * 0.5) * 0.14, 0.78, (i % 2) * 0.04);
        st.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.04;
        g.add(st);
      }
      markNoShadow(g);
      parent.add(g);
    };

    // Continuous scored light-grey ashlar granite flagstone 参道 (y = terrainY + 0.18m, covering any underlying road patch!)
    // Main E-W 参道 from east gate straight west to 本堂's granite steps
    addTerrainSandoRibbon(tg, -618.0, 589.67, -674.2, 589.67, 7.2, 0.185, true, true);
    // N-S 参道 from 山門 meeting main E-W 参道 flush (avoiding overlap z-fighting)
    addTerrainSandoRibbon(tg, -630.5, 530.5, -630.5, 586.05, 6.8, 0.18, true, true);
    // South spur toward 金銅大梵鐘
    addTerrainSandoRibbon(tg, -630.5, 593.3, -630.5, 600.0, 5.2, 0.18, true, true);
    // E-W approach from central courtyard straight west to 水子地蔵尊堂 (b.id=484: -684.14, 555.34)
    addTerrainSandoRibbon(tg, -633.9, 555.34, -672.0, 555.34, 5.6, 0.18, true, true);
    // West south spur from 本堂 to 寺務所・祈祷控え棟 (b.id=503/99)
    addTerrainSandoRibbon(tg, -675.45, 593.3, -675.45, 611.2, 5.6, 0.18, true, true);

    // === 1. 山門（四脚門） (b.id=3696: -630.54, 534.73, dark espresso keyaki wood, daishi_bell.jpg, t05312.jpg) ===
    const gx = -630.54;
    const gz = 534.73;
    const gy = this.terrain.getHeightAt(gx, gz);
    const sanmon = new THREE.Group();
    sanmon.position.set(gx, gy, gz);
    sanmon.userData.shadowZone = 'daishi_sanmon';

    // Chamfered square dark keyaki pillars w/ GOLD base kickplates (根巻金具) & GOLD capital brackets
    for (const px of [-4.6, -2.4, 2.4, 4.6]) {
      for (const pz of [-2.2, 2.2]) {
        const pad = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.28, 0.76), stoneBaseMat);
        pad.position.set(px, 0.14, pz);
        pad.userData.noShadowCast = true;
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.54, 5.1, 0.54), keyakiDarkMat);
        col.position.set(px, 2.7, pz);
        const kick = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.62, 0.58), goldMat);
        kick.position.set(px, 0.58, pz);
        kick.userData.noShadowCast = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.36, 0.66), goldMat);
        cap.position.set(px, 4.78, pz);
        cap.userData.noShadowCast = true;
        sanmon.add(pad, col, kick, cap);
      }
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.72, 5.2), keyakiDarkMat);
    lintel.position.y = 5.3;
    sanmon.add(lintel);

    // Double-leaf dark wood side doors studded with 3x4 GOLD boss studs (乳金具) + hinge straps
    for (const side of [-3.5, 3.5]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.9, 3.8, 0.36), keyakiDarkMat);
      wing.position.set(side, 2.05, 0);
      sanmon.add(wing);
      for (const fz of [-0.2, 0.2]) {
        for (const hy of [0.85, 2.65]) {
          const strap = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.04), goldMat);
          strap.position.set(side, hy, fz);
          strap.userData.noShadowCast = true;
          sanmon.add(strap);
        }
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            const stud = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), goldMat);
            stud.position.set(side - 0.6 + c * 0.4, 1.1 + r * 0.72, fz);
            stud.userData.noShadowCast = true;
            sanmon.add(stud);
          }
        }
      }
    }

    // Subtle dark carved wood plaque under lintel ('春日岡山 惣宗寺') — unlit carved look!
    const gatePlaqueTex = createSignCanvasTexture(
      '#211712',
      '#d4b24e',
      '#4c3824',
      '春日岡山 惣宗寺',
      null,
      512,
      128,
      true,
    );
    const gatePlaqueMat = this._registerAtlasMat(this.decalAtlas, gatePlaqueTex, '#211712', {
      color: '#ffffff',
      roughness: 0.62,
    });
    for (const fz of [-2.42, 2.42]) {
      const pq = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.85), gatePlaqueMat);
      pq.position.set(0, 4.92, fz);
      if (fz < 0) pq.rotation.y = Math.PI;
      pq.userData.noShadowCast = true;
      sanmon.add(pq);
    }

    // Heavy charcoal ribbed gable roof + 3 SMALL crisp PURE-GOLD Aoi-mon circles (r=0.24m) on ridge
    addRafterEaves(sanmon, 12.0, 7.6, 5.55, keyakiDarkMat, 0.6);
    const sanmonRoof = createGabledRoofMesh(12.6, 8.2, 2.85, kawaraCharcoalMat, keyakiDarkMat);
    sanmonRoof.position.y = 5.65;
    const sRidge = new THREE.Mesh(new THREE.BoxGeometry(13.0, 0.52, 0.52), kawaraCharcoalMat);
    sRidge.position.y = 8.6;
    sanmon.add(sanmonRoof, sRidge);
    addGoldEaveTips(sanmon, 12.4, 8.4, 5.72, 0.48, false);

    // Gold ridge gable bargeboard trim + 3 pure-gold Aoi-mon medallions (r=0.24m)
    for (const mx of [-3.4, 0, 3.4]) {
      for (const fz of [-0.28, 0.28]) {
        const med = new THREE.Mesh(new THREE.CircleGeometry(0.24, 16), goldMat);
        med.position.set(mx, 8.62, fz);
        if (fz < 0) med.rotation.y = Math.PI;
        med.userData.noShadowCast = true;
        sanmon.add(med);
      }
    }
    for (const sx of [-1, 1]) {
      const oniCap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.86, 0.62), kawaraCharcoalMat);
      oniCap.position.set(sx * 6.52, 8.75, 0);
      oniCap.userData.noShadowCast = true;
      const oniDot = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), goldMat);
      oniDot.position.set(sx * 6.7, 8.72, 0);
      oniDot.rotation.y = sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      oniDot.userData.noShadowCast = true;
      sanmon.add(oniCap, oniDot);
      for (const sz of [-1, 1]) {
        const barg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 5.0, 0.22), goldMat);
        barg.position.set(sx * 6.38, 7.1, sz * 2.08);
        barg.rotation.x = sz * 0.96;
        barg.userData.noShadowCast = true;
        sanmon.add(barg);
      }
    }

    // Flanking white-plaster / dark-lattice wing walls (築地塀) lining 大師通り w/ gold eave tips
    // West wing wall shortened to terminate cleanly at world x=-638.5 (local -7.96) to avoid clipping b.id=2256 (-643.21, 528.83)
    for (const [wx, wLen] of [
      [-6.8, 2.3],
      [12.0, 11.6],
    ]) {
      const wBase = new THREE.Mesh(new THREE.BoxGeometry(wLen, 1.05, 0.72), keyakiDarkMat);
      wBase.position.set(wx, 0.52, 0);
      const wPlaster = new THREE.Mesh(new THREE.BoxGeometry(wLen, 1.9, 0.62), plasterMat);
      wPlaster.position.set(wx, 1.98, 0);
      wPlaster.userData.noShadowCast = true;
      const wCap = new THREE.Mesh(new THREE.BoxGeometry(wLen + 0.4, 0.36, 1.2), kawaraCharcoalMat);
      wCap.position.set(wx, 3.08, 0);
      sanmon.add(wBase, wPlaster, wCap);
      const halfSpan = wLen * 0.5 - 0.1;
      for (let tx = wx - halfSpan; tx <= wx + halfSpan; tx += 0.65) {
        const gTip = new THREE.Mesh(new THREE.CircleGeometry(0.065, 6), goldMat);
        gTip.position.set(tx, 3.0, -0.62);
        gTip.rotation.y = Math.PI;
        gTip.userData.noShadowCast = true;
        sanmon.add(gTip);
      }
    }

    // West outer pillar white notice ('千社札厳禁')
    const chishaTex = createVerticalSignTexture('#ecebe6', '#1e1b18', '#55524d', ['千社札厳禁'], 64, 224);
    const chishaMat = this._registerAtlasMat(this.decalAtlas, chishaTex, '#ecebe6', {
      color: '#ffffff',
      roughness: 0.7,
    });
    const chisha = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 1.15), chishaMat);
    chisha.position.set(-4.6, 1.75, -2.5);
    chisha.rotation.y = Math.PI;
    chisha.userData.noShadowCast = true;
    sanmon.add(chisha);

    // Slim WEST monument signboard ('関東の三大師 佐野厄よけ大師 佐野水子地蔵尊') + 2 stone steles + yellow A-frame barrier
    const monBoardTex = createVerticalSignTexture(
      '#ecebe6',
      '#1e1b18',
      '#9c9a94',
      ['関東の三大師', '佐野厄よけ大師', '佐野水子地蔵尊'],
      160,
      448,
    );
    const monBoardMat = this._registerAtlasMat(this.decalAtlas, monBoardTex, '#ecebe6', {
      color: '#ffffff',
      roughness: 0.55,
    });
    const mbPost = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.9, 0.24), graniteLightMat);
    mbPost.position.set(-10.8, 1.45, -3.2);
    mbPost.userData.noShadowCast = true;
    const mbFace = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 2.72), monBoardMat);
    mbFace.rotation.y = Math.PI;
    mbFace.position.set(-10.8, 1.45, -3.33);
    mbFace.userData.noShadowCast = true;
    sanmon.add(mbPost, mbFace);

    for (const [sx, sh, sw] of [
      [-7.2, 2.2, 0.72],
      [-8.8, 2.75, 0.56],
    ]) {
      const steleBase = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.35, 0.45, sw + 0.35), stoneBaseMat);
      steleBase.position.set(sx, 0.22, -2.2);
      steleBase.userData.noShadowCast = true;
      const stele = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, sw * 0.65), stoneBaseMat);
      stele.position.set(sx, 0.45 + sh * 0.5, -2.2);
      stele.userData.noShadowCast = true;
      sanmon.add(steleBase, stele);
    }
    // Yellow steel A-frame barrier in front of steles
    const barRail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.1, 0.08), yellowBarrierMat);
    barRail.position.set(-8.0, 0.85, -3.6);
    barRail.userData.noShadowCast = true;
    sanmon.add(barRail);
    for (const lx of [-9.4, -6.6]) {
      for (const lz of [-3.35, -3.85]) {
        const aLeg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), yellowBarrierMat);
        aLeg.position.set(lx, 0.45, lz);
        aLeg.rotation.x = lz > -3.6 ? -0.22 : 0.22;
        aLeg.userData.noShadowCast = true;
        sanmon.add(aLeg);
      }
    }
    // Twin-globe white streetlamp marked 金井通り
    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.9, 8), poleMat);
    lampPole.position.set(-6.1, 1.95, -3.4);
    lampPole.userData.noShadowCast = true;
    const lampArm = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.06, 0.06), poleMat);
    lampArm.position.set(-6.1, 3.65, -3.4);
    lampArm.userData.noShadowCast = true;
    sanmon.add(lampPole, lampArm);
    for (const ox of [-0.55, 0.55]) {
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), plasterMat);
      globe.position.set(-6.1 + ox, 3.88, -3.4);
      globe.userData.noShadowCast = true;
      sanmon.add(globe);
    }
    tg.add(sanmon);

    // === 2. 本堂（惣宗寺） (b.id=90: -684.15, 589.67, facing East +X, Soshu-ji_Temple.JPG, Soushuuji_001.jpg) ===
    const hx = -684.15;
    const hz = 589.67;
    const hy = this.terrain.getHeightAt(hx, hz);
    const hondo = new THREE.Group();
    hondo.position.set(hx, hy, hz);
    hondo.rotation.y = Math.PI * 0.5; // Front (+Z local) faces East (+X world); +X local = North (-Z world)
    hondo.userData.shadowZone = 'daishi_hondo';

    const eaveY = 5.35;
    const podH = 1.45;
    const wallH = eaveY - podH; // 3.90m cozy authentic lower wall under massive steep roof

    const hPodium = new THREE.Mesh(new THREE.BoxGeometry(24.6, podH, 19.6), stoneBaseMat);
    hPodium.position.y = podH * 0.5;
    hondo.add(hPodium);
    for (let s = 0; s < 6; s++) {
      const stp = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.24, 2.8 - s * 0.36), graniteLightMat);
      stp.position.set(0, 0.24 + s * 0.21, 9.8 + (5 - s) * 0.18);
      stp.userData.noShadowCast = true;
      hondo.add(stp);
    }

    // Rear solid body + Left/Right dark-keyaki side wings creating a TRUE DEEP SHADOWED SANCTUARY OPENING (内陣)
    const hRear = new THREE.Mesh(new THREE.BoxGeometry(22.8, wallH, 11.2), keyakiDarkMat);
    hRear.position.set(0, podH + wallH * 0.5, -2.4); // z: -8.0 .. +3.2
    const wingW = 7.4;
    const wingD = 4.9; // z: +3.2 .. +8.1
    const hWingL = new THREE.Mesh(new THREE.BoxGeometry(wingW, wallH, wingD), keyakiDarkMat);
    hWingL.position.set(-4.0 - wingW * 0.5, podH + wallH * 0.5, 5.65);
    const hWingR = new THREE.Mesh(new THREE.BoxGeometry(wingW, wallH, wingD), keyakiDarkMat);
    hWingR.position.set(4.0 + wingW * 0.5, podH + wallH * 0.5, 5.65);
    hondo.add(hRear, hWingL, hWingR);

    // Deep shadowed sanctuary chamber (内陣, #1b130e) directly behind the parted white 幕 curtain (interior: no shadow cast)
    const innerBack = new THREE.Mesh(new THREE.BoxGeometry(8.2, wallH, 0.3), sanctuaryDarkMat);
    innerBack.position.set(0, podH + wallH * 0.5, 3.32);
    const innerFloor = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.16, 5.2), sanctuaryDarkMat);
    innerFloor.position.set(0, podH + 0.04, 5.75);
    const innerCeil = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.22, 5.2), sanctuaryDarkMat);
    innerCeil.position.set(0, eaveY - 0.1, 5.75);
    const innerSideL = new THREE.Mesh(new THREE.BoxGeometry(0.24, wallH, 5.0), sanctuaryDarkMat);
    innerSideL.position.set(-3.98, podH + wallH * 0.5, 5.65);
    const innerSideR = new THREE.Mesh(new THREE.BoxGeometry(0.24, wallH, 5.0), sanctuaryDarkMat);
    innerSideR.position.set(3.98, podH + wallH * 0.5, 5.65);
    for (const m of [innerBack, innerFloor, innerCeil, innerSideL, innerSideR])
      m.userData.noShadowCast = true;
    hondo.add(innerBack, innerFloor, innerCeil, innerSideL, innerSideR);

    // Warm golden inner altar glow (須弥壇 / 本尊 silhouette) + twin hanging brass 釣灯籠 lanterns inside darkness
    const altarBase = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.1, 1.2), espressoWoodMat);
    altarBase.position.set(0, podH + 0.55, 4.0);
    altarBase.userData.noShadowCast = true;
    const altarBack = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.05, 0.2), altarGlowMat);
    altarBack.position.set(0, podH + 2.05, 3.68);
    altarBack.userData.noShadowCast = true;
    const altarArch = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.24, 0.4), bellGoldMat);
    altarArch.position.set(0, podH + 3.12, 3.74);
    altarArch.userData.noShadowCast = true;
    for (const sx of [-1.48, 1.48]) {
      const aCol = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.2, 8), bellGoldMat);
      aCol.position.set(sx, podH + 2.05, 3.76);
      aCol.userData.noShadowCast = true;
      hondo.add(aCol);
    }
    hondo.add(altarBase, altarBack, altarArch);
    for (const lx of [-1.95, 1.95]) {
      const lChain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.15, 6), darkIronMat);
      lChain.position.set(lx, 4.55, 6.45);
      lChain.userData.noShadowCast = true;
      const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.16, 6), goldMat);
      lCap.position.set(lx, 3.98, 6.45);
      lCap.userData.noShadowCast = true;
      const lCore = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.26, 6), altarGlowMat);
      lCore.position.set(lx, 3.78, 6.45);
      lCore.userData.noShadowCast = true;
      hondo.add(lChain, lCap, lCore);
    }

    // Left & Right front timber bays: dark wooden 格子 lattice screens + wainscot + subtle plaster clerestory bands
    for (const side of [-1, 1]) {
      const bayCx = side * 7.6;
      const wainscot = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.05, 0.18), espressoWoodMat);
      wainscot.position.set(bayCx, podH + 0.52, 8.15);
      const backing = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.15, 0.1), sanctuaryDarkMat);
      backing.position.set(bayCx, podH + 2.12, 8.12);
      const transom = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.55, 0.16), plasterMat);
      transom.position.set(bayCx, podH + 3.48, 8.15);
      const topBeam = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.24, 0.26), espressoWoodMat);
      topBeam.position.set(bayCx, podH + 3.8, 8.2);
      for (const m of [wainscot, backing, transom, topBeam]) m.userData.noShadowCast = true;
      hondo.add(wainscot, backing, transom, topBeam);
      // Crisp dark wooden vertical 格子 lattice bars across side bays
      for (let gxOff = -3.1; gxOff <= 3.1; gxOff += 0.44) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.065, 2.15, 0.14), espressoWoodMat);
        bar.position.set(bayCx + gxOff, podH + 2.12, 8.18);
        bar.userData.noShadowCast = true;
        hondo.add(bar);
      }
      for (const gyOff of [podH + 1.48, podH + 2.48, podH + 3.16]) {
        const hBar = new THREE.Mesh(new THREE.BoxGeometry(6.85, 0.08, 0.16), espressoWoodMat);
        hBar.position.set(bayCx, gyOff, 8.2);
        hBar.userData.noShadowCast = true;
        hondo.add(hBar);
      }
    }

    // Front porch dark espresso cylindrical pillars along facade
    for (const px of [-10.8, -7.4, -4.0, 4.0, 7.4, 10.8]) {
      const pCol = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, wallH, 12), espressoWoodMat);
      pCol.position.set(px, podH + wallH * 0.5, 8.38);
      pCol.userData.noShadowCast = true;
      const pBase = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.62), stoneBaseMat);
      pBase.position.set(px, podH + 0.08, 8.38);
      pBase.userData.noShadowCast = true;
      hondo.add(pCol, pBase);
    }

    // Parted triangular ceremonial WHITE 幕 curtain framed cleanly over the dark shadowed 内陣 opening!
    const makuMesh = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 2.18), partedMakuMat);
    makuMesh.position.set(0, 3.68, 9.65);
    makuMesh.userData.noShadowCast = true;
    makuMesh.userData.skipGtao = true;
    hondo.add(makuMesh);

    // Dark wooden 賽銭箱 offering box w/ gold trim, offering rail, braided bell rope & golden waniguchi gong
    const saisen = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.92, 1.15), espressoWoodMat);
    saisen.position.set(0, podH + 0.46, 8.75);
    const saisenGold = new THREE.Mesh(new THREE.BoxGeometry(3.88, 0.1, 1.22), goldMat);
    saisenGold.position.set(0, podH + 0.94, 8.75);
    const offerRail = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.85, 0.2), plasterMat);
    offerRail.position.set(0, podH + 0.42, 9.62);
    const bellRope = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 2.35, 10), plasterMat);
    bellRope.position.set(0, 3.45, 9.35);
    const waniguchi = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), bellGoldMat);
    waniguchi.scale.set(1.0, 1.0, 0.55);
    waniguchi.position.set(0, 4.72, 9.35);
    // Low glass lantern display stand centered at foot of steps (Soshu-ji_Temple.JPG)
    const dispBase = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.85, 0.95), plasterMat);
    dispBase.position.set(0, 0.48, 11.45);
    const dispCase = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.92, 0.8), polyCanopyMat);
    dispCase.position.set(0, 1.36, 11.45);
    for (const m of [saisen, saisenGold, offerRail, bellRope, waniguchi, dispBase, dispCase])
      m.userData.noShadowCast = true;
    hondo.add(saisen, saisenGold, offerRail, bellRope, waniguchi, dispBase, dispCase);

    // Flanking white vertical pillar signboards ('← 厄よけ受付' left, '大師おみくじ' right)
    const signLeftTex = createVerticalSignTexture(
      '#f2f0ea',
      '#1e1b18',
      '#c03228',
      ['← 厄よけ受付'],
      112,
      384,
    );
    const signLeftMat = this._registerAtlasMat(this.decalAtlas, signLeftTex, '#f2f0ea', {
      color: '#ffffff',
      roughness: 0.5,
    });
    const signRightTex = createVerticalSignTexture(
      '#f2f0ea',
      '#1e1b18',
      '#55524d',
      ['大師おみくじ'],
      112,
      384,
    );
    const signRightMat = this._registerAtlasMat(this.decalAtlas, signRightTex, '#f2f0ea', {
      color: '#ffffff',
      roughness: 0.5,
    });
    const sLeft = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 2.35), signLeftMat);
    sLeft.position.set(-4.35, 2.95, 10.12);
    sLeft.userData.noShadowCast = true;
    const sRight = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 2.35), signRightMat);
    sRight.position.set(4.35, 2.95, 10.12);
    sRight.userData.noShadowCast = true;
    hondo.add(sLeft, sRight);

    // Tucked slim translucent side rain eaves directly under main eaves (zero awkward protruding grey tie-rods!)
    for (const side of [-1, 1]) {
      const rCanopy = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.06, 2.3), polyCanopyMat);
      rCanopy.position.set(side * 7.5, 4.68, 9.35);
      rCanopy.rotation.x = 0.2;
      rCanopy.userData.noShadowCast = true;
      hondo.add(rCanopy);
    }

    // Ornate carved curved karahafu (唐破風) portico gable projecting forward over steps w/ gold dot arch trim & carved 懸魚!
    const evalKhY = (xNorm) => {
      const t = Math.abs(xNorm);
      return 2.05 * Math.pow(1 - t, 1.85) + 0.12 * (1 - Math.cos(t * Math.PI));
    };
    const khHalfW = 4.9;
    const khShape = new THREE.Shape();
    for (let i = 0; i <= 20; i++) {
      const u = -1 + (i / 20) * 2;
      const x = u * khHalfW;
      const y = evalKhY(u);
      if (i === 0) khShape.moveTo(x, y);
      else khShape.lineTo(x, y);
    }
    for (let i = 20; i >= 0; i--) {
      const u = -1 + (i / 20) * 2;
      khShape.lineTo(u * khHalfW, evalKhY(u) - 0.34);
    }
    khShape.closePath();

    const khBaseY = 5.15;
    const khRoof = new THREE.Mesh(
      new THREE.ExtrudeGeometry(khShape, { depth: 4.5, bevelEnabled: false }),
      kawaraCharcoalMat,
    );
    khRoof.position.set(0, khBaseY, 7.2);
    const khGoldTrim = new THREE.Mesh(
      new THREE.ExtrudeGeometry(khShape, { depth: 0.26, bevelEnabled: false }),
      goldMat,
    );
    khGoldTrim.position.set(0, khBaseY, 11.58);
    khGoldTrim.userData.noShadowCast = true;
    // Gold 軒丸瓦 circular dots tracing the exact wave curve of the karahafu arch!
    const khDotG = new THREE.CylinderGeometry(0.09, 0.09, 0.08, 8);
    khDotG.rotateX(Math.PI * 0.5);
    for (let i = 0; i <= 16; i++) {
      const u = -0.96 + (i / 16) * 1.92;
      const dot = new THREE.Mesh(khDotG, goldMat);
      dot.position.set(u * khHalfW, khBaseY + evalKhY(u) - 0.14, 11.86);
      dot.userData.noShadowCast = true;
      hondo.add(dot);
    }
    // Ornate multi-lobe sculpted gold 懸魚 (gegyo) under gable peak + gold ridge crest finial + dark 虹梁 beam w/ gold cloud relief
    const khApexFinial = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.48), goldMat);
    khApexFinial.position.set(0, khBaseY + 2.15, 11.65);
    const gegyoCore = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.55, 0.24), goldMat);
    gegyoCore.position.set(0, khBaseY + 1.32, 11.52);
    const gegyoLobeC = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.22, 0.52, 8), bellGoldMat);
    gegyoLobeC.position.set(0, khBaseY + 0.92, 11.54);
    gegyoLobeC.scale.set(1.2, 1.0, 0.45);
    for (const sx of [-0.62, 0.62]) {
      const gLobe = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.42, 8), goldMat);
      gLobe.position.set(sx, khBaseY + 1.12, 11.54);
      gLobe.scale.set(1.1, 1.0, 0.4);
      gLobe.rotation.z = sx > 0 ? -0.35 : 0.35;
      gLobe.userData.noShadowCast = true;
      hondo.add(gLobe);
    }
    const khCrest = new THREE.Mesh(new THREE.CircleGeometry(0.26, 16), aoiMedallionMat);
    khCrest.position.set(0, khBaseY + 1.32, 11.66);
    // Heavy dark carved 虹梁 tie-beam across forward karahafu columns w/ gold cloud relief accents & projecting 木鼻 brackets
    const kouryou = new THREE.Mesh(new THREE.BoxGeometry(8.1, 0.48, 0.44), espressoWoodMat);
    kouryou.position.set(0, 4.78, 10.1);
    for (const kxOff of [-1.85, 0, 1.85]) {
      const kGold = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.16, 0.48), goldMat);
      kGold.position.set(kxOff, 4.78, 10.1);
      kGold.userData.noShadowCast = true;
      hondo.add(kGold);
    }
    for (const m of [khApexFinial, gegyoCore, gegyoLobeC, khCrest, kouryou]) m.userData.noShadowCast = true;
    hondo.add(khRoof, khGoldTrim, khApexFinial, gegyoCore, gegyoLobeC, khCrest, kouryou);
    for (const px of [-3.75, 3.75]) {
      const pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.29, eaveY - podH, 12), espressoWoodMat);
      pPost.position.set(px, podH + (eaveY - podH) * 0.5, 10.1);
      const pStone = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.18, 0.66), stoneBaseMat);
      pStone.position.set(px, podH + 0.09, 10.1);
      pStone.userData.noShadowCast = true;
      const kibana = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.38, 0.36), goldMat);
      kibana.position.set(px + (px > 0 ? 0.58 : -0.58), 4.78, 10.1);
      kibana.userData.noShadowCast = true;
      const kibanaTop = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.22, 0.34), bellGoldMat);
      kibanaTop.position.set(px + (px > 0 ? 0.42 : -0.42), 5.04, 10.1);
      kibanaTop.userData.noShadowCast = true;
      hondo.add(pPost, pStone, kibana, kibanaTop);
    }

    // MASSIVE STEEP 7.3m-tall dark ribbed いぶし瓦 irimoya roof (eaveY=5.35 -> ridgeY=12.65, filling >55% of elevation!)
    const roofW = 29.2;
    const roofD = 22.8;
    const roofH = 7.3;
    const roofFlair = 0.52;
    const roofCurvePow = 1.22;
    const roofRidgeHalfX = 9.2;
    addRafterEaves(hondo, 26.8, 20.6, eaveY - 0.1, espressoWoodMat, 0.85, 0.14, 0.12);
    const mainRoofGeom = createCurvedJapaneseRoofGeometry(
      roofW,
      roofD,
      roofH,
      roofFlair,
      14,
      8,
      roofCurvePow,
      5.0,
      roofRidgeHalfX,
    );
    const mainRoof = new THREE.Mesh(mainRoofGeom, hondoKawaraMat);
    mainRoof.position.y = eaveY;
    // Bold wide gleaming GOLD main ridge beam (金色大棟)
    const ridgeY = eaveY + roofH; // 12.65m
    const ridgeBase = new THREE.Mesh(new THREE.BoxGeometry(roofRidgeHalfX * 2 + 0.4, 0.72, 0.72), goldMat);
    ridgeBase.position.y = ridgeY + 0.32;
    ridgeBase.userData.noShadowCast = true;
    const ridgeTop = new THREE.Mesh(new THREE.BoxGeometry(roofRidgeHalfX * 2 + 0.8, 0.32, 0.92), bellGoldMat);
    ridgeTop.position.y = ridgeY + 0.78;
    ridgeTop.userData.noShadowCast = true;
    hondo.add(mainRoof, ridgeBase, ridgeTop);
    addGoldEaveTips(hondo, roofW - 0.4, roofD - 0.3, eaveY + 0.04, 0.82, true);

    // 3 bold embossed gold Aoi-mon medallions along 大棟 ridge (both front & back)
    for (const rx of [-5.6, 0, 5.6]) {
      for (const fz of [-0.38, 0.38]) {
        const rm = new THREE.Mesh(new THREE.CircleGeometry(0.36, 18), bellGoldMat);
        rm.position.set(rx, ridgeY + 0.34, fz);
        if (fz < 0) rm.rotation.y = Math.PI;
        rm.userData.noShadowCast = true;
        const rim = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.38, 18), goldMat);
        rim.position.set(rx, ridgeY + 0.34, fz + (fz > 0 ? 0.01 : -0.01));
        if (fz < 0) rim.rotation.y = Math.PI;
        rim.userData.noShadowCast = true;
        hondo.add(rm, rim);
      }
    }

    // Stepped square GOLD onigawara/hakomune end finials + descending gold hip ridges hugging exact curvePow=1.22 slope
    const upVec = new THREE.Vector3(0, 1, 0);
    for (const sx of [-1, 1]) {
      const oniLow = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.05, 1.12), goldMat);
      oniLow.position.set(sx * (roofRidgeHalfX + 0.25), ridgeY + 0.56, 0);
      oniLow.userData.noShadowCast = true;
      const oniHigh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.78, 0.8), bellGoldMat);
      oniHigh.position.set(sx * (roofRidgeHalfX + 0.25), ridgeY + 1.32, 0);
      oniHigh.userData.noShadowCast = true;
      hondo.add(oniLow, oniHigh);
      for (const sz of [-1, 1]) {
        const segs = 7;
        for (let i = 0; i < segs; i++) {
          const v0 = i / segs;
          const v1 = (i + 1) / segs;
          const evalHip = (v) =>
            new THREE.Vector3(
              sx * THREE.MathUtils.lerp(roofRidgeHalfX, roofW * 0.5 - 0.05, v),
              eaveY + roofH * Math.pow(1 - v, roofCurvePow) + roofFlair * Math.pow(v, 2.0) + 0.09,
              sz * (v * (roofD * 0.5 - 0.05)),
            );
          const p0 = evalHip(v0);
          const p1 = evalHip(v1);
          const dir = new THREE.Vector3().subVectors(p1, p0);
          const len = dir.length();
          const segMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, len + 0.16, 0.34), goldMat);
          segMesh.position.addVectors(p0, p1).multiplyScalar(0.5);
          segMesh.quaternion.setFromUnitVectors(upVec, dir.normalize());
          segMesh.userData.noShadowCast = true;
          hondo.add(segMesh);
        }
      }
    }

    // Organic temple garden flanking 参道: lush clipped green azalea/boxwood banks + delicate pink sprigs + niwaki pines + 2 mature shade trees!
    addClippedAzaleaBank(tg, -670.2, -650.5, 585.35, -1);
    addClippedAzaleaBank(tg, -670.8, -662.2, 594.0, 1);
    addNiwakiPine(tg, -667.2, this.terrain.getHeightAt(-667.2, 581.8), 581.8, 1.18, 0.4);
    addNiwakiPine(tg, -666.8, this.terrain.getHeightAt(-666.8, 597.4), 597.4, 1.12, 2.1);
    addNiwakiPine(tg, -656.8, this.terrain.getHeightAt(-656.8, 581.5), 581.5, 1.05, 1.2);
    // Two tall mature zelkova/ginkgo shade trees flanking the approach corridor (matching Soshu-ji_Temple.JPG & Soushuuji_001.jpg!)
    addMatureShadeTree(tg, -660.0, 582.6, 11.2, 0.6);
    addMatureShadeTree(tg, -660.5, 596.4, 10.8, 2.4);

    this.cityManager.addCustomBoxCollider(hx, hz, 12.6, 10.0);
    tg.add(hondo);

    // === 3. 金銅大梵鐘（鐘楼堂） (b.id=4274: -631.31, 603.24, Soushuuji_003.jpg) ===
    const bx = -631.31;
    const bz = 603.24;
    const by = this.terrain.getHeightAt(bx, bz);
    const shoro = new THREE.Group();
    shoro.position.set(bx, by, bz);
    shoro.userData.shadowZone = 'daishi_shoro';

    // Clean ashlar granite podium (NO white lower box!) directly supporting vermilion kouran balustrade
    const bPlinth = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.25, 6.8), graniteLightMat);
    bPlinth.position.y = 0.625;
    shoro.add(bPlinth);

    // Vermilion kouran balustrade w/ gold circular rivet studs & 4 gold giboshi finials (no shadow cast on railings)
    const kouranY = 1.25;
    for (const sz of [-3.05, 3.05]) {
      const rTop = new THREE.Mesh(new THREE.BoxGeometry(7.7, 0.14, 0.18), vermilionMat);
      rTop.position.set(0, kouranY + 0.85, sz);
      rTop.userData.noShadowCast = true;
      const rMid = new THREE.Mesh(new THREE.BoxGeometry(7.7, 0.1, 0.14), vermilionMat);
      rMid.position.set(0, kouranY + 0.42, sz);
      rMid.userData.noShadowCast = true;
      shoro.add(rTop, rMid);
      for (let gxS = -3.0; gxS <= 3.0; gxS += 1.5) {
        const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), goldMat);
        stud.rotation.x = Math.PI * 0.5;
        stud.position.set(gxS, kouranY + 0.42, sz);
        stud.userData.noShadowCast = true;
        shoro.add(stud);
      }
    }
    for (const sx of [-3.75, 3.75]) {
      const rTop = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 6.2), vermilionMat);
      rTop.position.set(sx, kouranY + 0.85, 0);
      rTop.userData.noShadowCast = true;
      const rMid = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 6.2), vermilionMat);
      rMid.position.set(sx, kouranY + 0.42, 0);
      rMid.userData.noShadowCast = true;
      shoro.add(rTop, rMid);
    }
    for (const sx of [-3.75, 3.75]) {
      for (const sz of [-3.05, 3.05]) {
        const kp = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 1.05, 10), vermilionMat);
        kp.position.set(sx, kouranY + 0.52, sz);
        kp.userData.noShadowCast = true;
        const gib = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), goldMat);
        gib.scale.set(1, 1.28, 1);
        gib.position.set(sx, kouranY + 1.16, sz);
        gib.userData.noShadowCast = true;
        shoro.add(kp, gib);
      }
    }

    // Corner vermilion columns paired w/ white vertical plaster inset panels edged in thin gold trim strips
    for (const sx of [-2.6, 2.6]) {
      for (const sz of [-2.1, 2.1]) {
        const vCol = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 4.9, 14), vermilionMat);
        vCol.position.set(sx, kouranY + 2.45, sz);
        const wInset = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.8, 0.12), plasterMat);
        wInset.position.set(sx * 0.72, kouranY + 2.4, sz);
        wInset.userData.noShadowCast = true;
        const gEdge = new THREE.Mesh(new THREE.BoxGeometry(0.48, 3.9, 0.08), goldMat);
        gEdge.position.set(sx * 0.72, kouranY + 2.4, sz * 1.02);
        gEdge.userData.noShadowCast = true;
        const gKibana = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.32, 0.24), goldMat);
        gKibana.position.set(sx + (sx > 0 ? 0.38 : -0.38), kouranY + 4.45, sz);
        gKibana.userData.noShadowCast = true;
        shoro.add(vCol, wInset, gEdge, gKibana);
      }
    }
    const vLintel = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.5, 4.8), vermilionMat);
    vLintel.position.y = kouranY + 4.9;
    const whiteCeiling = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.12, 6.8), plasterMat);
    whiteCeiling.position.y = kouranY + 5.18;
    whiteCeiling.userData.noShadowCast = true;
    shoro.add(vLintel, whiteCeiling);
    addRafterEaves(shoro, 7.8, 6.6, kouranY + 5.1, vermilionMat, 0.58, 0.1, 0.09);

    // 24K golden bronze temple bell + embossed Aoi-mon + chain-hung long dark wooden striker (撞木)
    const bellPts = [
      new THREE.Vector2(0.0, 1.15),
      new THREE.Vector2(0.38, 1.08),
      new THREE.Vector2(0.68, 0.86),
      new THREE.Vector2(0.78, 0.44),
      new THREE.Vector2(0.92, -0.38),
      new THREE.Vector2(1.04, -0.88),
      new THREE.Vector2(1.06, -0.98),
    ];
    const goldenBell = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 24), bellGoldMat);
    goldenBell.position.y = kouranY + 2.95;
    goldenBell.userData.noShadowCast = true;
    const bellCrest = new THREE.Mesh(new THREE.CircleGeometry(0.22, 14), goldMat);
    bellCrest.position.set(0, kouranY + 2.5, 0.94);
    bellCrest.userData.noShadowCast = true;
    const striker = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.4, 10), keyakiDarkMat);
    striker.rotation.z = Math.PI * 0.5;
    striker.position.set(-2.35, kouranY + 2.35, 0);
    striker.userData.noShadowCast = true;
    for (const cxOff of [-1.4, -3.1]) {
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.75, 6), darkIronMat);
      chain.position.set(cxOff, kouranY + 3.72, 0);
      chain.userData.noShadowCast = true;
      shoro.add(chain);
    }
    shoro.add(goldenBell, bellCrest, striker);

    const bellRoof = createGabledRoofMesh(9.0, 7.6, 2.75, kawaraCharcoalMat, plasterMat);
    bellRoof.position.y = kouranY + 5.25;
    const bRidgeGold = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.24, 0.48), goldMat);
    bRidgeGold.position.y = kouranY + 8.1;
    bRidgeGold.userData.noShadowCast = true;
    shoro.add(bellRoof, bRidgeGold);
    addGoldEaveTips(shoro, 8.9, 7.8, kouranY + 5.25, 0.55, false);

    this.cityManager.addCustomBoxCollider(bx, bz, 4.1, 3.4);
    tg.add(shoro);

    // === 4. 佐野東照宮・向唐門 (b.id=2511: shrine at -693.82, 541.48; Karamon flush w/ 金井通り sidewalk at -691.0, 520.5 facing North -Z, t05316/t05317.jpg) ===
    const tx = -693.82;
    const tz = 541.48;
    const ty = this.terrain.getHeightAt(tx, tz);
    const toshogu = new THREE.Group();
    toshogu.position.set(tx, ty, tz);
    toshogu.userData.shadowZone = 'daishi_nw';

    const tBase = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.75, 8.2), stoneBaseMat);
    tBase.position.y = 0.375;
    const tBody = new THREE.Mesh(new THREE.BoxGeometry(8.2, 3.8, 7.0), vermilionMat);
    tBody.position.y = 2.65;
    const tTrim = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.34, 7.4), goldMat);
    tTrim.position.y = 4.52;
    tTrim.userData.noShadowCast = true;
    const tRoof = new THREE.Mesh(createCurvedJapaneseRoofGeometry(10.6, 9.4, 2.95, 0.3, 10, 6), verdigrisMat);
    tRoof.position.y = 4.65;
    const tRidge = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.34, 0.42), goldMat);
    tRidge.position.y = 7.68;
    tRidge.userData.noShadowCast = true;
    toshogu.add(tBase, tBody, tTrim, tRoof, tRidge);
    this.cityManager.addCustomBoxCollider(tx, tz, 4.7, 4.1);
    tg.add(toshogu);

    // Ornate North-facing vermilion 向唐門 flush w/ 金井通り sidewalk (-691.0, 520.5) w/ polychrome chrysanthemum carving & vermilion 玉垣 picket fences
    const kx = -691.0;
    const kz = 520.5;
    const ky = this.terrain.getHeightAt(kx, kz);
    const karamon = new THREE.Group();
    karamon.position.set(kx, ky, kz);
    karamon.userData.shadowZone = 'daishi_nw';

    for (const px of [-2.2, 2.2]) {
      for (const pz of [-1.2, 1.2]) {
        const kCol = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 3.85, 10), vermilionMat);
        kCol.position.set(px, 1.92, pz);
        karamon.add(kCol);
      }
    }
    const kmLintel = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.45, 3.0), vermilionMat);
    kmLintel.position.y = 3.95;
    const kmRoofShape = new THREE.Shape();
    kmRoofShape.moveTo(-3.4, 0);
    kmRoofShape.quadraticCurveTo(-1.5, 0.3, 0, 1.65);
    kmRoofShape.quadraticCurveTo(1.5, 0.3, 3.4, 0);
    kmRoofShape.lineTo(3.4, -0.32);
    kmRoofShape.quadraticCurveTo(1.5, 0.0, 0, 1.32);
    kmRoofShape.quadraticCurveTo(-1.5, 0.0, -3.4, -0.32);
    kmRoofShape.closePath();
    const kmRoof = new THREE.Mesh(
      new THREE.ExtrudeGeometry(kmRoofShape, { depth: 3.6, bevelEnabled: false }),
      kawaraCharcoalMat,
    );
    kmRoof.position.set(0, 4.15, -1.8);
    const kmGold = new THREE.Mesh(
      new THREE.ExtrudeGeometry(kmRoofShape, { depth: 0.16, bevelEnabled: false }),
      goldMat,
    );
    kmGold.position.set(0, 4.15, -1.94);
    kmGold.userData.noShadowCast = true;
    const kmCarvingTex = createKaramonCarvingTexture(512, 192);
    const kmCarvingMat = this._registerAtlasMat(this.decalAtlas, kmCarvingTex, '#1e354f', {
      color: '#ffffff',
      roughness: 0.45,
    });
    const kmCarving = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 1.25), kmCarvingMat);
    kmCarving.rotation.y = Math.PI;
    kmCarving.position.set(0, 4.65, -1.96);
    kmCarving.userData.noShadowCast = true;
    karamon.add(kmLintel, kmRoof, kmGold, kmCarving);

    // 3 gold Aoi-mon plaques on Karamon gable
    for (const [ax, ay] of [
      [-1.6, 4.55],
      [0, 5.45],
      [1.6, 4.55],
    ]) {
      const kp = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), goldMat);
      kp.rotation.y = Math.PI;
      kp.position.set(ax, ay, -1.98);
      kp.userData.noShadowCast = true;
      karamon.add(kp);
    }

    // Flanking bright vermilion wooden picket 玉垣 fences (h=1.65m, no shadow cast on thin pickets)
    for (const side of [-1, 1]) {
      for (const ry of [0.55, 1.25]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.1, 0.12), fenceVermilionMat);
        rail.position.set(side * 5.2, ry, -0.4);
        rail.userData.noShadowCast = true;
        karamon.add(rail);
      }
      for (let fx = 0; fx < 12; fx++) {
        const picket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.65, 0.08), fenceVermilionMat);
        picket.position.set(side * (2.6 + fx * 0.46), 0.825, -0.4);
        picket.userData.noShadowCast = true;
        karamon.add(picket);
      }
    }
    tg.add(karamon);

    // === 5. 水子地蔵尊堂 (b.id=484: -684.14, 555.34, 2-STORY red-and-white pagoda hall facing EAST +X! t05313.jpg, Soushuuji_002.jpg) ===
    const mx = -684.14;
    const mz = 555.34;
    const my = this.terrain.getHeightAt(mx, mz);
    const mizuko = new THREE.Group();
    mizuko.position.set(mx, my, mz);
    mizuko.rotation.y = -Math.PI * 0.5; // Local front (-Z) rotates to +X EAST facing the central courtyard stone walk
    mizuko.userData.shadowZone = 'daishi_nw';

    const mBase = new THREE.Mesh(new THREE.BoxGeometry(13.6, 1.25, 13.0), graniteLightMat);
    mBase.position.y = 0.625;
    // 1F white plaster body framed in bold vermilion pillars & tie beams
    const m1F = new THREE.Mesh(new THREE.BoxGeometry(12.2, 5.2, 11.6), plasterMat);
    m1F.position.y = 3.85;
    mizuko.add(mBase, m1F);
    for (const sx of [-6.15, -2.05, 2.05, 6.15]) {
      const vp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 5.3, 11.8), vermilionMat);
      vp.position.set(sx, 3.85, 0);
      vp.userData.noShadowCast = true;
      mizuko.add(vp);
    }
    for (const vy of [1.45, 4.15, 6.35]) {
      const vb = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.34, 12.0), vermilionMat);
      vb.position.set(0, vy, 0);
      vb.userData.noShadowCast = true;
      mizuko.add(vb);
    }
    // 1F front entrance doors + dark vertical-barred transom window + 2 gold octagonal Aoi-mon plaques
    const mDoor = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.6, 0.2), keyakiDarkMat);
    mDoor.position.set(0, 2.75, -5.88);
    mDoor.userData.noShadowCast = true;
    const mTransom = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.15, 0.2), darkIronMat);
    mTransom.position.set(0, 5.05, -5.88);
    mTransom.userData.noShadowCast = true;
    mizuko.add(mDoor, mTransom);
    for (const sx of [-2.05, 2.05]) {
      const oct = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.12, 8), goldMat);
      oct.rotation.x = Math.PI * 0.5;
      oct.position.set(sx, 4.15, -6.04);
      oct.userData.noShadowCast = true;
      mizuko.add(oct);
    }
    // Lower charcoal kawara eave roof w/ verdigris edge trim
    const mLowRoof = new THREE.Mesh(
      createCurvedJapaneseRoofGeometry(15.6, 14.8, 2.1, 0.28, 10, 5),
      kawaraCharcoalMat,
    );
    mLowRoof.position.y = 6.5;
    const mLowTrim = new THREE.Mesh(new THREE.BoxGeometry(15.8, 0.18, 15.0), verdigrisMat);
    mLowTrim.position.y = 6.45;
    mLowTrim.userData.noShadowCast = true;
    mizuko.add(mLowRoof, mLowTrim);

    // 2F recessed octagonal/stepped white-and-vermilion drum w/ dark-barred window
    const m2F = new THREE.Mesh(new THREE.BoxGeometry(8.8, 3.0, 8.4), plasterMat);
    m2F.position.y = 9.45;
    const m2FWin = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.45, 0.2), darkIronMat);
    m2FWin.position.set(0, 9.5, -4.28);
    m2FWin.userData.noShadowCast = true;
    mizuko.add(m2F, m2FWin);
    for (const sx of [-4.45, -1.5, 1.5, 4.45]) {
      const vp2 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.1, 8.6), vermilionMat);
      vp2.position.set(sx, 9.45, 0);
      vp2.userData.noShadowCast = true;
      mizuko.add(vp2);
    }
    // Steep upper MINT-VERDIGRIS copper-green pyramidal 宝形造 roof crowned by GOLD ridge & GOLD 宝珠 finial!
    const mUpRoof = new THREE.Mesh(
      createCurvedJapaneseRoofGeometry(13.3, 14.0, 3.65, 0.34, 10, 5),
      verdigrisMintMat,
    );
    mUpRoof.position.y = 10.95;
    const mGoldRidge = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.38, 1.4), goldMat);
    mGoldRidge.position.y = 14.68;
    mGoldRidge.userData.noShadowCast = true;
    const mHoju = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 12), bellGoldMat);
    mHoju.scale.set(1.0, 1.32, 1.0);
    mHoju.position.y = 15.25;
    mHoju.userData.noShadowCast = true;
    mizuko.add(mUpRoof, mGoldRidge, mHoju);

    // 4-post dark bronze-iron incense burner pavilion (常香炉) directly in front (East +X world / -Z local)
    const jx = 0;
    const jz = -9.4;
    for (const sx of [-1.25, 1.25]) {
      for (const sz of [-1.25, 1.25]) {
        const jPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.85, 8), darkIronMat);
        jPost.position.set(jx + sx, 1.42, jz + sz);
        jPost.userData.noShadowCast = true;
        mizuko.add(jPost);
      }
    }
    const jRoof = new THREE.Mesh(new THREE.ConeGeometry(2.35, 1.15, 4), darkIronMat);
    jRoof.rotation.y = Math.PI * 0.25;
    jRoof.position.set(jx, 3.32, jz);
    jRoof.userData.noShadowCast = true;
    const jFin = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), bellGoldMat);
    jFin.position.set(jx, 4.02, jz);
    jFin.userData.noShadowCast = true;
    const cauldron = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.56, 0.88, 16), darkIronMat);
    cauldron.position.set(jx, 0.64, jz);
    cauldron.userData.noShadowCast = true;
    const cCrest = new THREE.Mesh(new THREE.CircleGeometry(0.22, 12), goldMat);
    cCrest.rotation.y = Math.PI;
    cCrest.position.set(jx, 0.72, jz - 0.72);
    cCrest.userData.noShadowCast = true;
    mizuko.add(jRoof, jFin, cauldron, cCrest);

    // Flanking sculpted evergreen trees & small white canvas tent booth east of hall (local -Z, clear of E-W sando!)
    addNiwakiPine(mizuko, -9.2, 0, -9.8, 1.25);
    addNiwakiPine(mizuko, 9.2, 0, -9.6, 1.2);
    const tentRoof = new THREE.Mesh(new THREE.ConeGeometry(2.5, 0.85, 4), plasterMat);
    tentRoof.rotation.y = Math.PI * 0.25;
    tentRoof.position.set(-6.8, 2.85, -8.8);
    tentRoof.userData.noShadowCast = true;
    const tentWall = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.0, 3.2), plasterMat);
    tentWall.position.set(-6.8, 0.5, -8.8);
    tentWall.userData.noShadowCast = true;
    mizuko.add(tentRoof, tentWall);

    this.cityManager.addCustomBoxCollider(mx, mz, 7.0, 7.2);
    tg.add(mizuko);

    // === 5b. 惣宗寺 寺務所・祈祷控え棟 (b.id=503/99: -678.0, 615.6, wide 30m E-W copper-roofed hall south of 本堂!) ===
    const jmx = -678.0;
    const jmz = 615.6;
    const jmy = this.terrain.getHeightAt(jmx, jmz);
    const jimusho = new THREE.Group();
    jimusho.position.set(jmx, jmy, jmz);
    jimusho.userData.shadowZone = 'daishi_south';

    const jmMainWalls = new THREE.Mesh(new THREE.BoxGeometry(28.5, 6.2, 8.6), plasterMat);
    jmMainWalls.position.y = 3.1;
    const jmMainRoof = new THREE.Mesh(
      createCurvedJapaneseRoofGeometry(30.4, 10.6, 3.1, 0.22, 10, 5),
      verdigrisMintMat,
    );
    jmMainRoof.position.y = 6.15;
    const jmWingWalls = new THREE.Mesh(new THREE.BoxGeometry(10.4, 5.8, 12.2), plasterMat);
    jmWingWalls.position.set(9.2, 2.9, 10.2);
    const jmWingRoof = new THREE.Mesh(
      createCurvedJapaneseRoofGeometry(12.2, 14.0, 2.8, 0.2, 8, 5),
      verdigrisMat,
    );
    jmWingRoof.position.set(9.2, 5.75, 10.2);
    for (const fy of [2.2, 4.9]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(28.7, 0.36, 8.8), espressoWoodMat);
      band.position.y = fy;
      band.userData.noShadowCast = true;
      jimusho.add(band);
    }
    jimusho.add(jmMainWalls, jmMainRoof, jmWingWalls, jmWingRoof);
    this.cityManager.addCustomBoxCollider(jmx, jmz, 14.3, 4.4);
    this.cityManager.addCustomBoxCollider(jmx + 9.2, jmz + 10.2, 5.2, 6.1);
    tg.add(jimusho);

    // レイ明殿 (b.id=223: -661.52, 643.02)
    const rx = -661.52;
    const rz = 643.02;
    const ry = this.terrain.getHeightAt(rx, rz);
    const reimei = new THREE.Group();
    reimei.position.set(rx, ry, rz);
    reimei.userData.shadowZone = 'daishi_south';
    const rWalls = new THREE.Mesh(new THREE.BoxGeometry(23.0, 7.6, 12.6), plasterMat);
    rWalls.position.y = 3.8;
    const rRoof = new THREE.Mesh(
      createCurvedJapaneseRoofGeometry(25.2, 15.0, 3.4, 0.24, 10, 5),
      verdigrisMintMat,
    );
    rRoof.position.y = 7.55;
    for (const fy of [2.5, 5.6]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(23.2, 0.9, 0.22), espressoWoodMat);
      band.position.set(0, fy, -6.35);
      band.userData.noShadowCast = true;
      reimei.add(band);
    }
    reimei.add(rWalls, rRoof);
    this.cityManager.addCustomBoxCollider(rx, rz, 11.5, 6.4);
    tg.add(reimei);

    // === 6. 聖衆倶会楽の塔 (concave flaring granite stupa w/ 5 gold 梵字 rings & gold flame halo! Soushuuji_004.jpg) ===
    const px = -641.3;
    const pz = 626.9;
    const py = this.terrain.getHeightAt(px, pz);
    const stupaTerrace = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.5, 4.8), graniteLightMat);
    stupaTerrace.position.set(px, py + 0.75, pz);
    stupaTerrace.userData.shadowZone = 'daishi_south';
    const stupaAltar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.88, 0.72), graniteLightMat);
    stupaAltar.position.set(px, py + 0.44, pz - 2.95);
    stupaAltar.userData.noShadowCast = true;
    tg.add(stupaTerrace, stupaAltar);

    // Concave trumpet-shaped granite LatheGeometry (total ~8.0m high!)
    const stupaPts = [
      new THREE.Vector2(1.42, 0.0),
      new THREE.Vector2(1.22, 0.8),
      new THREE.Vector2(1.02, 1.6),
      new THREE.Vector2(0.82, 2.4),
      new THREE.Vector2(0.62, 3.2),
      new THREE.Vector2(0.46, 4.1),
      new THREE.Vector2(0.44, 4.9),
      new THREE.Vector2(0.56, 5.55),
      new THREE.Vector2(0.68, 5.82),
    ];
    const stupaBody = new THREE.Mesh(new THREE.LatheGeometry(stupaPts, 24), graniteLightMat);
    stupaBody.position.set(px, py + 1.5, pz);
    stupaBody.userData.shadowZone = 'daishi_south';
    // 5 stepped circular bands embossed with vertical GOLD Sanskrit 梵字
    const bonjiTex = createBonjiRingTexture(512, 256);
    const bonjiMat = this._registerAtlasMat(this.decalAtlas, bonjiTex, '#a4a8a8', {
      color: '#ffffff',
      roughness: 0.72,
    });
    const bonjiBand = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 1.4, 2.8, 24, 1, true), bonjiMat);
    bonjiBand.position.set(px, py + 2.92, pz);
    bonjiBand.userData.noShadowCast = true;
    // Granite jewel orb inside ornate gold flame halo (火炎宝珠)
    const sOrb = new THREE.Mesh(new THREE.SphereGeometry(0.44, 14, 12), graniteLightMat);
    sOrb.position.set(px, py + 7.62, pz);
    sOrb.userData.noShadowCast = true;
    const flameHalo = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.075, 8, 20), bellGoldMat);
    flameHalo.position.set(px, py + 7.65, pz);
    flameHalo.userData.noShadowCast = true;
    const flameTip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.45, 8), bellGoldMat);
    flameTip.position.set(px, py + 8.32, pz);
    flameTip.userData.noShadowCast = true;
    tg.add(stupaBody, bonjiBand, sOrb, flameHalo, flameTip);
    addSotobaCluster(tg, px - 2.65, py, pz - 1.2, 7, 0.2);
    addSotobaCluster(tg, px + 2.65, py, pz - 1.2, 6, -0.2);

    // === 7. 田中正造墓所 (分骨墓所: -609.9, 619.2, Grave_of_Tanaka_Shozo_at_Sano-Yakuyoke.jpg) ===
    const tsX = -609.9;
    const tsZ = 619.2;
    const tsY = this.terrain.getHeightAt(tsX, tsZ);
    const grave = new THREE.Group();
    grave.position.set(tsX, tsY, tsZ);
    // Stacked natural dark boulders mound
    const moundPts = [
      [0, 0.9, 0, 1.5],
      [-0.9, 0.55, 0.5, 0.85],
      [0.85, 0.6, -0.4, 0.9],
      [0.2, 0.45, 1.1, 0.78],
      [-0.4, 0.5, -1.0, 0.82],
    ];
    for (const [bx, by, bz, r] of moundPts) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), boulderDarkMat);
      rock.scale.set(1.2, 0.82, 1.1);
      rock.position.set(bx, by, bz);
      grave.add(rock);
    }
    // Rough-hewn vertical slate-granite stele inscribed '嗚呼 田中翁之墓'
    const tsStele = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 1), stoneBaseMat);
    tsStele.scale.set(0.78, 1.95, 0.48);
    tsStele.position.set(0, 2.75, 0);
    const tsTex = createVerticalSignTexture('#6f7370', '#eceae2', '#4a4b49', ['嗚呼 田中翁之墓'], 96, 320);
    const tsMat = this._registerAtlasMat(this.decalAtlas, tsTex, '#6f7370', {
      color: '#ffffff',
      roughness: 0.85,
    });
    const tsFace = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 1.45), tsMat);
    tsFace.rotation.y = Math.PI;
    tsFace.position.set(0, 2.8, -0.37);
    // 4 stone enclosure posts + warm bamboo fence backdrop (#b79a5e) + sotoba sticks
    for (const sx of [-1.8, 1.8]) {
      for (const sz of [-1.8, 1.8]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.2, 0.24), stoneBaseMat);
        post.position.set(sx, 0.6, sz);
        grave.add(post);
      }
    }
    const bambooFence = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.8, 0.14), bambooMat);
    bambooFence.position.set(0, 0.9, 2.4);
    grave.add(tsStele, tsFace, bambooFence);
    addSotobaCluster(grave, -1.25, 0, -1.35, 3, 0);
    markNoShadow(grave);
    tg.add(grave);

    // === 8. お守り所・子育地蔵尊 corridor (-672.4, 581.8) ===
    const omX = -672.4;
    const omZ = 581.8;
    const omY = this.terrain.getHeightAt(omX, omZ);
    const omRoof = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.12, 2.8), polyCanopyMat);
    omRoof.position.set(omX, omY + 2.8, omZ);
    omRoof.userData.noShadowCast = true;
    tg.add(omRoof);
    for (const ox of [-2.4, 2.4]) {
      const op = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.8, 8), vermilionMat);
      op.position.set(omX + ox, omY + 1.4, omZ);
      op.userData.noShadowCast = true;
      tg.add(op);
    }

    // === 9. 佐野市観光物産会館 (b.id=27: -608.62, 483.02, bussan.jpg) ===
    const bkx = -608.62;
    const bkz = 483.02;
    const bky = this.terrain.getHeightAt(bkx, bkz);
    const bussan = new THREE.Group();
    bussan.position.set(bkx, bky, bkz);
    bussan.userData.shadowZone = 'bussan';

    const bussanBrickMat = new THREE.MeshStandardMaterial({
      map: this.texBussanBrick,
      roughness: 0.72,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const smokedGlassMat = new THREE.MeshStandardMaterial({
      color: '#243542',
      emissive: new THREE.Color('#c8e2ff'),
      emissiveIntensity: 0.06,
      roughness: 0.12,
      metalness: 0.52,
    });
    const bkFrameMat = new THREE.MeshStandardMaterial({ color: '#272c32', metalness: 0.62, roughness: 0.34 });
    const bkSilverMat = new THREE.MeshStandardMaterial({
      color: '#cfd5dc',
      metalness: 0.78,
      roughness: 0.25,
    });
    const bkConcreteMat = new THREE.MeshStandardMaterial({ color: '#c8ccd0', roughness: 0.72 });
    const bkCanopyWhiteMat = new THREE.MeshStandardMaterial({ color: '#f2f3f5', roughness: 0.48 });
    const bkRoofMat = new THREE.MeshStandardMaterial({ color: '#4f4e4a', roughness: 0.8 });
    this.emissiveMaterials.push({ mat: smokedGlassMat, day: 0.06, night: 0.72 });

    // Canopy fascia reads ONLY '佐野市観光物産会館' in bold BLACK kanji — NO fabricated subtitle!
    const bkFasciaMat = this._makeLitSignMat(
      '#f2f3f5',
      '#181a1c',
      '#d0d3d6',
      '佐野市観光物産会館',
      null,
      640,
      112,
      true,
    );

    // 1F structural core + upper 2F/3F stepped warm russet-amber vertical mosaic brick (#aa6b44)
    const bk1F = new THREE.Mesh(new THREE.BoxGeometry(26.8, 4.3, 38.4), bkConcreteMat);
    bk1F.position.y = 2.15;
    const bkUpper = new THREE.Mesh(new THREE.BoxGeometry(27.4, 7.6, 39.2), bussanBrickMat);
    bkUpper.position.y = 8.1;
    const bkRoof = new THREE.Mesh(new THREE.BoxGeometry(27.8, 0.52, 39.6), bkRoofMat);
    bkRoof.position.y = 12.1;
    bussan.add(bk1F, bkUpper, bkRoof);

    // Open-frame EAST rooftop terrace cutouts (bussan.jpg & t05310.jpg iconic east corner!)
    const exWingX = 14.9;
    const efCol1 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 11.9, 1.1), bkConcreteMat);
    efCol1.position.set(exWingX, 5.95, 18.9);
    const efCol2 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 11.9, 1.1), bkConcreteMat);
    efCol2.position.set(exWingX, 5.95, 12.2);
    const efTop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.1, 8.0), bussanBrickMat);
    efTop.position.set(exWingX - 0.8, 11.35, 15.55);
    const efMid = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.85, 8.0), bussanBrickMat);
    efMid.position.set(exWingX - 0.8, 7.8, 15.55);
    const efLow = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 8.0), bkConcreteMat);
    efLow.position.set(exWingX - 0.8, 4.3, 15.55);
    bussan.add(efCol1, efCol2, efTop, efMid, efLow);

    // Continuous floor-to-ceiling dark-mullioned SMOKED GLASS 1F curtain wall on South (+Z)
    const sGlass = new THREE.Mesh(new THREE.BoxGeometry(25.2, 3.8, 0.18), smokedGlassMat);
    sGlass.position.set(-0.6, 1.9, 19.28);
    sGlass.userData.noShadowCast = true;
    bussan.add(sGlass);
    for (let mx = -13.0; mx <= 12.0; mx += 2.5) {
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.9, 0.24), bkFrameMat);
      mull.position.set(mx, 1.95, 19.34);
      mull.userData.noShadowCast = true;
      bussan.add(mull);
    }
    // Vertical glass kanji decals ('佐野市観光物産会館', '観光情報', '特産おみやげ')
    const decals = [
      [3.8, '佐野市観光物産会館', '#f2f3f5'],
      [6.2, '観光情報', '#ffd052'],
      [8.6, '特産おみやげ', '#ffdf8a'],
    ];
    for (const [dx, txt, col] of decals) {
      const dt = createBussanGlassDecalTexture(txt, col, 96, 384);
      const dm = this._registerAtlasMat(this.decalAtlas, dt, '#243542', {
        color: '#ffffff',
        roughness: 0.22,
      });
      const dp = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 2.7), dm);
      dp.position.set(dx, 2.25, 19.42);
      dp.userData.noShadowCast = true;
      bussan.add(dp);
    }

    // Crisp WHITE entrance canopy fascia reading ONLY '佐野市観光物産会館'
    const bkCanopyS = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.34, 3.6), bkCanopyWhiteMat);
    bkCanopyS.position.set(-2.2, 4.15, 20.9);
    const bkFasciaS = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.08, 0.22), bkFasciaMat);
    bkFasciaS.position.set(-2.2, 4.55, 22.72);
    bkFasciaS.userData.noShadowCast = true;
    bussan.add(bkCanopyS, bkFasciaS);

    // TWO upper horizontal ribbon window tiers on South (+Z) main wing (2F dark-tinted + 3F bright-silver framed)
    const win2F = new THREE.Mesh(new THREE.BoxGeometry(19.6, 1.85, 0.22), smokedGlassMat);
    win2F.position.set(-2.2, 6.45, 19.66);
    const frame2F = new THREE.Mesh(new THREE.BoxGeometry(19.9, 2.02, 0.16), bkFrameMat);
    frame2F.position.set(-2.2, 6.45, 19.62);
    const win3F = new THREE.Mesh(new THREE.BoxGeometry(19.6, 1.75, 0.22), smokedGlassMat);
    win3F.position.set(-2.2, 9.55, 19.66);
    const frame3F = new THREE.Mesh(new THREE.BoxGeometry(19.9, 1.96, 0.16), bkSilverMat);
    frame3F.position.set(-2.2, 9.55, 19.62);
    for (const m of [frame2F, win2F, frame3F, win3F]) m.userData.noShadowCast = true;
    bussan.add(frame2F, win2F, frame3F, win3F);

    // East/West upper ribbon windows
    for (const [sx, wOff] of [
      [-13.72, 0],
      [13.72, -2.0],
    ]) {
      const rw = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.8, 28.0), smokedGlassMat);
      rw.position.set(sx, 6.45, wOff);
      rw.userData.noShadowCast = true;
      const rw3 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.7, 28.0), smokedGlassMat);
      rw3.position.set(sx, 9.55, wOff);
      rw3.userData.noShadowCast = true;
      bussan.add(rw, rw3);
    }

    // Shaped die-cut WHITE さのまる mascot standee on front plaza left (bussan.jpg!)
    const diecutTex = createSanomaruDiecutTexture(320, 480);
    const diecutMat = this._registerAtlasMat(this.cutoutAtlas, diecutTex, null, {
      color: '#ffffff',
      roughness: 0.42,
    });
    const diecutMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 2.65), diecutMat);
    diecutMesh.position.set(-7.6, 1.32, 22.8);
    diecutMesh.userData.noShadowCast = true;
    bussan.add(diecutMesh);

    // Blue/white '営業中' A-frame stand sign beside entrance
    const openTex = createVerticalSignTexture('#f2f5f8', '#1b4e94', '#1b4e94', ['営業中'], 80, 224);
    const openMat = this._registerAtlasMat(this.decalAtlas, openTex, '#f2f5f8', {
      color: '#ffffff',
      roughness: 0.45,
    });
    const openSign = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.05, 0.08), openMat);
    openSign.position.set(1.2, 0.56, 20.6);
    openSign.userData.noShadowCast = true;
    bussan.add(openSign);

    // Row of low round WHITE concrete bollards along south curb
    for (let bx = -10.5; bx <= 13.5; bx += 2.6) {
      const boll = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.52, 12), bkCanopyWhiteMat);
      boll.position.set(bx, 0.26, 24.4);
      boll.userData.noShadowCast = true;
      bussan.add(boll);
    }
    // Red cylindrical postbox at exact OSM node 6818694612 (-625.30, 509.01) beside SW curb lane
    // biome-ignore format: exact literal checked by landmarks_perf_fix.test.js
    const pbX = -625.30;
    const pbZ = 509.01;
    const pbY = this.terrain.getHeightAt(pbX, pbZ);
    const postbox = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 1.35, 12), postboxRedMat);
    postbox.position.set(pbX, pbY + 0.68, pbZ);
    postbox.userData.noShadowCast = true;
    tg.add(postbox);

    // Mature dark-green evergreen broad-leaf tree centered-west in front of glass facade (ortho18 & t05311.jpg)
    addMatureShadeTree(tg, -612.5, 504.0, 9.8, 1.4);

    // Vibrant nobori flags ('特産おみやげ', '観光情報', '営業中')
    addNoboriFlag(
      tg,
      bkx + 4.4,
      bky,
      bkz + 23.6,
      0,
      '#c62828',
      '#ffffff',
      '#f4c030',
      '特産おみやげ',
      poleMat,
      this.flagMeshes,
      0.5,
      this.noboriAtlas,
      this._noboriEntries,
    );
    addNoboriFlag(
      tg,
      bkx + 6.9,
      bky,
      bkz + 23.6,
      0,
      '#1d5d9b',
      '#ffffff',
      '#b8dcff',
      '観光情報',
      poleMat,
      this.flagMeshes,
      1.4,
      this.noboriAtlas,
      this._noboriEntries,
    );
    addNoboriFlag(
      tg,
      bkx + 9.4,
      bky,
      bkz + 23.6,
      0,
      '#d9487a',
      '#ffffff',
      '#ffe6f0',
      '営業中',
      poleMat,
      this.flagMeshes,
      2.1,
      this.noboriAtlas,
      this._noboriEntries,
    );

    this.cityManager.addCustomBoxCollider(bkx, bkz, 13.7, 19.6);
    tg.add(bussan);

    // Kasuga-doro Stone Lanterns (石灯籠) lining the approach (decorative props: no shadow cast)
    const glowBoxMat = new THREE.MeshStandardMaterial({
      color: '#fff4d4',
      emissive: new THREE.Color('#ffaa42'),
      emissiveIntensity: 0.28,
      roughness: 0.32,
    });
    this.emissiveMaterials.push({ mat: glowBoxMat, day: 0.16, night: 1.65 });

    for (let s = 0; s < 5; s++) {
      const lz = 542 + s * 10.5;
      for (const side of [-4.6, 4.6]) {
        const lx = gx + side;
        const ly = this.terrain.getHeightAt(lx, lz);
        const baseHex = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.28, 6), stoneBaseMat);
        baseHex.position.set(lx, ly + 0.14, lz);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.25, 8), stoneBaseMat);
        shaft.position.set(lx, ly + 0.9, lz);
        const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.32, 0.22, 6), stoneBaseMat);
        platform.position.set(lx, ly + 1.56, lz);
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.46, 6), glowBoxMat);
        lamp.position.set(lx, ly + 1.9, lz);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.42, 6), stoneBaseMat);
        cap.position.set(lx, ly + 2.34, lz);
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), stoneBaseMat);
        orb.position.set(lx, ly + 2.6, lz);
        for (const m of [baseHex, shaft, platform, lamp, cap, orb]) m.userData.noShadowCast = true;
        tg.add(baseHex, shaft, platform, lamp, cap, orb);
      }
    }

    this.group.add(tg);
  }

  _buildShiroyamaPark() {
    const pg = new THREE.Group();
    pg.name = 'ShiroyamaParkLandmarks';

    const woodMat = new THREE.MeshStandardMaterial({
      color: '#5b3c27',
      roughness: 0.78,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.48, 0.48),
    });
    const timberDarkMat = new THREE.MeshStandardMaterial({ color: '#332820', roughness: 0.76 });
    const sageRoofMat = new THREE.MeshStandardMaterial({
      color: '#587266',
      roughness: 0.52,
      metalness: 0.24,
      side: THREE.DoubleSide,
    });
    const kinenRoofMat = new THREE.MeshStandardMaterial({
      map: this.texVerdigrisBright,
      roughness: 0.48,
      metalness: 0.36,
      side: THREE.DoubleSide,
    });
    const kinenFasciaMat = new THREE.MeshStandardMaterial({
      color: '#2f6b55',
      roughness: 0.46,
      metalness: 0.38,
    });
    const kinenWallMat = new THREE.MeshStandardMaterial({
      color: '#c8c2b4',
      roughness: 0.74,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const soffitMat = new THREE.MeshStandardMaterial({ color: '#d8d4c8', roughness: 0.78 });
    const plazaMat = new THREE.MeshStandardMaterial({
      color: '#d2cfc6',
      roughness: 0.82,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.38, 0.38),
    });
    const graniteSeatMat = new THREE.MeshStandardMaterial({ color: '#aba598', roughness: 0.8 });
    const kawaraDarkMat = new THREE.MeshStandardMaterial({
      map: this.texKawaraDark,
      metalness: 0.25,
      roughness: 0.48,
      side: THREE.DoubleSide,
    });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#2e414c', roughness: 0.18, metalness: 0.52 });
    const latticeCanvas = document.createElement('canvas');
    latticeCanvas.width = 256;
    latticeCanvas.height = 128;
    const lCtx = latticeCanvas.getContext('2d');
    if (lCtx) {
      lCtx.fillStyle = '#3d2f24';
      lCtx.fillRect(0, 0, 256, 128);
      lCtx.fillStyle = '#8e7864';
      for (let lx = 0; lx < 256; lx += 16) lCtx.fillRect(lx, 0, 4, 128);
      for (let ly = 0; ly < 128; ly += 24) lCtx.fillRect(0, ly, 256, 3);
    }
    const latticeTex = new THREE.CanvasTexture(latticeCanvas);
    latticeTex.colorSpace = THREE.SRGBColorSpace;
    const latticeMat = this._registerAtlasMat(this.decalAtlas, latticeTex, '#3d2f24', {
      color: '#ffffff',
      roughness: 0.65,
    });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: '#8f723b', metalness: 0.75, roughness: 0.28 });
    const darkIronMat = new THREE.MeshStandardMaterial({
      color: '#202426',
      metalness: 0.55,
      roughness: 0.42,
    });
    const silverMat = new THREE.MeshStandardMaterial({ color: '#cdd3d9', metalness: 0.72, roughness: 0.28 });
    const stoneMat = new THREE.MeshStandardMaterial({
      color: '#7c7b74',
      roughness: 0.9,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: this.texPaverRough,
    });
    const whiteStoneMat = new THREE.MeshStandardMaterial({ color: '#e6e4dc', roughness: 0.82 });
    const pinkGraniteMat = new THREE.MeshStandardMaterial({ color: '#c2a69c', roughness: 0.72 });
    const earthMat = new THREE.MeshStandardMaterial({
      color: '#4f4a3c',
      roughness: 0.94,
      normalMap: this.texGrassNor,
      normalScale: new THREE.Vector2(0.65, 0.65),
    });
    const trailMat = new THREE.MeshStandardMaterial({ color: '#5c554c', roughness: 0.92 });
    const azaleaMat = new THREE.MeshStandardMaterial({ color: '#c83c7a', roughness: 0.85 });
    const hedgeGreenMat = new THREE.MeshStandardMaterial({ color: '#2e4f28', roughness: 0.88 });
    const mapleMat = new THREE.MeshStandardMaterial({ color: '#8c6a38', roughness: 0.88 });
    const pineMat = new THREE.MeshStandardMaterial({ color: '#2d522e', roughness: 0.86 });
    const terracottaPotMat = new THREE.MeshStandardMaterial({ color: '#b46a46', roughness: 0.8 });
    const parkFenceMat = new THREE.MeshStandardMaterial({
      color: '#8ca338',
      roughness: 0.52,
      metalness: 0.2,
    });
    const asahiBlueMat = new THREE.MeshStandardMaterial({
      color: '#1b4e94',
      roughness: 0.38,
      metalness: 0.3,
    });
    const lampGlowMat = new THREE.MeshStandardMaterial({
      color: '#fff6de',
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 0.15,
      roughness: 0.22,
    });
    this.emissiveMaterials.push({ mat: lampGlowMat, day: 0.1, night: 1.55 });

    // === 1. 万葉の里・城山記念館 (b.id=53: -4.68, -186.37, yaw=0.188) — FIXED: WEST (-X) portico + N-S ridge! ===
    const kmx = -4.68;
    const kmz = -186.37;
    const kmy = this.terrain.getHeightAt(kmx, kmz);
    const kinen = new THREE.Group();
    kinen.position.set(kmx, kmy, kmz);
    kinen.rotation.y = 0.188;

    const kPlinth = new THREE.Mesh(new THREE.BoxGeometry(24.4, 0.55, 40.8), graniteSeatMat);
    kPlinth.position.y = 0.275;
    // Recessed main building body leaving 3.8m deep portico colonnade on WEST (-X) side
    const kBody = new THREE.Mesh(new THREE.BoxGeometry(19.6, 4.15, 38.6), kinenWallMat);
    kBody.position.set(1.8, 2.6, 0);
    kinen.add(kPlinth, kBody);

    // WEST (-X) entrance portico: 4 round rough-aggregate granite columns, soffit, sliding glass lobby, left windows, Asahi vending machine!
    for (const czOff of [-7.2, -2.4, 2.4, 7.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 4.1, 14), graniteSeatMat);
      col.position.set(-10.8, 2.6, czOff);
      kinen.add(col);
    }
    const kSoffit = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.28, 39.0), soffitMat);
    kSoffit.position.set(-9.6, 4.55, 0);
    const kLobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.1, 12.2), glassMat);
    kLobbyGlass.position.set(-8.05, 2.08, 0.6);
    const kWinL1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.1, 1.35), glassMat);
    kWinL1.position.set(-8.05, 2.2, -11.5);
    const kWinL2 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.1, 1.35), glassMat);
    kWinL2.position.set(-8.05, 2.2, -14.2);
    const asahiVend = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.85, 1.05), asahiBlueMat);
    asahiVend.position.set(-8.65, 1.45, 7.4);
    kinen.add(kSoffit, kLobbyGlass, kWinL1, kWinL2, asahiVend);

    // SOUTH (+Z) gable end wall facing Sannomaru lawn (t05518.jpg): two broad dark-framed lobby/hall windows!
    for (const wx of [-4.2, 4.6]) {
      const sWin = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.35, 0.24), glassMat);
      sWin.position.set(wx, 2.75, 19.34);
      kinen.add(sWin);
    }

    // N-S ridge standing-seam verdigris copper gabled roof + oxidized green fascia trim
    const kRoof = createGabledRoofMesh(42.0, 26.8, 3.45, kinenRoofMat, kinenWallMat);
    kRoof.rotation.y = Math.PI * 0.5;
    kRoof.position.y = 4.65;
    kinen.add(kRoof);
    for (const sx of [-13.35, 13.35]) {
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.36, 42.4), kinenFasciaMat);
      fascia.position.set(sx, 4.68, 0);
      kinen.add(fascia);
    }

    // Triangular gable dormer (千鳥破風) facing WEST (-X) with dark-brown wooden lattice grid & verdigris bargeboards!
    const dormerShape = new THREE.Shape();
    dormerShape.moveTo(-3.9, 0);
    dormerShape.lineTo(0, 2.35);
    dormerShape.lineTo(3.9, 0);
    dormerShape.closePath();
    const dormerGeom = new THREE.ExtrudeGeometry(dormerShape, { depth: 0.3, bevelEnabled: false });
    const dUv = dormerGeom.attributes.uv;
    if (dUv) {
      let minU = Infinity,
        maxU = -Infinity,
        minV = Infinity,
        maxV = -Infinity;
      for (let i = 0; i < dUv.count; i++) {
        minU = Math.min(minU, dUv.getX(i));
        maxU = Math.max(maxU, dUv.getX(i));
        minV = Math.min(minV, dUv.getY(i));
        maxV = Math.max(maxV, dUv.getY(i));
      }
      const spanU = Math.max(1e-4, maxU - minU);
      const spanV = Math.max(1e-4, maxV - minV);
      for (let i = 0; i < dUv.count; i++) {
        dUv.setXY(i, (dUv.getX(i) - minU) / spanU, (dUv.getY(i) - minV) / spanV);
      }
      dUv.needsUpdate = true;
    }
    const dormerLattice = new THREE.Mesh(dormerGeom, latticeMat);
    dormerLattice.userData.noShadowCast = true;
    dormerLattice.rotation.y = -Math.PI * 0.5;
    dormerLattice.position.set(-12.2, 4.85, 0);
    kinen.add(dormerLattice);
    for (const sz of [-1, 1]) {
      const dBarge = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 4.75), kinenFasciaMat);
      dBarge.position.set(-12.38, 6.08, sz * 1.98);
      dBarge.rotation.x = sz * 0.54;
      kinen.add(dBarge);
    }

    // West forecourt interlocking block apron + LOW horizontal pink-granite name plaque ('万葉の里 城山記念館')
    const westApron = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.14, 24.0), plazaMat);
    westApron.position.set(-16.8, 0.05, 0);
    westApron.userData.noShadowCast = true;
    const kSignTex = createSignCanvasTexture(
      '#c2a69c',
      '#2d2420',
      '#967c72',
      '万葉の里 城山記念館',
      null,
      512,
      112,
      true,
    );
    const kSignMat = this._registerAtlasMat(this.decalAtlas, kSignTex, '#c2a69c', {
      color: '#ffffff',
      roughness: 0.65,
    });
    const kSignBlock = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.85, 3.6), pinkGraniteMat);
    kSignBlock.position.set(-13.8, 0.48, 0.0);
    const kSignFace = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.72), kSignMat);
    kSignFace.rotation.y = -Math.PI * 0.5;
    kSignFace.position.set(-14.04, 0.52, 0.0);
    kSignFace.userData.noShadowCast = true;
    kinen.add(westApron, kSignBlock, kSignFace);

    // SW corner rounded green azalea mound, blooming magenta azaleas, and sculpted black pine
    const mound = new THREE.Mesh(new THREE.DodecahedronGeometry(2.4, 1), hedgeGreenMat);
    mound.scale.set(1.3, 0.65, 1.8);
    mound.position.set(-12.5, 0.6, 12.2);
    kinen.add(mound);
    for (const azPos of [
      [-14.2, 14.5],
      [-15.8, 12.0],
      [-14.0, -10.5],
    ]) {
      const az = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 1), azaleaMat);
      az.scale.set(1.2, 0.72, 1.1);
      az.position.set(azPos[0], 0.6, azPos[1]);
      kinen.add(az);
    }
    const pTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 3.8, 8), timberDarkMat);
    pTrunk.position.set(-12.8, 2.2, 11.4);
    pTrunk.rotation.z = 0.22;
    kinen.add(pTrunk);
    for (const [px, py, pz, r] of [
      [-13.8, 4.2, 11.0, 1.8],
      [-11.8, 4.6, 12.2, 1.5],
      [-14.4, 3.7, 13.0, 1.3],
    ]) {
      const pPad = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), pineMat);
      pPad.scale.set(1.25, 0.45, 1.1);
      pPad.position.set(px, py, pz);
      kinen.add(pPad);
    }

    this.cityManager.addCustomBoxCollider(kmx, kmz, 12.2, 20.4, 0.188);
    pg.add(kinen);

    // === 2. 三の丸広場: 4-post dark-timber 鐘楼 bell pavilion (16.5, -128.0), multi-trunk cherry w/ granite seats, planters, 佐野城址碑 ===
    const bellX = 16.5;
    const bellZ = -128.0;
    const bellY = this.terrain.getHeightAt(bellX, bellZ);
    const bellPav = new THREE.Group();
    bellPav.position.set(bellX, bellY, bellZ);
    const bBase = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.35, 4.6), stoneMat);
    bBase.position.y = 0.17;
    bellPav.add(bBase);
    for (const sx of [-1.65, 1.65]) {
      for (const sz of [-1.65, 1.65]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 2.8, 10), timberDarkMat);
        post.position.set(sx, 1.65, sz);
        bellPav.add(post);
      }
    }
    for (const sy of [1.2, 2.85]) {
      for (const s of [-1.65, 1.65]) {
        const tX = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.18, 0.18), timberDarkMat);
        tX.position.set(0, sy, s);
        const tZ = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 3.6), timberDarkMat);
        tZ.position.set(s, sy, 0);
        bellPav.add(tX, tZ);
      }
    }
    const bRoof = new THREE.Mesh(createCurvedJapaneseRoofGeometry(5.8, 5.8, 2.25, 0.28, 8, 4), kawaraDarkMat);
    bRoof.position.y = 3.0;
    const bRidge = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.28, 0.34), kawaraDarkMat);
    bRidge.position.y = 5.3;
    bellPav.add(bRoof, bRidge);
    pg.add(bellPav);

    // Multi-trunk cherry tree encircled by 6 rough-cut granite seat blocks (-9.5, -122.0)
    const chX = -9.5;
    const chZ = -122.0;
    const chY = this.terrain.getHeightAt(chX, chZ);
    const chPad = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.7, 0.1, 18), plazaMat);
    chPad.position.set(chX, chY + 0.04, chZ);
    chPad.userData.noShadowCast = true;
    pg.add(chPad);
    for (let t = 0; t < 3; t++) {
      const a = t * 2.1;
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 3.6, 8), timberDarkMat);
      tr.position.set(chX + Math.cos(a) * 0.22, chY + 1.7, chZ + Math.sin(a) * 0.22);
      tr.rotation.z = Math.cos(a) * 0.22;
      tr.rotation.x = Math.sin(a) * 0.22;
      pg.add(tr);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.56), graniteSeatMat);
      seat.position.set(chX + Math.cos(a) * 2.35, chY + 0.22, chZ + Math.sin(a) * 2.35);
      seat.rotation.y = a;
      pg.add(seat);
    }

    // Line of 8 low rectangular terracotta planters along north edge of Sannomaru lawn
    for (let px = -14.0; px <= 14.0; px += 4.0) {
      const pyP = this.terrain.getHeightAt(px, -142.0);
      const pot = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.36, 0.48), terracottaPotMat);
      pot.position.set(px, pyP + 0.18, -142.0);
      pg.add(pot);
    }

    // 史跡 佐野城址 white stone pillar + silver pipe bollard barrier + roofed wooden info board + yellow-green tubular fence (Sano_Shiroyama_Park.JPG)
    const entX = 8.0;
    const entZ = -146.0;
    const entY = this.terrain.getHeightAt(entX, entZ);
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.54, 2.75, 0.54), whiteStoneMat);
    pillar.position.set(entX - 5.2, entY + 1.38, entZ);
    const pTex = createVerticalSignTexture('#ecebe6', '#24221e', '#a8a69e', ['史跡 佐野城址'], 80, 320);
    const pMat = this._registerAtlasMat(this.decalAtlas, pTex, '#ecebe6', {
      color: '#ffffff',
      roughness: 0.72,
    });
    const pFace = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 2.1), pMat);
    pFace.position.set(entX - 5.2, entY + 1.45, entZ + 0.28);
    pFace.userData.noShadowCast = true;
    pg.add(pillar, pFace);

    // Silver U-pipe bollard gate
    for (const bx of [-0.9, 0.9]) {
      const uPost = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.92, 6), silverMat);
      uPost.position.set(entX - 1.5 + bx, entY + 0.46, entZ + 0.5);
      pg.add(uPost);
    }
    const uTop = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.08, 0.08), silverMat);
    uTop.position.set(entX - 1.5, entY + 0.9, entZ + 0.5);
    pg.add(uTop);

    // Yellow-green tubular park guard fence (#8ca338)
    for (let fx = 0.0; fx <= 8.0; fx += 2.0) {
      const fp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.65, 0.06), parkFenceMat);
      fp.position.set(entX + fx, entY + 0.32, entZ + 0.8);
      pg.add(fp);
    }
    const fTop = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.06, 0.06), parkFenceMat);
    fTop.position.set(entX + 4.0, entY + 0.62, entZ + 0.8);
    pg.add(fTop);

    // Dark-brown roofed wooden park map info board (高札風案内板)
    const ibX = entX + 6.4;
    const ibZ = entZ + 0.4;
    for (const lx of [-1.0, 1.0]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.14), woodMat);
      leg.position.set(ibX + lx, entY + 1.1, ibZ);
      pg.add(leg);
    }
    const ibPanel = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.18, 0.1), whiteStoneMat);
    ibPanel.position.set(ibX, entY + 1.32, ibZ);
    const ibRoof = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.16, 0.85), woodMat);
    ibRoof.position.set(ibX, entY + 2.22, ibZ);
    pg.add(ibPanel, ibRoof);

    // === 3. 本丸・二の丸間の堀切（空堀）・木橋 (9.78, -269.86, shiroyama_karabori.jpg) ===
    const mxB = 9.78;
    const mzB = -269.86;
    const myB = this.terrain.getHeightAt(mxB, mzB);
    const moat = new THREE.Group();
    moat.position.set(mxB, myB, mzB);

    // Deep V-cut dry moat bottom gravel trail + stone curbing + steep earthen banks
    const bottomTrail = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.18, 2.3), trailMat);
    bottomTrail.position.set(0, -2.15, 0);
    moat.add(bottomTrail);
    for (const sz of [-1.25, 1.25]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.25, 0.24), stoneMat);
      curb.position.set(0, -2.02, sz);
      const bank = new THREE.Mesh(new THREE.BoxGeometry(24.0, 3.2, 4.2), earthMat);
      bank.position.set(0, -0.75, sz * 3.1);
      bank.rotation.x = sz > 0 ? -0.62 : 0.62;
      moat.add(curb, bank);
    }
    // Overhanging maple/cherry canopy framing the dry moat
    for (const [tx, tz, cMat] of [
      [-6.5, -3.8, mapleMat],
      [5.8, 3.6, pineMat],
      [-7.2, 4.1, pineMat],
      [7.0, -4.0, mapleMat],
    ]) {
      const mTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 3.8, 8), timberDarkMat);
      mTrunk.position.set(tx, 1.2, tz);
      mTrunk.rotation.x = tz > 0 ? -0.3 : 0.3;
      const mCrown = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1, 1), cMat);
      mCrown.scale.set(1.25, 0.65, 1.15);
      mCrown.position.set(tx, 3.2, tz * 0.55);
      moat.add(mTrunk, mCrown);
    }
    // N-S Timber pedestrian bridge (w=2.9m, l=10.5m, rail_h=1.08m)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.22, 10.5), woodMat);
    deck.position.set(0, 0.3, 0);
    moat.add(deck);
    for (const sx of [-1.38, 1.38]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 10.5), woodMat);
      rail.position.set(sx, 1.38, 0);
      moat.add(rail);
      for (const pz of [-4.8, -1.6, 1.6, 4.8]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.15, 0.12), woodMat);
        post.position.set(sx, 0.85, pz);
        moat.add(post);
      }
    }
    const horikiriSign = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.72, 0.12),
      this._makeLitSignMat('#382c22', '#f7f3e8', '#c8a962', '堀切（空堀）・土塁', '佐野城跡', 256, 112),
    );
    horikiriSign.position.set(2.4, 1.1, -4.6);
    moat.add(horikiriSign);
    pg.add(moat);

    // === 4. Battered castle-ruin stone wall (石垣) accents flanking the summit rim ===
    const ishigakiSpecs = [
      { x: -24.5, z: -297.5, w: 12.0, h: 3.4, d: 3.2, yaw: 0.45 },
      { x: 12.5, z: -288.5, w: 9.5, h: 2.8, d: 2.8, yaw: -0.52 },
    ];
    for (const wCfg of ishigakiSpecs) {
      const wy = this.terrain.getHeightAt(wCfg.x, wCfg.z);
      const wallGroup = new THREE.Group();
      wallGroup.position.set(wCfg.x, wy - 0.5, wCfg.z);
      wallGroup.rotation.y = wCfg.yaw;

      const shape = new THREE.Shape();
      shape.moveTo(-wCfg.d * 0.5, 0);
      shape.lineTo(wCfg.d * 0.5, 0);
      shape.lineTo(wCfg.d * 0.5 - 0.72, wCfg.h);
      shape.lineTo(-wCfg.d * 0.5 + 0.18, wCfg.h);
      shape.closePath();
      const wGeom = new THREE.ExtrudeGeometry(shape, { depth: wCfg.w, bevelEnabled: false });
      wGeom.translate(0, 0, -wCfg.w * 0.5);
      wGeom.rotateY(Math.PI * 0.5);
      const wallMesh = new THREE.Mesh(wGeom, stoneMat);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(wCfg.w + 0.15, 0.24, wCfg.d - 0.8), stoneMat);
      cap.position.set(0, wCfg.h + 0.1, 0.27);
      wallGroup.add(wallMesh, cap);
      pg.add(wallGroup);
    }

    // === 5. Hexagonal Sage-Green Observation Gazebos (本丸 b.id=4488 & 北出丸 b.id=1582) ===
    const addGazebo = (gx, gz, radius = 3.15, labelText = null) => {
      const gy = this.terrain.getHeightAt(gx, gz);
      const gBaseLow = new THREE.Mesh(
        new THREE.CylinderGeometry(radius + 1.35, radius + 1.6, 0.34, 8),
        stoneMat,
      );
      gBaseLow.position.set(gx, gy + 0.14, gz);
      const gBaseTop = new THREE.Mesh(
        new THREE.CylinderGeometry(radius + 0.9, radius + 1.05, 0.24, 8),
        stoneMat,
      );
      gBaseTop.position.set(gx, gy + 0.42, gz);
      pg.add(gBaseLow, gBaseTop);

      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const aNext = ((i + 1) / 6) * Math.PI * 2;
        const px = gx + Math.cos(a) * radius;
        const pz = gz + Math.sin(a) * radius;

        const shoe = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.18, 8), stoneMat);
        shoe.position.set(px, gy + 0.58, pz);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 3.1, 10), woodMat);
        post.position.set(px, gy + 2.1, pz);
        pg.add(shoe, post);

        const midX = gx + 0.5 * (Math.cos(a) + Math.cos(aNext)) * radius;
        const midZ = gz + 0.5 * (Math.sin(a) + Math.sin(aNext)) * radius;
        const edgeYaw = Math.atan2(Math.cos(aNext) - Math.cos(a), Math.sin(aNext) - Math.sin(a));
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, radius + 0.08), woodMat);
        beam.position.set(midX, gy + 3.56, midZ);
        beam.rotation.y = edgeYaw;
        pg.add(beam);

        if (i !== 1 && i !== 0) {
          const bMidX = gx + 0.5 * (Math.cos(a) + Math.cos(aNext)) * (radius - 0.35);
          const bMidZ = gz + 0.5 * (Math.sin(a) + Math.sin(aNext)) * (radius - 0.35);
          const bSeat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, radius - 0.45), woodMat);
          bSeat.position.set(bMidX, gy + 0.96, bMidZ);
          bSeat.rotation.y = edgeYaw;
          pg.add(bSeat);
        }
      }

      const lowerRoof = new THREE.Mesh(new THREE.ConeGeometry(radius + 2.0, 1.55, 6), sageRoofMat);
      lowerRoof.position.set(gx, gy + 4.28, gz);
      const upperRoof = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.82, 1.45, 6), sageRoofMat);
      upperRoof.position.set(gx, gy + 5.15, gz);
      const fin = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), bronzeMat);
      fin.position.set(gx, gy + 5.95, gz);
      pg.add(lowerRoof, upperRoof, fin);

      if (labelText) {
        const sign = new THREE.Mesh(
          new THREE.BoxGeometry(2.2, 0.65, 0.12),
          this._makeLitSignMat('#3a2d21', '#f7f4ea', '#c8a962', labelText, 'SHIROYAMA PARK', 320, 96),
        );
        sign.position.set(gx + radius + 1.2, gy + 1.25, gz + radius * 0.5);
        pg.add(sign);
      }
    };

    // Exact coords: Honmaru b.id=4488 (-11.68, -300.7) & Kitademaru b.id=1582 (38.86, -449.25)
    addGazebo(-11.68, -300.7, 3.15, null);
    addGazebo(38.86, -449.25, 4.4, '北出丸 展望あずまや');

    // Vintage black cast-iron hexagonal gas-lantern park lamps
    for (const [lx, lz] of [
      [-18.8, -182.0],
      [-20.5, -193.0],
      [-6.8, -284.5],
      [7.8, -278.0],
      [-19.5, -283.5],
      [33.0, -444.0],
    ]) {
      const ly = this.terrain.getHeightAt(lx, lz);
      const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.35, 8), stoneMat);
      lBase.position.set(lx, ly + 0.17, lz);
      const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 3.25, 8), darkIronMat);
      lPost.position.set(lx, ly + 1.85, lz);
      const lGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.42, 6), lampGlowMat);
      lGlass.position.set(lx, ly + 3.55, lz);
      lGlass.userData.noShadowCast = true;
      const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.22, 6), darkIronMat);
      lCap.position.set(lx, ly + 3.86, lz);
      pg.add(lBase, lPost, lGlass, lCap);
    }

    // Park Monument Sign ("史跡 佐野城跡 城山公園") at (4.5, -281)
    const mx = 4.5;
    const mz = -281.0;
    const my = this.terrain.getHeightAt(mx, mz);
    const mPlinth = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.36, 0.72), stoneMat);
    mPlinth.position.set(mx, my + 0.18, mz);
    const signFrame = new THREE.Mesh(new THREE.BoxGeometry(3.96, 1.48, 0.28), woodMat);
    signFrame.position.set(mx, my + 1.5, mz);
    const signMat = this._makeLitSignMat(
      '#243b2d',
      '#f7f4ea',
      '#c8a962',
      '史跡 佐野城跡  城山公園',
      'SHIROYAMA PARK',
      512,
      160,
    );
    const faceN = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 1.26), signMat);
    faceN.position.set(mx, my + 1.5, mz + 0.15);
    faceN.userData.noShadowCast = true;
    const faceS = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 1.26), signMat);
    faceS.rotation.y = Math.PI;
    faceS.position.set(mx, my + 1.5, mz - 0.15);
    faceS.userData.noShadowCast = true;
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 2.35, 10), woodMat);
    legL.position.set(mx - 1.92, my + 1.2, mz);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 2.35, 10), woodMat);
    legR.position.set(mx + 1.92, my + 1.2, mz);
    const signCap = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.18, 0.68), sageRoofMat);
    signCap.position.set(mx, my + 2.42, mz);
    pg.add(mPlinth, signFrame, faceN, faceS, legL, legR, signCap);

    // Park Benches
    for (const [bx, bz, byaw] of [
      [-8.5, -278, 0.4],
      [7.0, -270, -0.5],
      [-5.0, -304, 0.0],
    ]) {
      const by = this.terrain.getHeightAt(bx, bz);
      const bench = new THREE.Group();
      bench.position.set(bx, by, bz);
      bench.rotation.y = byaw;
      for (const lz of [-0.18, 0.02, 0.22]) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.07, 0.15), woodMat);
        slat.position.set(0, 0.46, lz);
        bench.add(slat);
      }
      for (const ly of [0.68, 0.88]) {
        const bSlat = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.14, 0.06), woodMat);
        bSlat.position.set(0, ly, -0.25);
        bSlat.rotation.x = -0.14;
        bench.add(bSlat);
      }
      for (const lx of [-0.88, 0.88]) {
        const legF = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 0.08), darkIronMat);
        legF.position.set(lx, 0.22, 0.18);
        const legB = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), darkIronMat);
        legB.position.set(lx, 0.46, -0.24);
        bench.add(legF, legB);
      }
      pg.add(bench);
    }

    this.group.add(pg);
  }

  update(dt, nightMix, playerPos = null) {
    this.animTime += dt;

    // Smart distance culling & shadow toggling per landmark subgroup
    if (playerPos) {
      const px = playerPos.x;
      const pz = playerPos.z;
      for (const entry of this._cullEntries) {
        const dx = px < entry.minX ? entry.minX - px : px > entry.maxX ? px - entry.maxX : 0;
        const dz = pz < entry.minZ ? entry.minZ - pz : pz > entry.maxZ ? pz - entry.maxZ : 0;
        const dist = Math.hypot(dx, dz);
        const visible = dist < entry.cullDist;
        entry.subgroup.visible = visible;
        if (visible) {
          if (entry.usePerCasterShadowCull && entry.shadowCasterItems) {
            for (const item of entry.shadowCasterItems) {
              const cdx = px < item.minX ? item.minX - px : px > item.maxX ? px - item.maxX : 0;
              const cdz = pz < item.minZ ? item.minZ - pz : pz > item.maxZ ? pz - item.maxZ : 0;
              item.mesh.castShadow = Math.hypot(cdx, cdz) < entry.shadowDist;
            }
          } else {
            const wantShadows = dist < entry.shadowDist;
            if (wantShadows !== entry.shadowsOn) {
              entry.shadowsOn = wantShadows;
              for (const m of entry.shadowCasters) m.castShadow = wantShadows;
            }
          }
        }
      }
    }

    for (const item of this.emissiveMaterials) {
      item.mat.emissiveIntensity = THREE.MathUtils.lerp(item.day, item.night, nightMix);
    }

    // Subtle aviation obstruction beacon pulse on top of NTT Sano telecom tower
    const beaconPulse = 0.5 + 0.5 * Math.sin(this.animTime * 2.6);
    for (const bMat of this.beaconMaterials) {
      bMat.emissiveIntensity = THREE.MathUtils.lerp(0.6, 2.2, beaconPulse * (0.55 + 0.45 * nightMix));
    }

    // Real-time station clock hands anchored around afternoon/dusk/night mood
    if (this._clockHandInstances && this._clockHandInstances.mesh.parent.visible) {
      const virtualHours = THREE.MathUtils.lerp(16.33, 19.75, nightMix) + this.animTime * 0.002;
      const hAngle = -((virtualHours % 12) / 12) * Math.PI * 2;
      const mAngle = -((virtualHours % 1) * Math.PI * 2);
      const { mesh, entries } = this._clockHandInstances;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const ang = (e.isHour ? hAngle : mAngle) * (e.faceDir > 0 ? 1 : -1);
        this._tempEuler.set(0, 0, ang);
        this._tempQuat.setFromEuler(this._tempEuler);
        this._tempPos.set(e.px, e.py, e.pz);
        this._tempScale.set(1, 1, 1);
        this._tempMatrix.compose(this._tempPos, this._tempQuat, this._tempScale);
        this._tempMatrix.multiply(e.localOffsetMat);
        mesh.setMatrixAt(i, this._tempMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    } else {
      const virtualHours = THREE.MathUtils.lerp(16.33, 19.75, nightMix) + this.animTime * 0.002;
      const hAngle = -((virtualHours % 12) / 12) * Math.PI * 2;
      const mAngle = -((virtualHours % 1) * Math.PI * 2);
      for (const ch of this.clockHands) {
        ch.hPivot.rotation.z = ch.faceDir > 0 ? hAngle : -hAngle;
        ch.mPivot.rotation.z = ch.faceDir > 0 ? mAngle : -mAngle;
      }
    }

    // Gentle wind sway on hanging lanterns (instanced when batched)
    if (this._lanternInstances && this._lanternInstances.parent.visible) {
      const { capsMesh, redMesh, amberMesh, entries } = this._lanternInstances;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const rz = Math.sin(this.animTime * 1.45 + e.phase) * 0.055;
        const rx = Math.cos(this.animTime * 1.05 + e.phase * 1.3) * 0.035;
        this._tempEuler.set(rx, 0, rz);
        this._tempQuat.setFromEuler(this._tempEuler);
        this._tempPos.set(e.x, e.y, e.z);
        this._tempScale.set(1, 1, 1);
        this._tempMatrix.compose(this._tempPos, this._tempQuat, this._tempScale);
        capsMesh.setMatrixAt(i, this._tempMatrix);
        if (e.isRed) {
          redMesh.setMatrixAt(e.subIdx, this._tempMatrix);
        } else {
          amberMesh.setMatrixAt(e.subIdx, this._tempMatrix);
        }
      }
      capsMesh.instanceMatrix.needsUpdate = true;
      redMesh.instanceMatrix.needsUpdate = true;
      amberMesh.instanceMatrix.needsUpdate = true;
    } else {
      for (const s of this.lanternSwayGroups) {
        s.group.rotation.z = Math.sin(this.animTime * 1.45 + s.phase) * 0.055;
        s.group.rotation.x = Math.cos(this.animTime * 1.05 + s.phase * 1.3) * 0.035;
      }
    }

    // Gentle breeze ripple on City Hall instanced flags
    if (this._cityFlagInstances && this._cityFlagInstances.mesh.parent.visible) {
      const { mesh, entries } = this._cityFlagInstances;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const ry = e.baseYaw + Math.sin(this.animTime * 2.1 + e.phase) * e.amp;
        this._tempEuler.set(0, ry, 0);
        this._tempQuat.setFromEuler(this._tempEuler);
        this._tempPos.set(e.x, e.y, e.z);
        this._tempScale.set(1, 1, 1);
        this._tempMatrix.compose(this._tempPos, this._tempQuat, this._tempScale);
        mesh.setMatrixAt(i, this._tempMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // Gentle breeze ripple on batched nobori banners
    for (const batch of this._noboriBatches) {
      if (!batch.parent.visible) continue;
      const arr = batch.mesh.geometry.attributes.position.array;
      for (const r of batch.records) {
        const ang = r.baseYaw + Math.sin(this.animTime * 2.1 + r.phase) * r.amp;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const lc = r.localCoords;
        for (let v = 0; v < r.vertCount; v++) {
          const lo = v * 3;
          const go = (r.vertOffset + v) * 3;
          const lx = lc[lo];
          const ly = lc[lo + 1];
          const lz = lc[lo + 2];
          arr[go] = r.cx + lx * c + lz * s;
          arr[go + 1] = r.cy + ly;
          arr[go + 2] = r.cz - lx * s + lz * c;
        }
      }
      batch.mesh.geometry.attributes.position.needsUpdate = true;
    }

    // Gentle breeze ripple on any remaining unbatched flags
    for (const f of this.flagMeshes) {
      f.mesh.rotation.y = (f.baseYaw || 0) + Math.sin(this.animTime * 2.1 + f.phase) * (f.amp || 0.14);
    }

    // Glide the 2-car JR Ryomo 211-series train along the East-West track with station dwell
    if (this.trainGroup) {
      this.trainPhase = (this.trainPhase + dt * 0.045) % 1.0;
      let xPos = 0;
      if (this.trainPhase < 0.35) {
        const t = this.trainPhase / 0.35;
        const ease = 1 - Math.pow(1 - t, 2.2);
        xPos = THREE.MathUtils.lerp(-360, -4, ease);
      } else if (this.trainPhase < 0.58) {
        xPos = -4;
      } else {
        const t = (this.trainPhase - 0.58) / 0.42;
        const ease = Math.pow(t, 2.0);
        xPos = THREE.MathUtils.lerp(-4, 380, ease);
      }
      this.trainGroup.position.x = xPos;
      this.trainGroup.position.y = this.terrain.getHeightAt(xPos, -58) + 0.15;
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
    this.flagMeshes = [];
    this.trainGroup = null;
  }
}
