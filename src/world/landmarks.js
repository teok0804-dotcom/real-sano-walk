import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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
      ctx.fillStyle = '#202226';
      ctx.fillRect(0, 0, atlasW, atlasH);
      for (const e of this.entries) {
        if (e.fallbackBg) {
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
  const tex = new THREE.TextureLoader().load(relPath);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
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
      const pIdx = Math.floor((idx + (panels - chars.length) * 0.5));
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
  for (const [sx, sy] of [[-62, -68], [-66, -50], [62, -68], [66, -50]]) {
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
      const v = ((Math.sin(r * 19.3 + c * 37.7) * 0.5 + 0.5) - 0.5) * 0.12;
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

function createRibbedRoofTexture(baseHex = '#3d4347', seamHex = '#1e2226', ribs = 16, repeatX = 3, repeatY = 2) {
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
function createCurvedJapaneseRoofGeometry(width, depth, height, flair = 0.28, segU = 10, segV = 6) {
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const ridgeHalfX = Math.max(0.18, halfW - halfD * 0.72);

  const positions = [];
  const uvs = [];
  const indices = [];

  const evalPoint = (side, u, v) => {
    const curveY = height * Math.pow(1 - v, 1.48);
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
        uvs.push(u * (side < 2 ? width * 0.25 : depth * 0.25), v * depth * 0.25);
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
      parent.add(r);
    }
  }
  for (let i = 1; i < countZ; i++) {
    const z = -halfD + (i / countZ) * depth;
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(geomLR, mat);
      r.position.set(s * (halfW - 0.35), yPos, z);
      r.rotation.z = -s * 0.22;
      parent.add(r);
    }
  }
}

function addNoboriFlag(parent, x, y, z, yaw, bg, fg, accent, text, poleMat, flagMeshes, phaseSeed = 0, noboriAtlas = null, noboriEntries = null) {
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
    this.texKawaraDark = createRibbedRoofTexture('#343940', '#181b1f', 18, 4, 2);
    this.texKawaraCharcoal = createRibbedRoofTexture('#2d3136', '#15181c', 20, 4, 2);
    this.texVerdigris = createRibbedRoofTexture('#4b6f6a', '#2c4642', 16, 4, 2);
    this.texVerdigrisBright = createRibbedRoofTexture('#3d6958', '#234236', 18, 4, 2);
    this.texVerdigrisSoft = createRibbedRoofTexture('#587a70', '#38514a', 16, 4, 2);
    this.texBussanBrick = createBrickTileTexture('#9b6344', '#c9bdb2', true, 5, 2);
    this.texPalportBrick = createBrickTileTexture('#c89c78', '#dcd5c9', true, 4, 2);
    this.texCityHallTile = createBrickTileTexture('#b46d52', '#d6c6ba', false, 5, 4);
    this.texSanomaruBrick = createBrickTileTexture('#a85c44', '#d8cbbd', false, 3, 2);
    this.texChurchClapboard = createClapboardTexture('#dfb8b4', '#b88f8b', 3, 2);
    this.texLattice = createLatticeTexture('#2e3330', '#ece8df', 2, 1);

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
    this._buildSanoStationAndPalport();
    this._buildSanoCityHallAndSanomaru();
    this._buildNttSanoBuilding();
    this._buildReiheishiHeritageAndRamen();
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
      if (mat.userData && mat.userData.atlasRef) {
        const ref = mat.userData.atlasRef;
        proxyDisposables.add(mat);
        mat = ref.atlas.material;
        atlasEntry = ref.entry;
        isSignAtlas = ref.atlas === this.signAtlas;
        isDecalAtlas = ref.atlas === this.decalAtlas;
      }

      // Thin mounted signs/plaques/decals never need to cast separate shadow-pass draw calls
      const castShadow = (isSignAtlas || isDecalAtlas) ? false : Boolean(mesh.castShadow);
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
        !mat.map && !mat.emissiveMap && !mat.transparent &&
        (!mat.emissive || mat.emissive.getHex() === 0)
      ) {
        const isMetal = mat.metalness >= 0.45;
        useVertexColor = true;
        key = `VC|${isMetal ? 'M' : 'D'}|${mat.side}|${flagKey}`;
        vcMeta = { isMetal, side: mat.side };
        sharedMat = null;
      } else if (
        mat.isMeshStandardMaterial &&
        animatedMatSet.has(mat.uuid) &&
        !mat.map && !mat.emissiveMap && !mat.transparent
      ) {
        const isMetal = mat.metalness >= 0.45;
        const emBright = mat.emissive && mat.emissive.getHex() > 0xaaaaaa ? 'B' : 'W';
        const emEntry = this.emissiveMaterials.find((e) => e.mat === mat);
        if (emEntry && !this.beaconMaterials.includes(mat)) {
          useVertexColor = true;
          key = `VC_EM|${isMetal ? 'M' : 'D'}|${emBright}|${flagKey}`;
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

      // First pass: check attribute presence & clone/transform geometries
      let roughSum = 0;
      let metalSum = 0;
      let weightSum = 0;

      for (const { mesh, rawMat, atlasEntry } of items) {
        const src = mesh.geometry;
        const g = src.index ? src.toNonIndexed() : src.clone();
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
        const avgRough = weightSum > 0 ? roughSum / weightSum : (vcMeta.isMetal ? 0.34 : 0.74);
        const avgMetal = weightSum > 0 ? metalSum / weightSum : (vcMeta.isMetal ? 0.72 : 0.06);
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
      ['NttSanoBuildingAndTower', -23.1, 397.1, 900, 140],
      ['SanoCityHall', -52.5, 204.5, 900, 140],
      ['ShiroyamaParkLandmarks', 0, -290, 900, 140],
      ['SanoStationAndPalport', -2, -32, 480, 140],
      ['RailwaysAndTrain', 0, -58, 480, 140],
      ['ReiheishiHeritageAndRamen', -260, 285, 480, 140],
      ['SanoChurchHeritage', -105.36, 573.04, 480, 140],
      ['SanoYakuyokeDaishiAndBussankan', -650, 565, 480, 140],
    ];

    const byName = new Map();
    for (const sg of this.group.children) byName.set(sg.name, sg);

    const box = new THREE.Box3();
    for (const [name, cx, cz, cullDist, shadowDist] of specs) {
      const sg = byName.get(name);
      if (!sg) continue;
      const shadowCasters = [];
      sg.traverse((obj) => {
        if ((obj.isMesh || obj.isInstancedMesh) && obj.castShadow) {
          shadowCasters.push(obj);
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
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#2b3138', metalness: 0.55, roughness: 0.42 });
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

    const destSignMat = this._makeLitSignMat('#11161c', '#ffe28a', '#303942', '小 山  OYAMA', 'JR両毛線', 256, 72);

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
      const topStripeG = new THREE.Mesh(new THREE.BoxGeometry(18.44, 0.14, 2.90), greenBand);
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
    const darkTrimMat = new THREE.MeshStandardMaterial({ color: '#2b3a42', metalness: 0.56, roughness: 0.34 });
    const brushedSteelMat = new THREE.MeshStandardMaterial({ color: '#cdd6da', metalness: 0.78, roughness: 0.26 });
    const stationRoofMat = new THREE.MeshStandardMaterial({ color: '#d5e2dd', metalness: 0.42, roughness: 0.38 });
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

    const platCanopyRoof = new THREE.Mesh(new THREE.BoxGeometry(58, 0.28, 4.9), new THREE.MeshStandardMaterial({ color: '#a8acaa', roughness: 0.52, metalness: 0.32 }));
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
    const signMat = this._makeLitSignMat('#243442', '#ffffff', '#8bbbe0', '佐野駅  SANO STATION', 'JR両毛線 ・ 東武佐野線');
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
    const ppRoof = new THREE.Mesh(new THREE.BoxGeometry(22.8, 0.52, 14.8), new THREE.MeshStandardMaterial({ color: '#c9cbc6', roughness: 0.65 }));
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
    const ppFasciaMat = this._makeLitSignMat('#2f6b8a', '#ffffff', '#b8dfee', '佐野駅前交流プラザ ぱるぽーと', '観光案内所・らーめんミニ博物館', 512, 128);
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
    const northSignMat = this._makeLitSignMat('#2b4a66', '#ffffff', '#b8d7f2', '佐野駅 北口', '城山公園口（佐野城跡）', 384, 128);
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

    const stopSignMat = this._makeLitSignMat('#1d4b82', '#ffffff', '#7cc4ff', 'タクシー・バス乗場', 'TAXI / BUS STOP', 384, 112);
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
      handEntries.push({ px: 8.5, py: clockHeadY, pz: faceZ + faceDir * 0.025, faceDir, isHour: true, localOffsetMat: hOffset });

      const mOffset = new THREE.Matrix4().compose(
        new THREE.Vector3(0, 0.28, 0),
        new THREE.Quaternion(),
        new THREE.Vector3(0.055, 0.64, 0.02),
      );
      handEntries.push({ px: 8.5, py: clockHeadY, pz: faceZ + faceDir * 0.04, faceDir, isHour: false, localOffsetMat: mOffset });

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

    const welMat = this._makeLitSignMat('#19334d', '#fff8e8', '#c89d46', 'ようこそ佐野市へ', 'WELCOME TO SANO', 320, 96);
    const welBox = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.62, 0.16), welMat);
    welBox.position.set(8.5, plazaY + 5.15, 4);
    st.add(welBox);

    this.cityManager.addCustomBoxCollider(8.5, 4, 3.8, 3.8);
    this.group.add(st);
  }

  _buildSanoCityHallAndSanomaru() {
    const ch = new THREE.Group();
    ch.name = 'SanoCityHall';
    const cx = -52.5;
    const cz = 204.5;
    const y0 = this.terrain.getHeightAt(cx, cz);

    // Photo-accurate 7F seismic-isolated hall (28.5m): 小京都 vertical louvers + warm terracotta ceramic tile (#b46d52)
    const terracottaMat = new THREE.MeshStandardMaterial({
      map: this.texCityHallTile,
      roughness: 0.68,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const beigeFrameMat = new THREE.MeshStandardMaterial({
      color: '#ddd6ca',
      roughness: 0.6,
      metalness: 0.08,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.24, 0.24),
    });
    const louverMat = new THREE.MeshStandardMaterial({
      color: '#8e6b54',
      roughness: 0.48,
      metalness: 0.28,
    });
    const stonePlinthMat = new THREE.MeshStandardMaterial({
      color: '#9c9e9f',
      roughness: 0.82,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: this.texPaverRough,
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({ color: '#3b3530', roughness: 0.38, metalness: 0.48 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#2d4b66',
      emissive: new THREE.Color('#ffdca3'),
      emissiveIntensity: 0.14,
      roughness: 0.12,
      metalness: 0.58,
    });
    const obsGlassMat = new THREE.MeshStandardMaterial({
      color: '#3c688c',
      emissive: new THREE.Color('#ffe8bc'),
      emissiveIntensity: 0.24,
      roughness: 0.1,
      metalness: 0.65,
    });
    const canopyGlassMat = new THREE.MeshStandardMaterial({
      color: '#7da8cc',
      roughness: 0.12,
      metalness: 0.55,
      transparent: true,
      opacity: 0.68,
    });
    const sanomaruBrickMat = new THREE.MeshStandardMaterial({
      map: this.texSanomaruBrick,
      roughness: 0.72,
    });
    const solarMat = new THREE.MeshStandardMaterial({
      color: '#1f334a',
      metalness: 0.68,
      roughness: 0.22,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#d0d7de', metalness: 0.82, roughness: 0.24 });
    const goldFinialMat = new THREE.MeshStandardMaterial({ color: '#e5b842', metalness: 0.86, roughness: 0.2 });

    this.emissiveMaterials.push({ mat: glassMat, day: 0.08, night: 0.88 });
    this.emissiveMaterials.push({ mat: obsGlassMat, day: 0.14, night: 1.35 });

    // Ground citizen podium with stone plinth
    const podiumBase = new THREE.Mesh(new THREE.BoxGeometry(45.2, 1.1, 35.2), stonePlinthMat);
    podiumBase.position.set(cx + 3, y0 + 0.45, cz);
    const podium = new THREE.Mesh(new THREE.BoxGeometry(44, 7.6, 34), beigeFrameMat);
    podium.position.set(cx + 3, y0 + 3.9, cz);
    ch.add(podiumBase, podium);

    // Warm terracotta lower corner accent bands
    for (const tz of [-17.08, 17.08]) {
      const tBand = new THREE.Mesh(new THREE.BoxGeometry(44.2, 3.2, 0.32), terracottaMat);
      tBand.position.set(cx + 3, y0 + 5.9, cz + tz);
      ch.add(tBand);
    }

    // Recessed podium glass curtain bays on East (+X) and North (-Z) facades
    const eastLobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.2, 23.0), glassMat);
    eastLobbyGlass.position.set(cx + 25.05, y0 + 3.3, cz - 1.5);
    const northLobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(28.0, 5.2, 0.45), glassMat);
    northLobbyGlass.position.set(cx + 3, y0 + 3.3, cz - 17.05);
    ch.add(eastLobbyGlass, northLobbyGlass);

    // Main 7-story stepped glass & terracotta municipal tower (28.5m total height)
    const tower = new THREE.Mesh(new THREE.BoxGeometry(36.2, 27.6, 24.2), glassMat);
    tower.position.set(cx - 1, y0 + 14.3, cz);
    ch.add(tower);

    // Solid warm terracotta architectural corner piers & side frames
    for (const px of [-18.8, 16.8]) {
      for (const pz of [-11.8, 11.8]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 28.4, 3.2), terracottaMat);
        pier.position.set(cx - 1 + px, y0 + 14.2, cz + pz);
        ch.add(pier);
      }
    }

    // Horizontal floor slab bands + 7F panoramic Mt. Fuji observation gallery
    for (let fl = 1; fl <= 6; fl++) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(37.2, 0.72, 25.2), beigeFrameMat);
      band.position.set(cx - 1, y0 + fl * 3.62 + 1.0, cz);
      ch.add(band);
    }
    const obsFloor = new THREE.Mesh(new THREE.BoxGeometry(35.6, 3.85, 23.6), obsGlassMat);
    obsFloor.position.set(cx - 1, y0 + 25.2, cz);
    ch.add(obsFloor);

    // Signature 小京都 vertical grid louver fins wrapping the 2F–6F facade
    for (let mx = -15.5; mx <= 13.5; mx += 1.45) {
      for (const sz of [-12.35, 12.35]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 19.6, 0.44), louverMat);
        fin.position.set(cx - 1 + mx, y0 + 13.4, cz + sz);
        ch.add(fin);
      }
    }
    for (let mz = -9.6; mz <= 9.6; mz += 1.6) {
      for (const sx of [-19.35, 17.35]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.44, 19.6, 0.16), louverMat);
        fin.position.set(cx - 1 + sx, y0 + 13.4, cz + mz);
        ch.add(fin);
      }
    }

    // Dark parapet crown at 28.5m + rooftop solar panel arrays & penthouse
    const crown = new THREE.Mesh(new THREE.BoxGeometry(38.2, 1.35, 26.2), darkTrimMat);
    crown.position.set(cx - 1, y0 + 27.85, cz);
    const pent = new THREE.Mesh(new THREE.BoxGeometry(15.2, 3.2, 10.6), beigeFrameMat);
    pent.position.set(cx - 4, y0 + 30.0, cz);
    const pentCap = new THREE.Mesh(new THREE.BoxGeometry(15.8, 0.42, 11.2), darkTrimMat);
    pentCap.position.set(cx - 4, y0 + 31.7, cz);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 5.2, 8), poleMat);
    spire.position.set(cx + 2.5, y0 + 34.1, cz - 2.0);
    ch.add(crown, pent, pentCap, spire);

    for (let sx = 6; sx <= 14; sx += 3.6) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 6.2), solarMat);
      panel.position.set(cx + sx - 2, y0 + 29.0, cz);
      panel.rotation.z = -0.26;
      ch.add(panel);
    }

    // East Entrance Atrium Canopy facing Ekimae-dori (+X)
    const canopyFrame = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.34, 14.6), darkTrimMat);
    canopyFrame.position.set(cx + 28.0, y0 + 4.85, cz - 2.2);
    const canopyGlass = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.12, 13.6), canopyGlassMat);
    canopyGlass.position.set(cx + 28.0, y0 + 5.05, cz - 2.2);
    ch.add(canopyFrame, canopyGlass);
    for (const czOff of [-8.2, 3.8]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 4.85, 12), poleMat);
      col.position.set(cx + 31.6, y0 + 2.42, cz + czOff);
      ch.add(col);
    }

    // === 1F Relocated さのまるの家 (warm brick-style photo spot on 1F east-south plaza face) ===
    const smGroup = new THREE.Group();
    smGroup.position.set(cx + 25.4, y0, cz + 11.4);
    const smFacade = new THREE.Mesh(new THREE.BoxGeometry(1.1, 4.2, 7.6), sanomaruBrickMat);
    smFacade.position.y = 2.1;
    const smWindow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.15, 4.4), obsGlassMat);
    smWindow.position.set(0.56, 1.95, 0);
    const smAwning = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 7.8), new THREE.MeshStandardMaterial({ color: '#d94f2b', roughness: 0.52 }));
    smAwning.position.set(0.75, 3.35, 0);
    smAwning.rotation.z = -0.22;
    const smSignMat = this._makeLitSignMat('#ffffff', '#d94f2b', '#d94f2b', 'さのまるの家', '佐野市役所 1F', 384, 112);
    const smSign = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.92, 4.6), smSignMat);
    smSign.position.set(0.62, 4.02, 0);
    // Wooden photo-spot bench in front
    const smBench = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.46, 2.4), new THREE.MeshStandardMaterial({ color: '#8a5d3b', roughness: 0.72 }));
    smBench.position.set(1.65, 0.23, 0);
    smGroup.add(smFacade, smWindow, smAwning, smSign, smBench);
    ch.add(smGroup);

    // Three Ceremonial Flagpoles on East forecourt
    const flagCols = ['#1b5e43', '#1c4f91', '#c82b2e'];
    const cityFlagMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72, side: THREE.DoubleSide });
    const cityFlagGeom = new THREE.PlaneGeometry(1.75, 1.05, 4, 1);
    const cityFlagMesh = new THREE.InstancedMesh(cityFlagGeom, cityFlagMat, flagCols.length);
    cityFlagMesh.userData.skipGtao = true;
    cityFlagMesh.userData.dynamic = true;
    cityFlagMesh.frustumCulled = false;
    const cityFlagEntries = [];
    const flagInitMat = new THREE.Matrix4();
    for (let i = 0; i < 3; i++) {
      const fz = cz + 6.4 + i * 2.25;
      const fx = cx + 28.6;
      const fPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.5, 10), stonePlinthMat);
      fPlinth.position.set(fx, y0 + 0.25, fz);
      const fPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.085, 9.6, 8), poleMat);
      fPole.position.set(fx, y0 + 5.0, fz);
      const fBall = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), goldFinialMat);
      fBall.position.set(fx, y0 + 9.88, fz);
      ch.add(fPlinth, fPole, fBall);

      const x = fx + 0.92;
      const y = y0 + 8.95;
      flagInitMat.makeTranslation(x, y, fz);
      cityFlagMesh.setMatrixAt(i, flagInitMat);
      cityFlagMesh.setColorAt(i, new THREE.Color(flagCols[i]));
      cityFlagEntries.push({ x, y, z: fz, baseYaw: 0, phase: i * 1.4, amp: 0.14 });
    }
    cityFlagMesh.instanceMatrix.needsUpdate = true;
    if (cityFlagMesh.instanceColor) cityFlagMesh.instanceColor.needsUpdate = true;
    ch.add(cityFlagMesh);
    this._cityFlagInstances = { mesh: cityFlagMesh, entries: cityFlagEntries };

    // Crisp Granite Monument Sign ("佐野市役所 / さのまるの家")
    const monPlinth = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 6.2), stonePlinthMat);
    monPlinth.position.set(cx + 29.5, y0 + 0.26, cz - 11.2);
    const monFrame = new THREE.Mesh(new THREE.BoxGeometry(0.58, 2.35, 5.6), darkTrimMat);
    monFrame.position.set(cx + 29.5, y0 + 1.55, cz - 11.2);
    const signMat = this._makeLitSignMat('#3d3530', '#f5f2eb', '#b46d52', '佐野市役所', 'SANO CITY HALL ・ 1F さのまるの家', 512, 160);
    const signFaceE = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.0), signMat);
    signFaceE.rotation.y = Math.PI * 0.5;
    signFaceE.position.set(cx + 29.81, y0 + 1.55, cz - 11.2);
    signFaceE.userData.noShadowCast = true;
    const signFaceW = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.0), signMat);
    signFaceW.rotation.y = -Math.PI * 0.5;
    signFaceW.position.set(cx + 29.19, y0 + 1.55, cz - 11.2);
    signFaceW.userData.noShadowCast = true;
    ch.add(monPlinth, monFrame, signFaceE, signFaceW);

    this.cityManager.addCustomBoxCollider(cx + 2, cz, 23.0, 17.5);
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
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#454c54', metalness: 0.48, roughness: 0.42 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#2b4358', roughness: 0.18, metalness: 0.52 });
    const redTowerMat = new THREE.MeshStandardMaterial({ color: '#c9241e', roughness: 0.44, metalness: 0.32 });
    const whiteTowerMat = new THREE.MeshStandardMaterial({ color: '#f2f3f5', roughness: 0.44, metalness: 0.28 });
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
    ntt.add(body);

    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(27.6, 6.2, 39.0), concreteMat);
    upperDeck.position.set(nx, y0 + 20.3, nz - 2.0);
    const roofParapet = new THREE.Mesh(new THREE.BoxGeometry(28.2, 0.65, 39.6), darkMetalMat);
    roofParapet.position.set(nx, y0 + 23.6, nz - 2.0);
    ntt.add(upperDeck, roofParapet);

    // Vertical modernist louver fins on West street facade (-X)
    for (let fz = -25; fz <= 25; fz += 3.2) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.65, 16.4, 0.32), concreteMat);
      fin.position.set(nx - 16.15, y0 + 8.6, nz + fz);
      ntt.add(fin);
    }
    for (const fy of [5.8, 10.2, 14.4]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.9, 50.0), glassMat);
      win.position.set(nx - 16.05, y0 + fy, nz);
      ntt.add(win);
    }

    // Crisp NTT blue corporate fascia sign facing West (-X) and North (-Z)
    const nttSignMat = this._makeLitSignMat('#0072bc', '#ffffff', '#7bc4ff', 'NTT東日本 佐野ビル', 'NTT EAST', 512, 140);
    const nttSignW = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.2, 11.2), nttSignMat);
    nttSignW.position.set(nx - 16.2, y0 + 15.8, nz - 8.0);
    const nttSignN = new THREE.Mesh(new THREE.BoxGeometry(11.2, 2.2, 0.32), nttSignMat);
    nttSignN.position.set(nx, y0 + 15.8, nz - 28.55);
    ntt.add(nttSignW, nttSignN);

    // Iconic 7-band Red-and-White Steel Lattice Microwave Telecom Tower rising above roof (y0+23.8 -> y0+56.5)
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

      // 4 tapered corner steel legs
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (const [sx, sz] of corners) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, legLen + 0.12, 8), mat);
        leg.position.set(sx * rMid, 0.5 * (yBot + yTop), sz * rMid);
        leg.rotation.z = sx * tilt;
        leg.rotation.x = -sz * tilt;
        tower.add(leg);
      }

      // Horizontal ring beams & diagonal X-braces on all 4 faces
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

    // Two maintenance steel catwalk platforms + 6 parabolic microwave drum antennas
    const totalH = bands * bandH;
    for (const [py, pRad, dishCount] of [[totalH * 0.62, 3.6, 3], [totalH * 0.90, 2.75, 3]]) {
      const plat = new THREE.Mesh(new THREE.CylinderGeometry(pRad, pRad, 0.24, 8), darkMetalMat);
      plat.position.y = py;
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(pRad + 0.05, pRad + 0.05, 0.95, 8, 1, true), darkMetalMat);
      rail.position.y = py + 0.58;
      rail.userData.noShadowCast = true;
      tower.add(plat, rail);

      for (let d = 0; d < dishCount; d++) {
        const a = (d / dishCount) * Math.PI * 2 + (py * 0.1);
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

    // Lightning mast & blinking red aviation obstruction beacon
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 5.2, 8), whiteTowerMat);
    mast.position.y = totalH + 2.6;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), beaconMat);
    beacon.position.y = totalH + 5.35;
    beacon.userData.noShadowCast = true;
    tower.add(mast, beacon);

    ntt.add(tower);
    this.cityManager.addCustomBoxCollider(nx, nz, 15.8, 27.0);
    this.group.add(ntt);
  }

  _buildReiheishiHeritageAndRamen() {
    const rg = new THREE.Group();
    rg.name = 'ReiheishiHeritageAndRamen';

    const poleMat = new THREE.MeshStandardMaterial({
      color: '#2b201b',
      roughness: 0.72,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const plasterMat = new THREE.MeshStandardMaterial({
      color: '#ebe6db',
      roughness: 0.82,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const blackPlasterMat = new THREE.MeshStandardMaterial({
      color: '#242529',
      roughness: 0.62,
      metalness: 0.16,
    });
    const stoneBaseMat = new THREE.MeshStandardMaterial({
      color: '#88857d',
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
    const kuraDarkMat = new THREE.MeshStandardMaterial({ color: '#242222', roughness: 0.56, metalness: 0.22 });
    const shojiMat = new THREE.MeshStandardMaterial({
      color: '#fff2d8',
      emissive: new THREE.Color('#ffbe6b'),
      emissiveIntensity: 0.32,
      roughness: 0.42,
    });
    const namakoTex = createNamakoWallTexture(256, 128);
    const namakoMat = new THREE.MeshStandardMaterial({ map: namakoTex, roughness: 0.78 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#e2b544', metalness: 0.78, roughness: 0.28 });

    this.emissiveMaterials.push({ mat: shojiMat, day: 0.14, night: 1.25 });

    // === 1. 国登録有形文化財『味噌まんじゅう 新井屋 佐野本町店』(OSM w735686561 / streetfront parcel facing 日光例幣使街道) ===
    // Align with 例幣使街道 tangent (-498.8, 290.86) -> (-428.67, 292.54) so 格子戸, 暖簾, and carved signboard
    // face directly onto the main heritage street without being buried behind the front-half parcel (bldg 344).
    const araiyaYaw = -Math.atan2(292.54 - 290.86, -428.67 - (-498.8));
    const ax = -459.5;
    const az = 278.0;
    const ay = this.terrain.getHeightAt(ax, az);
    const araiya = new THREE.Group();
    araiya.position.set(ax, ay, az);
    araiya.rotation.y = araiyaYaw;
    // Storefront faces South (+Z) directly onto 日光例幣使街道 north sidewalk (z ≈ 285.4..288.2)
    const aBase = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.55, 15.6), stoneBaseMat);
    aBase.position.y = 0.27;
    const aLower = new THREE.Mesh(new THREE.BoxGeometry(13.8, 3.3, 15.2), poleMat);
    aLower.position.y = 2.18;
    const aUpper = new THREE.Mesh(new THREE.BoxGeometry(13.9, 4.1, 15.3), blackPlasterMat);
    aUpper.position.y = 5.88;
    araiya.add(aBase, aLower, aUpper);

    // Contrasting white plaster band & flanking udatsu firewalls (うだつ)
    const whiteBelt = new THREE.Mesh(new THREE.BoxGeometry(14.1, 0.48, 15.5), plasterMat);
    whiteBelt.position.y = 3.92;
    araiya.add(whiteBelt);
    for (const sx of [-7.05, 7.05]) {
      const udatsu = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.2, 15.7), plasterMat);
      udatsu.position.set(sx, 6.3, 0);
      const uCap = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.35, 16.2), kawaraMat);
      uCap.position.set(sx, 7.92, 0);
      araiya.add(udatsu, uCap);
    }

    // Ground wooden lattice doors (格子戸) + glowing shoji panes
    const aShoji = new THREE.Mesh(new THREE.BoxGeometry(11.0, 2.35, 0.16), shojiMat);
    aShoji.position.set(0, 1.75, 7.65);
    araiya.add(aShoji);
    for (let lx = -5.3; lx <= 5.3; lx += 0.42) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.42, 0.22), poleMat);
      slat.position.set(lx, 1.75, 7.7);
      araiya.add(slat);
    }

    // Heavy projecting tiled lower awning (下屋庇) + double-sided forward-reading noren curtain
    const aEave = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.24, 2.0), kawaraMat);
    aEave.position.set(0, 3.55, 8.42);
    aEave.rotation.x = 0.26;
    araiya.add(aEave);

    const aNorenTex = createNorenTexture('#5e3426', '#f7f1e1', '新井屋', 4);
    const aNorenMat = this._registerAtlasMat(this.decalAtlas, aNorenTex, '#5e3426', { color: '#ffffff', roughness: 0.8, side: THREE.FrontSide });
    const aNorenF = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.92), aNorenMat);
    aNorenF.position.set(0, 2.86, 8.86);
    aNorenF.userData.skipGtao = true;
    aNorenF.userData.noShadowCast = true;
    const aNorenB = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.92), aNorenMat);
    aNorenB.rotation.y = Math.PI;
    aNorenB.position.set(0, 2.86, 8.84);
    aNorenB.userData.skipGtao = true;
    aNorenB.userData.noShadowCast = true;
    araiya.add(aNorenF, aNorenB);

    // Carved wooden signboard + Registered Cultural Property plaque
    const aSignMat = this._makeLitSignMat('#2b211b', '#f7f1e1', '#c79f4b', '味噌まんじゅう 新井屋', '創業昭和四年・佐野本町店', 512, 140);
    const aSign = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.15, 0.18), aSignMat);
    aSign.position.set(0, 4.45, 7.92);
    const aPlaqueMat = this._makeLitSignMat('#6e5538', '#f8f2e4', '#d9b968', '登録有形文化財', '旧土佐屋薬局店舗兼主屋', 256, 112);
    const aPlaque = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.72, 0.12), aPlaqueMat);
    aPlaque.position.set(-5.5, 2.3, 7.82);
    araiya.add(aSign, aPlaque);

    // Second-floor kura shuttered windows (土蔵窓)
    for (const wx of [-3.4, 0, 3.4]) {
      const inner = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.38, 0.16), shojiMat);
      inner.position.set(wx, 6.05, 7.68);
      araiya.add(inner);
      for (const sd of [-1, 1]) {
        const sh = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.48, 0.14), kuraDarkMat);
        sh.position.set(wx + sd * 1.0, 6.05, 7.8);
        sh.rotation.y = sd * 0.48;
        araiya.add(sh);
      }
    }

    // Heavy clay kawara gabled roof with raised ridge tiles & oni-gawara caps
    const aRoof = createGabledRoofMesh(15.2, 16.8, 3.45, kawaraMat, blackPlasterMat);
    aRoof.position.y = 7.92;
    const aRidge = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.46, 0.48), kawaraMat);
    aRidge.position.y = 11.48;
    araiya.add(aRoof, aRidge);
    for (const rx of [-7.75, 7.75]) {
      const oni = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.78, 0.6), kuraDarkMat);
      oni.position.set(rx, 11.65, 0);
      araiya.add(oni);
    }
    this.cityManager.addCustomBoxCollider(ax, az, 7.1, 7.8, araiyaYaw);
    rg.add(araiya);

    // === 2. Traditional Kura-zukuri ramen corner along Reiheishi Kaido (-64.0, 294.2) ===
    const kx = -64.0;
    const kz = 294.2;
    const ky = this.terrain.getHeightAt(kx, kz);
    const roadYaw = -Math.atan2(304.5 - 309.8, -137.8 - (-41.6));

    const kura = new THREE.Group();
    kura.position.set(kx, ky, kz);
    kura.rotation.y = roadYaw;

    const kBase = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.58, 7.6), stoneBaseMat);
    kBase.position.y = 0.29;
    const lowerWall = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.9, 7.0), namakoMat);
    lowerWall.position.y = 2.0;
    const upperWall = new THREE.Mesh(new THREE.BoxGeometry(12.2, 3.35, 7.0), plasterMat);
    upperWall.position.y = 5.1;
    kura.add(kBase, lowerWall, upperWall);

    const lowerEave = new THREE.Mesh(new THREE.BoxGeometry(13.0, 0.26, 1.55), kawaraMat);
    lowerEave.position.set(0, 3.38, 4.1);
    lowerEave.rotation.x = 0.28;
    kura.add(lowerEave);

    const shojiPanel = new THREE.Mesh(new THREE.BoxGeometry(9.8, 2.15, 0.14), shojiMat);
    shojiPanel.position.set(0, 1.72, 3.52);
    kura.add(shojiPanel);
    for (let lx = -4.8; lx <= 4.8; lx += 0.55) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.22, 0.22), poleMat);
      slat.position.set(lx, 1.72, 3.55);
      kura.add(slat);
    }

    const norenMat = this._makeLitSignMat('#961e1a', '#fff6e3', '#e8b948', '佐野らーめん', '例幣使街道', 384, 112);
    const noren = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.78, 0.08), norenMat);
    noren.position.set(0, 2.75, 4.45);
    kura.add(noren);

    for (const wx of [-3.3, 0, 3.3]) {
      const wInner = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.32, 0.16), shojiMat);
      wInner.position.set(wx, 5.18, 3.52);
      kura.add(wInner);
      for (const sd of [-1, 1]) {
        const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.42, 0.14), kuraDarkMat);
        shutter.position.set(wx + sd * 1.02, 5.18, 3.62);
        shutter.rotation.y = sd * 0.45;
        kura.add(shutter);
      }
    }

    // Tuck udatsu firewalls cleanly beneath the curved hipped roof eaves (y = 6.55) so no corner pokes through
    for (const sx of [-6.15, 6.15]) {
      const udatsu = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.05, 7.2), plasterMat);
      udatsu.position.set(sx, 5.05, 0);
      const udatsuCap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.28, 7.5), kawaraMat);
      udatsuCap.position.set(sx, 6.14, 0);
      kura.add(udatsu, udatsuCap);
    }

    const kuraRoofGeom = createCurvedJapaneseRoofGeometry(14.4, 9.6, 2.85, 0.1, 12, 8);
    const kuraRoof = new THREE.Mesh(kuraRoofGeom, kawaraMat);
    kuraRoof.position.y = 6.55;
    kura.add(kuraRoof);
    addRafterEaves(kura, 13.4, 8.6, 6.48, poleMat, 0.85);

    const kRidge = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.42, 0.44), kawaraMat);
    kRidge.position.y = 9.48;
    kura.add(kRidge);
    for (const rx of [-3.95, 3.95]) {
      const oni = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.56), kuraDarkMat);
      oni.position.set(rx, 9.62, 0);
      kura.add(oni);
    }

    this.cityManager.addCustomBoxCollider(kx, kz, 6.4, 3.8, roadYaw);
    rg.add(kura);

    // Overhead Welcome Archway spanning Reiheishi Kaido at (-50.0, 309.3)
    const archX = -50.0;
    const archZ = 309.3;
    const archY = this.terrain.getHeightAt(archX, archZ);
    const archBannerMat = this._makeLitSignMat('#8c1d18', '#fff8e7', '#f1c24b', '佐野らーめん・歴史街道', '日光例幣使街道 県道67号', 512, 160);

    for (const side of [-1, 1]) {
      const pz = archZ + side * 5.2;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.65, 0.75), stoneBaseMat);
      plinth.position.set(archX, archY + 0.32, pz);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 5.8, 12), poleMat);
      pillar.position.set(archX, archY + 3.05, pz);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.35, 0.16), poleMat);
      brace.position.set(archX, archY + 4.35, pz - side * 0.55);
      brace.rotation.x = side * 0.72;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), goldMat);
      cap.position.set(archX, archY + 6.05, pz);
      rg.add(plinth, pillar, brace, cap);
    }
    const bannerBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.56, 10.6), archBannerMat);
    bannerBox.position.set(archX, archY + 5.05, archZ);
    const bannerRoof = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.22, 11.4), kawaraMat);
    bannerRoof.position.set(archX, archY + 5.95, archZ);
    rg.add(bannerBox, bannerRoof);

    // Festive swaying red & amber chouchin lanterns along 例幣使街道 sidewalk
    const makeChouchinTex = (bg, stripe, kanji) => {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = stripe; ctx.globalAlpha = 0.25; ctx.lineWidth = 2;
      for (let y = 10; y < 128; y += 11) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke(); }
      ctx.globalAlpha = 1.0; ctx.fillStyle = '#fff8ea';
      ctx.font = '900 28px "Noto Sans JP", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const cx of [32, 96]) {
        for (let i = 0; i < kanji.length; i++) ctx.fillText(kanji[i], cx, 46 + i * 34, 42);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
    };
    const redChouchinTex = makeChouchinTex('#c9261d', '#3e0e0c', '佐野');
    const amberChouchinTex = makeChouchinTex('#f2a230', '#5a2e0a', '拉麺');
    const redLanternMat = new THREE.MeshStandardMaterial({ map: redChouchinTex, emissiveMap: redChouchinTex, emissive: new THREE.Color('#ff5a2a'), emissiveIntensity: 0.35, roughness: 0.4 });
    const amberLanternMat = new THREE.MeshStandardMaterial({ map: amberChouchinTex, emissiveMap: amberChouchinTex, emissive: new THREE.Color('#ffab38'), emissiveIntensity: 0.35, roughness: 0.4 });
    this.emissiveMaterials.push({ mat: redLanternMat, day: 0.22, night: 1.55 });
    this.emissiveMaterials.push({ mat: amberLanternMat, day: 0.22, night: 1.65 });

    const lanternSpots = [[-57, 304.2], [-57, 313.8], [-71, 303.5], [-71, 313.1], [-86, 302.7], [-86, 312.3], [-101, 302.0], [-101, 311.6]];
    const lanternEntries = [];
    let redIdx = 0;
    let amberIdx = 0;
    lanternSpots.forEach(([lx, lz], idx) => {
      const ly = this.terrain.getHeightAt(lx, lz);
      const armDir = idx % 2 === 0 ? 1 : -1;
      const postBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.35, 8), stoneBaseMat);
      postBase.position.set(lx, ly + 0.17, lz);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.65, 8), poleMat);
      post.position.set(lx, ly + 1.85, lz);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.56), poleMat);
      arm.position.set(lx, ly + 3.55, lz + armDir * 0.24);
      rg.add(postBase, post, arm);

      const isRed = idx % 2 === 0;
      lanternEntries.push({
        x: lx,
        y: ly + 3.52,
        z: lz + armDir * 0.45,
        phase: idx * 0.9,
        isRed,
        subIdx: isRed ? redIdx++ : amberIdx++,
      });
    });

    const bulbGeom = new THREE.SphereGeometry(0.3, 12, 10);
    bulbGeom.scale(1.0, 1.32, 1.0);
    bulbGeom.translate(0, -0.45, 0);

    const topCapGeom = new THREE.CylinderGeometry(0.14, 0.17, 0.08, 10);
    topCapGeom.translate(0, -0.04, 0);
    const botCapGeom = new THREE.CylinderGeometry(0.16, 0.13, 0.08, 10);
    botCapGeom.translate(0, -0.87, 0);
    const capPairGeom = mergeGeometries([topCapGeom, botCapGeom], false);
    topCapGeom.dispose();
    botCapGeom.dispose();

    const capsMesh = new THREE.InstancedMesh(capPairGeom, kuraDarkMat, lanternEntries.length);
    capsMesh.userData.dynamic = true;
    capsMesh.frustumCulled = false;
    const redMesh = new THREE.InstancedMesh(bulbGeom, redLanternMat, redIdx);
    redMesh.userData.noShadowCast = true;
    redMesh.userData.dynamic = true;
    redMesh.frustumCulled = false;
    const amberMesh = new THREE.InstancedMesh(bulbGeom, amberLanternMat, amberIdx);
    amberMesh.userData.noShadowCast = true;
    amberMesh.userData.dynamic = true;
    amberMesh.frustumCulled = false;

    const initMat = new THREE.Matrix4();
    lanternEntries.forEach((e, i) => {
      initMat.makeTranslation(e.x, e.y, e.z);
      capsMesh.setMatrixAt(i, initMat);
      if (e.isRed) redMesh.setMatrixAt(e.subIdx, initMat);
      else amberMesh.setMatrixAt(e.subIdx, initMat);
    });
    capsMesh.instanceMatrix.needsUpdate = true;
    redMesh.instanceMatrix.needsUpdate = true;
    amberMesh.instanceMatrix.needsUpdate = true;

    rg.add(capsMesh, redMesh, amberMesh);
    this._lanternInstances = { parent: rg, capsMesh, redMesh, amberMesh, entries: lanternEntries };

    this.group.add(rg);
  }

  _buildSanoChurch() {
    // 国登録有形文化財『日本キリスト教団 佐野教会』(1934, OSM w738971601: -105.36, 573.04)
    const ch = new THREE.Group();
    ch.name = 'SanoChurchHeritage';
    const cx = -105.36;
    const cz = 573.04;
    const y0 = this.terrain.getHeightAt(cx, cz);
    ch.position.set(cx, y0, cz);
    // Align entrance northward (-Z) facing 金屋仲町通り
    const wallMat = new THREE.MeshStandardMaterial({
      map: this.texChurchClapboard,
      roughness: 0.78,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#f4efe8', roughness: 0.72 });
    const slateMat = new THREE.MeshStandardMaterial({ map: this.texKawaraDark, roughness: 0.52, side: THREE.DoubleSide });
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
        const wPane = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.1, 0.8), winMat);
        wPane.position.set(side * 3.44, 3.55, wz);
        const arch = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.72, 4), trimMat);
        arch.rotation.y = Math.PI * 0.25;
        arch.scale.set(0.26, 1.0, 1.0);
        arch.position.set(side * 3.42, 4.92, wz);
        ch.add(wFrame, wPane, arch);
      }
    }

    // Asymmetric North (-Z) entrance steeple bell tower + Christian cross spire
    const tower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 9.6, 2.6), wallMat);
    tower.position.set(-2.05, 4.9, -4.7);
    const towerBelt = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.24, 2.8), trimMat);
    towerBelt.position.set(-2.05, 6.9, -4.7);
    const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(2.15, 3.4, 4), slateMat);
    towerRoof.rotation.y = Math.PI * 0.25;
    towerRoof.position.set(-2.05, 11.35, -4.7);
    ch.add(tower, towerBelt, towerRoof);

    // Gleaming white steeple cross
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.65, 0.14), crossMat);
    crossV.position.set(-2.05, 13.6, -4.7);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.14), crossMat);
    crossH.position.set(-2.05, 13.95, -4.7);
    ch.add(crossV, crossH);

    // Entrance door & heritage plaque facing North (-Z)
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.35, 0.2), new THREE.MeshStandardMaterial({ color: '#4d352a', roughness: 0.72 }));
    door.position.set(1.0, 1.65, -4.52);
    const signMat = this._makeLitSignMat('#40312b', '#f7f3eb', '#dfb8b4', '日本キリスト教団 佐野教会', '登録有形文化財（昭和9年建築）', 384, 112);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.72, 0.12), signMat);
    sign.position.set(1.0, 3.35, -4.58);
    ch.add(door, sign);

    this.cityManager.addCustomBoxCollider(cx, cz, 3.6, 5.0);
    this.group.add(ch);
  }

  _buildSanoYakuyokeDaishiAndBussankan() {
    const tg = new THREE.Group();
    tg.name = 'SanoYakuyokeDaishiAndBussankan';

    // Photo-verified palette from pois_daishi_castle.json (lifted warm keyaki/hinoki so rafters show 3D woodwork)
    const espressoWoodMat = new THREE.MeshStandardMaterial({
      color: '#5c4636',
      roughness: 0.72,
      emissive: new THREE.Color('#160f0a'),
      emissiveIntensity: 0.35,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.45, 0.45),
    });
    const vermilionMat = new THREE.MeshStandardMaterial({
      color: '#9a1e18',
      roughness: 0.44,
      metalness: 0.08,
      normalMap: this.texBarkNor,
      normalScale: new THREE.Vector2(0.22, 0.22),
    });
    const plasterMat = new THREE.MeshStandardMaterial({
      color: '#ebe8e0',
      roughness: 0.8,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const stoneBaseMat = new THREE.MeshStandardMaterial({
      color: '#8e8c86',
      roughness: 0.86,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.58, 0.58),
      roughnessMap: this.texPaverRough,
    });
    const kawaraCharcoalMat = new THREE.MeshStandardMaterial({
      map: this.texKawaraCharcoal,
      metalness: 0.28,
      roughness: 0.46,
      side: THREE.DoubleSide,
    });
    const verdigrisMat = new THREE.MeshStandardMaterial({
      map: this.texVerdigris,
      metalness: 0.36,
      roughness: 0.52,
      side: THREE.DoubleSide,
    });
    const verdigrisSoftMat = new THREE.MeshStandardMaterial({
      map: this.texVerdigrisSoft,
      metalness: 0.32,
      roughness: 0.56,
      side: THREE.DoubleSide,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#d8b343',
      metalness: 0.9,
      roughness: 0.18,
      emissive: new THREE.Color('#6a4508'),
      emissiveIntensity: 0.14,
    });
    const bellGoldMat = new THREE.MeshStandardMaterial({
      color: '#c9a02a',
      metalness: 0.92,
      roughness: 0.16,
      emissive: new THREE.Color('#7a5206'),
      emissiveIntensity: 0.18,
    });
    const aoiMedallionTex = createAoiMonMedallionTexture(256);
    const aoiMedallionMat = this._registerAtlasMat(this.decalAtlas, aoiMedallionTex, '#2d3136', { color: '#ffffff', roughness: 0.32, metalness: 0.55 });
    const aoiMakuTex = createAoiMakuTexture(512, 128);
    const aoiMakuMat = this._registerAtlasMat(this.decalAtlas, aoiMakuTex, '#f2eee4', { color: '#ffffff', roughness: 0.72, side: THREE.FrontSide });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#d8dde2', metalness: 0.65, roughness: 0.35 });
    this.emissiveMaterials.push({ mat: goldMat, day: 0.1, night: 0.52 });
    this.emissiveMaterials.push({ mat: bellGoldMat, day: 0.12, night: 0.65 });

    // Granite ishidatami approach walkway connecting 大師通り through 山門 into central courtyard
    const path1Y = this.terrain.getHeightAt(-630.5, 560.0);
    const path1 = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.12, 54.0), stoneBaseMat);
    path1.position.set(-630.5, path1Y + 0.05, 558.0);
    path1.userData.noShadowCast = true;
    const path2 = new THREE.Mesh(new THREE.BoxGeometry(48.0, 0.12, 8.6), stoneBaseMat);
    path2.position.set(-654.0, this.terrain.getHeightAt(-654.0, 589.7) + 0.05, 589.7);
    path2.userData.noShadowCast = true;
    tg.add(path1, path2);

    // === 1. 山門 (OSM way/450070902: -630.54, 534.73, facing North onto 大師通り) ===
    const gx = -630.54;
    const gz = 534.73;
    const gy = this.terrain.getHeightAt(gx, gz);
    const sanmon = new THREE.Group();
    sanmon.position.set(gx, gy, gz);

    // Warm weathered keyaki four-pillar gate (四脚門)
    for (const px of [-4.6, -2.4, 2.4, 4.6]) {
      for (const pz of [-2.2, 2.2]) {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.34, 10), stoneBaseMat);
        pad.position.set(px, 0.17, pz);
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.33, 5.2, 14), espressoWoodMat);
        col.position.set(px, 2.75, pz);
        sanmon.add(pad, col);
      }
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.72, 5.2), espressoWoodMat);
    lintel.position.y = 5.3;
    sanmon.add(lintel);

    // Flanking wooden screen wings (outside walkable center bay)
    for (const side of [-3.5, 3.5]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.9, 3.6, 2.4), espressoWoodMat);
      wing.position.set(side, 1.9, 0);
      sanmon.add(wing);
    }

    // Heavy charcoal ribbed gable roof with 3 gilded Tokugawa Aoi-mon crest medallions
    addRafterEaves(sanmon, 12.0, 7.6, 5.55, espressoWoodMat, 0.65);
    const sanmonRoof = createGabledRoofMesh(12.6, 8.2, 2.85, kawaraCharcoalMat, espressoWoodMat);
    sanmonRoof.position.y = 5.65;
    sanmon.add(sanmonRoof);

    const sRidge = new THREE.Mesh(new THREE.BoxGeometry(13.0, 0.48, 0.52), kawaraCharcoalMat);
    sRidge.position.y = 8.58;
    const sRidgeGold = new THREE.Mesh(new THREE.BoxGeometry(13.15, 0.16, 0.56), goldMat);
    sRidgeGold.position.y = 8.84;
    sanmon.add(sRidge, sRidgeGold);

    // 3 Gilded Aoi-mon medallions along ridge / front roof fascia facing North (-Z) and South (+Z)
    for (const mx of [-3.4, 0, 3.4]) {
      for (const fz of [-0.32, 0.32]) {
        const med = new THREE.Mesh(new THREE.CircleGeometry(0.46, 20), aoiMedallionMat);
        med.position.set(mx, 8.48, fz);
        if (fz < 0) med.rotation.y = Math.PI;
        med.userData.noShadowCast = true;
        sanmon.add(med);
      }
    }

    // Flanking white-plaster / dark-timber earthen wing walls (築地塀) lining 大師通り
    for (const wx of [-12.0, 12.0]) {
      const wBase = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.05, 0.72), espressoWoodMat);
      wBase.position.set(wx, 0.52, 0);
      const wPlaster = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.9, 0.62), plasterMat);
      wPlaster.position.set(wx, 1.98, 0);
      const wCap = new THREE.Mesh(new THREE.BoxGeometry(12.0, 0.38, 1.25), kawaraCharcoalMat);
      wCap.position.set(wx, 3.1, 0);
      sanmon.add(wBase, wPlaster, wCap);
    }

    // Single crisp white vertical monument pillar (寺号標) positioned cleanly inward of BLDG 2256
    // (south of BLDG 2256 z_max=533.09, ~1.8m center clearance east of wall, clear of west 四脚門 pad & nobori)
    const pilSignTex = createVerticalSignTexture('#f2efe9', '#1e1b18', '#5c4636', ['関東の三大師', '佐野厄よけ大師', '佐野水子地蔵尊'], 160, 512);
    const pilSignMat = this._registerAtlasMat(this.decalAtlas, pilSignTex, '#f2efe9', { color: '#ffffff', roughness: 0.5 });
    const mpPlinth = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.28, 0.72), stoneBaseMat);
    mpPlinth.position.set(-5.75, 0.14, -1.15);
    const monumentPillar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.46, 0.54), plasterMat);
    monumentPillar.position.set(-5.75, 2.51, -1.15);
    const mpCap = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.14, 0.66), kawaraCharcoalMat);
    mpCap.position.set(-5.75, 4.81, -1.15);
    const mpFaceN = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 4.16), pilSignMat);
    mpFaceN.rotation.y = Math.PI;
    mpFaceN.position.set(-5.75, 2.51, -1.43);
    mpFaceN.userData.noShadowCast = true;
    const mpFaceS = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 4.16), pilSignMat);
    mpFaceS.position.set(-5.75, 2.51, -0.87);
    mpFaceS.userData.noShadowCast = true;
    sanmon.add(mpPlinth, monumentPillar, mpCap, mpFaceN, mpFaceS);

    const gatePlaqueMat = this._makeLitSignMat('#241812', '#f0c858', '#d8b343', '春日岡山 惣宗寺', '佐野厄よけ大師', 512, 140);
    for (const fz of [-2.68, 2.68]) {
      const pq = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.05, 0.16), gatePlaqueMat);
      pq.position.set(0, 5.25, fz);
      sanmon.add(pq);
    }

    // Nobori banners flanking approach (both faces read forward via back-to-back FrontSide pair)
    addNoboriFlag(tg, gx - 5.2, gy, gz - 4.4, 0, '#c62828', '#fff8eb', '#e2be4a', '厄除け大師', poleMat, this.flagMeshes, 0.3, this.noboriAtlas, this._noboriEntries);
    addNoboriFlag(tg, gx + 5.2, gy, gz - 4.4, 0, '#f7f3e8', '#1e1b18', '#c62828', '方位除祈願', poleMat, this.flagMeshes, 1.1, this.noboriAtlas, this._noboriEntries);
    tg.add(sanmon);

    // === 2. 本堂（惣宗寺） (OSM way/450070921: -684.15, 589.67, facing East +X toward courtyard) ===
    const hx = -684.15;
    const hz = 589.67;
    const hy = this.terrain.getHeightAt(hx, hz);
    const hondo = new THREE.Group();
    hondo.position.set(hx, hy, hz);
    hondo.rotation.y = Math.PI * 0.5; // Front (+Z local) faces East (+X world) toward courtyard

    const hPodium = new THREE.Mesh(new THREE.BoxGeometry(24.8, 1.9, 21.8), stoneBaseMat);
    hPodium.position.y = 0.95;
    hondo.add(hPodium);
    for (let s = 0; s < 6; s++) {
      const stp = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.32, 4.4 - s * 0.52), espressoWoodMat);
      stp.position.set(0, 0.16 + s * 0.3, 10.9 + (5 - s) * 0.22);
      hondo.add(stp);
    }

    const hWalls = new THREE.Mesh(new THREE.BoxGeometry(22.2, 7.0, 18.2), plasterMat);
    hWalls.position.y = 5.4;
    hondo.add(hWalls);
    for (let px = -9.6; px <= 9.6; px += 3.84) {
      const pCol = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 7.0, 12), espressoWoodMat);
      pCol.position.set(px, 5.4, 9.25);
      hondo.add(pCol);
    }

    // White ceremonial entry curtain (幕) printed with Tokugawa Aoi-mon crests (front+back pair)
    const makuMesh = new THREE.Mesh(new THREE.PlaneGeometry(18.8, 2.05), aoiMakuMat);
    makuMesh.position.set(0, 7.25, 9.65);
    makuMesh.userData.noShadowCast = true;
    makuMesh.userData.skipGtao = true;
    const makuMeshB = new THREE.Mesh(new THREE.PlaneGeometry(18.8, 2.05), aoiMakuMat);
    makuMeshB.rotation.y = Math.PI;
    makuMeshB.position.set(0, 7.25, 9.63);
    makuMeshB.userData.noShadowCast = true;
    makuMeshB.userData.skipGtao = true;
    hondo.add(makuMesh, makuMeshB);

    // Offering box (賽銭箱), incense burner (大香炉), & hanging bell rope
    const saisen = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.2, 1.45), espressoWoodMat);
    saisen.position.set(0, 2.5, 10.35);
    const saisenGold = new THREE.Mesh(new THREE.BoxGeometry(4.48, 0.14, 1.52), goldMat);
    saisenGold.position.set(0, 3.1, 10.35);
    const bellRope = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 3.8, 10), plasterMat);
    bellRope.position.set(0, 5.1, 10.2);
    const waniguchi = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), bellGoldMat);
    waniguchi.scale.set(1.0, 1.0, 0.55);
    waniguchi.position.set(0, 7.1, 10.2);
    const daikoro = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.65, 1.05, 14), new THREE.MeshStandardMaterial({ color: '#3b3c3d', metalness: 0.72, roughness: 0.35 }));
    daikoro.position.set(0, 0.52, 14.8);
    hondo.add(saisen, saisenGold, bellRope, waniguchi, daikoro);

    // Iconic curved karahafu (唐破風) front porch canopy with bright gold trim
    const khShape = new THREE.Shape();
    khShape.moveTo(-5.2, 0);
    khShape.quadraticCurveTo(-2.4, 0.35, 0, 2.05);
    khShape.quadraticCurveTo(2.4, 0.35, 5.2, 0);
    khShape.lineTo(5.2, -0.35);
    khShape.quadraticCurveTo(2.4, 0.0, 0, 1.65);
    khShape.quadraticCurveTo(-2.4, 0.0, -5.2, -0.35);
    khShape.closePath();
    const khRoof = new THREE.Mesh(new THREE.ExtrudeGeometry(khShape, { depth: 4.8, bevelEnabled: false }), kawaraCharcoalMat);
    khRoof.position.set(0, 8.2, 8.4);
    const khGoldTrim = new THREE.Mesh(new THREE.ExtrudeGeometry(khShape, { depth: 0.25, bevelEnabled: false }), goldMat);
    khGoldTrim.position.set(0, 8.2, 13.08);
    hondo.add(khRoof, khGoldTrim);
    for (const px of [-3.9, 3.9]) {
      const pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 6.4, 12), espressoWoodMat);
      pPost.position.set(px, 5.1, 11.4);
      hondo.add(pPost);
    }

    // Sweeping charcoal-black ribbed main hall roof with BRIGHT GOLD ridge & bargeboards
    addRafterEaves(hondo, 26.8, 22.8, 8.85, espressoWoodMat, 0.9, 0.14, 0.12);
    const mainRoofGeom = createCurvedJapaneseRoofGeometry(29.2, 25.0, 6.6, 0.56, 12, 7);
    const mainRoof = new THREE.Mesh(mainRoofGeom, kawaraCharcoalMat);
    mainRoof.position.y = 8.95;
    const ridgeBase = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.65, 0.68), kawaraCharcoalMat);
    ridgeBase.position.y = 15.65;
    const ridgeGold = new THREE.Mesh(new THREE.BoxGeometry(14.6, 0.32, 0.78), goldMat);
    ridgeGold.position.y = 16.05;
    hondo.add(mainRoof, ridgeBase, ridgeGold);

    // Bright gold hip bargeboard ribs hugging the exact concave curved hip seams
    const upVec = new THREE.Vector3(0, 1, 0);
    for (const sx of [-1, 1]) {
      const shibi = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.42, 1.25, 10), goldMat);
      shibi.position.set(sx * 7.15, 16.38, 0);
      hondo.add(shibi);
      for (const sz of [-1, 1]) {
        const segs = 5;
        for (let i = 0; i < segs; i++) {
          const v0 = i / segs;
          const v1 = (i + 1) / segs;
          const evalHip = (v) => new THREE.Vector3(
            sx * THREE.MathUtils.lerp(5.6, 14.55, v),
            8.95 + 6.6 * Math.pow(1 - v, 1.48) + 0.56 * Math.pow(v, 2.0) + 0.08,
            sz * (v * 12.45)
          );
          const p0 = evalHip(v0);
          const p1 = evalHip(v1);
          const dir = new THREE.Vector3().subVectors(p1, p0);
          const len = dir.length();
          const segMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, len + 0.14, 0.28), goldMat);
          segMesh.position.addVectors(p0, p1).multiplyScalar(0.5);
          segMesh.quaternion.setFromUnitVectors(upVec, dir.normalize());
          hondo.add(segMesh);
        }
      }
    }

    // Vertical banners ("厄除け・方位除け" & "大師おみくじ")
    addNoboriFlag(tg, hx + 13.6, hy, hz - 6.8, Math.PI * 0.5, '#c62828', '#fff8eb', '#d8b343', '厄除け祈願', poleMat, this.flagMeshes, 0.2, this.noboriAtlas, this._noboriEntries);
    addNoboriFlag(tg, hx + 13.6, hy, hz + 6.8, Math.PI * 0.5, '#1b4f8a', '#ffffff', '#e2be4a', '大師おみくじ', poleMat, this.flagMeshes, 1.6, this.noboriAtlas, this._noboriEntries);

    this.cityManager.addCustomBoxCollider(hx, hz, 12.6, 11.4);
    tg.add(hondo);

    // === 3. 金銅大梵鐘（鐘楼堂） (OSM way/450070891: -631.31, 603.24) — Vermilion belfry + 24K golden bronze bell! ===
    const bx = -631.31;
    const bz = 603.24;
    const by = this.terrain.getHeightAt(bx, bz);
    const shoro = new THREE.Group();
    shoro.position.set(bx, by, bz);

    // Stone base + white plaster lower base panels + deep vermilion-crimson belfry
    const bPlinth = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.35, 6.8), stoneBaseMat);
    bPlinth.position.y = 0.68;
    const bWhitePanel = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.35, 5.8), plasterMat);
    bWhitePanel.position.y = 1.98;
    const bTrim = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.24, 6.2), vermilionMat);
    bTrim.position.y = 2.68;
    shoro.add(bPlinth, bWhitePanel, bTrim);

    // Vermilion kouran balustrade railings (高欄)
    for (const sz of [-2.95, 2.95]) {
      const rTop = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.14, 0.16), vermilionMat);
      rTop.position.set(0, 3.45, sz);
      const rMid = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.1, 0.12), vermilionMat);
      rMid.position.set(0, 3.05, sz);
      shoro.add(rTop, rMid);
    }
    for (const sx of [-3.65, 3.65]) {
      const rTop = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 5.9), vermilionMat);
      rTop.position.set(sx, 3.45, 0);
      shoro.add(rTop);
    }

    // Deep vermilion-crimson lacquered corner columns
    for (const sx of [-2.6, 2.6]) {
      for (const sz of [-2.1, 2.1]) {
        const vCol = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 3.7, 14), vermilionMat);
        vCol.position.set(sx, 4.4, sz);
        shoro.add(vCol);
      }
    }
    const vLintel = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.45, 4.8), vermilionMat);
    vLintel.position.y = 6.2;
    shoro.add(vLintel);
    addRafterEaves(shoro, 7.6, 6.4, 6.38, plasterMat, 0.62, 0.1, 0.09);

    // Gleaming 24K golden bronze temple bell (梵鐘)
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
    goldenBell.position.y = 4.5;
    const striker = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.25, 10), espressoWoodMat);
    striker.rotation.x = Math.PI * 0.5;
    striker.position.set(0, 3.92, 1.85);
    shoro.add(goldenBell, striker);

    const bellRoof = createGabledRoofMesh(9.0, 7.6, 2.75, kawaraCharcoalMat, vermilionMat);
    bellRoof.position.y = 6.42;
    const bRidgeGold = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.24, 0.48), goldMat);
    bRidgeGold.position.y = 9.28;
    shoro.add(bellRoof, bRidgeGold);
    this.cityManager.addCustomBoxCollider(bx, bz, 4.1, 3.4);
    tg.add(shoro);

    // === 4. 佐野東照宮（唐門・社殿） (OSM way/450070936: -684.15, 555.34) — oxidized copper verdigris + vermilion/gold ===
    const tx = -684.15;
    const tz = 555.34;
    const ty = this.terrain.getHeightAt(tx, tz);
    const toshogu = new THREE.Group();
    toshogu.position.set(tx, ty, tz);

    const tBase = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.9, 14.4), stoneBaseMat);
    tBase.position.y = 0.45;
    const tBody = new THREE.Mesh(new THREE.BoxGeometry(11.6, 4.4, 12.2), vermilionMat);
    tBody.position.y = 3.1;
    const tTrim = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.42, 12.8), goldMat);
    tTrim.position.y = 5.25;
    const tRoof = new THREE.Mesh(createCurvedJapaneseRoofGeometry(15.2, 15.8, 3.65, 0.34, 10, 6), verdigrisMat);
    tRoof.position.y = 5.4;
    const tRidge = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.42, 0.5), goldMat);
    tRidge.position.y = 9.1;
    toshogu.add(tBase, tBody, tTrim, tRoof, tRidge);

    // Ornate East-facing Karamon gate trim (+X)
    const kGateRoof = new THREE.Mesh(createCurvedJapaneseRoofGeometry(3.8, 5.8, 1.35, 0.22, 8, 4), verdigrisMat);
    kGateRoof.position.set(8.2, 3.85, 0);
    for (const pz of [-2.0, 2.0]) {
      const kCol = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 3.9, 10), vermilionMat);
      kCol.position.set(8.2, 1.95, pz);
      toshogu.add(kCol);
    }
    toshogu.add(kGateRoof);
    this.cityManager.addCustomBoxCollider(tx, tz, 6.9, 7.2);
    tg.add(toshogu);

    // === 5. 水子地蔵尊堂 (way/450070889: -675.45, 616.59) & レイ明殿 (-661.52, 643.02) ===
    const mx = -675.45;
    const mz = 616.59;
    const my = this.terrain.getHeightAt(mx, mz);
    const mizuko = new THREE.Group();
    mizuko.position.set(mx, my, mz);
    const mBase = new THREE.Mesh(new THREE.BoxGeometry(28.0, 1.1, 10.6), stoneBaseMat);
    mBase.position.y = 0.55;
    const mWalls = new THREE.Mesh(new THREE.BoxGeometry(26.2, 5.2, 9.2), plasterMat);
    mWalls.position.y = 3.7;
    const mPortico = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.4, 2.2), vermilionMat);
    mPortico.position.set(0, 3.1, 5.2);
    const mRoof = new THREE.Mesh(createCurvedJapaneseRoofGeometry(30.4, 13.8, 4.2, 0.36, 12, 6), verdigrisMat);
    mRoof.position.y = 6.25;
    const mRidge = new THREE.Mesh(new THREE.BoxGeometry(19.5, 0.38, 0.45), goldMat);
    mRidge.position.y = 10.5;
    mizuko.add(mBase, mWalls, mPortico, mRoof, mRidge);
    this.cityManager.addCustomBoxCollider(mx, mz, 14.0, 5.3);
    tg.add(mizuko);

    const rx = -661.52;
    const rz = 643.02;
    const ry = this.terrain.getHeightAt(rx, rz);
    const reimei = new THREE.Group();
    reimei.position.set(rx, ry, rz);
    const rWalls = new THREE.Mesh(new THREE.BoxGeometry(23.0, 7.6, 12.6), plasterMat);
    rWalls.position.y = 3.8;
    const rRoof = new THREE.Mesh(createCurvedJapaneseRoofGeometry(25.2, 15.0, 3.4, 0.24, 10, 5), verdigrisSoftMat);
    rRoof.position.y = 7.55;
    for (const fy of [2.5, 5.6]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(23.2, 0.9, 0.22), espressoWoodMat);
      band.position.set(0, fy, -6.35);
      reimei.add(band);
    }
    reimei.add(rWalls, rRoof);
    this.cityManager.addCustomBoxCollider(rx, rz, 11.5, 6.4);
    tg.add(reimei);

    // Memorial Stupa / Pagoda (聖衆倶会楽の塔) at (-641.3, 626.9)
    const px = -641.3;
    const pz = 626.9;
    const py = this.terrain.getHeightAt(px, pz);
    const stupaBase = new THREE.Mesh(new THREE.BoxGeometry(4.0, 1.35, 4.0), stoneBaseMat);
    stupaBase.position.set(px, py + 0.67, pz);
    const stupaBody = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.45, 3.2, 12), stoneBaseMat);
    stupaBody.position.set(px, py + 2.95, pz);
    const stupaDome = new THREE.Mesh(new THREE.SphereGeometry(1.18, 12, 10), stoneBaseMat);
    stupaDome.position.set(px, py + 4.55, pz);
    const stupaSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.26, 2.9, 10), goldMat);
    stupaSpire.position.set(px, py + 6.95, pz);
    tg.add(stupaBase, stupaBody, stupaDome, stupaSpire);

    // === 6. 佐野市観光物産会館 (OSM way/450070923: -611.62, 482.28, dual South +Z & East +X storefronts!) ===
    const bkx = -611.62;
    const bkz = 482.28;
    const bky = this.terrain.getHeightAt(bkx, bkz);
    const bussan = new THREE.Group();
    bussan.position.set(bkx, bky, bkz);

    const bussanBrickMat = new THREE.MeshStandardMaterial({
      map: this.texBussanBrick,
      roughness: 0.72,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const smokedGlassMat = new THREE.MeshStandardMaterial({
      color: '#2c4150',
      emissive: new THREE.Color('#d8ecff'),
      emissiveIntensity: 0.08,
      roughness: 0.14,
      metalness: 0.45,
    });
    const displayGlassMat = new THREE.MeshStandardMaterial({
      color: '#fff2d8',
      emissive: new THREE.Color('#ffd386'),
      emissiveIntensity: 0.3,
      roughness: 0.22,
    });
    const bkFrameMat = new THREE.MeshStandardMaterial({ color: '#272c32', metalness: 0.65, roughness: 0.34 });
    const bkSteelMat = new THREE.MeshStandardMaterial({ color: '#d5dce2', metalness: 0.85, roughness: 0.24 });
    const bkConcreteMat = new THREE.MeshStandardMaterial({ color: '#c8ccd0', roughness: 0.72 });
    const bkCanopyWhiteMat = new THREE.MeshStandardMaterial({ color: '#eef0f3', roughness: 0.5 });
    const bkRoofMat = new THREE.MeshStandardMaterial({ color: '#54524d', roughness: 0.8 });
    const bkShelfRedMat = new THREE.MeshStandardMaterial({ color: '#c63d2c', roughness: 0.62 });
    const bkShelfGoldMat = new THREE.MeshStandardMaterial({ color: '#e2b24a', roughness: 0.56 });
    const bkShelfNavyMat = new THREE.MeshStandardMaterial({ color: '#275382', roughness: 0.6 });
    this.emissiveMaterials.push({ mat: smokedGlassMat, day: 0.06, night: 0.72 });
    this.emissiveMaterials.push({ mat: displayGlassMat, day: 0.28, night: 1.05 });

    const bkFasciaMat = this._makeLitSignMat('#f2f3f5', '#15181c', '#d0d3d6', '佐野市観光物産会館', '特産品・おみやげ・観光案内', 640, 140, true);
    const sanomaruTex = createSanomaruWelcomeTexture(256, 384);
    const sanomaruPanelMat = this._registerAtlasMat(this.signAtlas, sanomaruTex, '#fff6e0', { color: '#ffffff', roughness: 0.35 });

    // Ground 1F recessed structural core + exposed concrete piers (open center entrance bays on South & East)
    const bk1F = new THREE.Mesh(new THREE.BoxGeometry(26.8, 4.4, 38.4), bkConcreteMat);
    bk1F.position.y = 2.2;
    bussan.add(bk1F);

    // Upper 2F warm russet-terracotta vertical brick-tile facade (#9b6344) + roof parapet
    const bk2F = new THREE.Mesh(new THREE.BoxGeometry(27.4, 5.1, 39.2), bussanBrickMat);
    bk2F.position.y = 6.95;
    const bkRoof = new THREE.Mesh(new THREE.BoxGeometry(27.8, 0.55, 39.6), bkRoofMat);
    bkRoof.position.y = 9.7;
    bussan.add(bk2F, bkRoof);

    // Helper: add a framed smoked-glass double sliding automatic door portal facing +Z inside a local Group
    const buildEntranceDoors = (parent, width = 4.6, height = 2.95) => {
      const dg = new THREE.Group();
      // Outer dark anodized frame
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(width + 0.36, 0.22, 0.28), bkFrameMat);
      topBar.position.y = height + 0.11;
      const transom = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.72, 0.16), displayGlassMat);
      transom.position.set(0, height + 0.56, 0.02);
      const transTop = new THREE.Mesh(new THREE.BoxGeometry(width + 0.36, 0.16, 0.28), bkFrameMat);
      transTop.position.y = height + 0.98;
      dg.add(topBar, transom, transTop);
      for (const sx of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.18, height + 1.0, 0.28), bkFrameMat);
        jamb.position.set(sx * (width * 0.5 + 0.09), (height + 1.0) * 0.5, 0);
        dg.add(jamb);
      }
      // Two sliding smoked-glass door leaves + outer sidelights
      const glassBacking = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.12), smokedGlassMat);
      glassBacking.position.set(0, height * 0.5, 0);
      const centerStile = new THREE.Mesh(new THREE.BoxGeometry(0.1, height, 0.22), bkFrameMat);
      centerStile.position.set(0, height * 0.5, 0.04);
      const kickPlate = new THREE.Mesh(new THREE.BoxGeometry(width, 0.24, 0.2), bkFrameMat);
      kickPlate.position.set(0, 0.12, 0.04);
      const safetyBand = new THREE.Mesh(new THREE.BoxGeometry(width - 0.1, 0.08, 0.2), bkCanopyWhiteMat);
      safetyBand.position.set(0, 1.18, 0.06);
      dg.add(glassBacking, centerStile, kickPlate, safetyBand);
      for (const lx of [-width * 0.25, width * 0.25]) {
        const divider = new THREE.Mesh(new THREE.BoxGeometry(0.08, height, 0.2), bkFrameMat);
        divider.position.set(lx, height * 0.5, 0.04);
        dg.add(divider);
      }
      // Brushed-steel pull handles flanking center meeting stile
      for (const hx of [-0.22, 0.22]) {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.78, 0.08), bkSteelMat);
        handle.position.set(hx, 1.25, 0.13);
        dg.add(handle);
      }
      parent.add(dg);
      return dg;
    };

    // Helper: add a warm lit souvenir display window bay facing +Z
    const buildDisplayBay = (parent, width = 4.4, height = 2.85) => {
      const wg = new THREE.Group();
      const sill = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.52, 0.26), bkConcreteMat);
      sill.position.y = 0.26;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.14), displayGlassMat);
      pane.position.set(0, 0.52 + height * 0.5, 0.02);
      // Warm souvenir product shelf accent bands visible behind window glass
      const s1 = new THREE.Mesh(new THREE.BoxGeometry(width - 0.4, 0.26, 0.08), bkShelfRedMat);
      s1.position.set(0, 1.18, 0.09);
      const s2 = new THREE.Mesh(new THREE.BoxGeometry(width - 0.5, 0.24, 0.08), bkShelfGoldMat);
      s2.position.set(0, 1.88, 0.09);
      const s3 = new THREE.Mesh(new THREE.BoxGeometry(width - 0.45, 0.22, 0.08), bkShelfNavyMat);
      s3.position.set(0, 2.52, 0.09);
      // Dark aluminum window mullions
      const frameTop = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.14, 0.24), bkFrameMat);
      frameTop.position.set(0, 0.52 + height + 0.07, 0.06);
      const frameMid = new THREE.Mesh(new THREE.BoxGeometry(width + 0.14, 0.08, 0.2), bkFrameMat);
      frameMid.position.set(0, 0.52 + height * 0.5, 0.1);
      wg.add(sill, pane, s1, s2, s3, frameTop, frameMid);
      for (const mx of [-width * 0.5, 0, width * 0.5]) {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.09, height + 0.14, 0.22), bkFrameMat);
        mullion.position.set(mx, 0.52 + height * 0.5, 0.08);
        wg.add(mullion);
      }
      parent.add(wg);
      return wg;
    };

    // Helper: add a framed Sanomaru welcome panel facing +Z
    const buildSanomaruPanel = (parent, x, z, rotY = 0) => {
      const sg = new THREE.Group();
      sg.position.set(x, 0, z);
      sg.rotation.y = rotY;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.42, 2.1, 0.16), bkFrameMat);
      frame.position.y = 1.15;
      const face = new THREE.Mesh(new THREE.BoxGeometry(1.28, 1.94, 0.04), sanomaruPanelMat);
      face.position.set(0, 1.15, 0.08);
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.18, 0.42), bkConcreteMat);
      base.position.y = 0.09;
      sg.add(base, frame, face);
      parent.add(sg);
    };

    // --- SOUTH (+Z) PRIMARY STOREFRONT (facing 山門 across 大師通り) ---
    for (const cxOff of [-13.4, -8.8, -3.4, 3.4, 8.8, 13.4]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.5, 0.9), bkConcreteMat);
      col.position.set(cxOff, 2.25, 19.35);
      bussan.add(col);
    }
    const sDoors = buildEntranceDoors(bussan, 5.2, 2.95);
    sDoors.position.set(0, 0, 19.3);
    for (const bx of [-11.1, -6.1, 6.1, 11.1]) {
      const bay = buildDisplayBay(bussan, 4.2, 2.85);
      bay.position.set(bx, 0, 19.24);
    }
    buildSanomaruPanel(bussan, 3.45, 20.15, 0);

    // Crisp WHITE South entrance canopy fascia (#f2f3f5) reading '佐野市観光物産会館' in bold BLACK kanji
    const bkCanopyS = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.34, 3.8), bkCanopyWhiteMat);
    bkCanopyS.position.set(0, 4.55, 21.1);
    const bkFasciaS = new THREE.Mesh(new THREE.BoxGeometry(16.8, 1.52, 0.24), bkFasciaMat);
    bkFasciaS.position.set(0, 5.2, 23.02);
    bussan.add(bkCanopyS, bkFasciaS);

    // --- EAST (+X) SECONDARY STOREFRONT (centered at z = -2.0, clear north of 大師庵) ---
    for (const czOff of [-18.9, -11.6, -5.6, 1.6, 8.6, 18.9]) {
      const colE = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.5, 0.9), bkConcreteMat);
      colE.position.set(13.55, 2.25, czOff);
      bussan.add(colE);
    }
    const eDoors = buildEntranceDoors(bussan, 5.4, 2.95);
    eDoors.rotation.y = Math.PI * 0.5;
    eDoors.position.set(13.5, 0, -2.0);
    for (const [bz, bw] of [[-15.2, 5.4], [-8.6, 4.6], [5.1, 5.4]]) {
      const bayE = buildDisplayBay(bussan, bw, 2.85);
      bayE.rotation.y = Math.PI * 0.5;
      bayE.position.set(13.44, 0, bz);
    }
    // Warm smoked-glass bay behind south-east corner facing +X (clear alley alongside 大師庵)
    const eSouthGlass = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.85, 8.6), smokedGlassMat);
    eSouthGlass.position.set(13.44, 1.95, 13.75);
    bussan.add(eSouthGlass);
    buildSanomaruPanel(bussan, 14.3, -5.45, Math.PI * 0.5);

    // Crisp WHITE East entrance canopy fascia (projects 1.85m, leaving ~1.17m alley clearance to 大師庵 at x=-595)
    const bkCanopyE = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.34, 14.8), bkCanopyWhiteMat);
    bkCanopyE.position.set(14.52, 4.55, -2.0);
    const bkFasciaE = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.48, 13.8), bkFasciaMat);
    bkFasciaE.position.set(15.46, 5.18, -2.0);
    bussan.add(bkCanopyE, bkFasciaE);

    // Framed 2F aluminum ribbon windows on South (+Z), East (+X), and West (-X) faces
    const bkRibWinS = new THREE.Mesh(new THREE.BoxGeometry(23.8, 1.55, 0.25), smokedGlassMat);
    bkRibWinS.position.set(0, 7.15, 19.62);
    const bkRibFrameS = new THREE.Mesh(new THREE.BoxGeometry(24.1, 1.76, 0.16), bkFrameMat);
    bkRibFrameS.position.set(0, 7.15, 19.58);
    const bkRibWinE = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.55, 30.0), smokedGlassMat);
    bkRibWinE.position.set(13.72, 7.15, -1.0);
    const bkRibFrameE = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.76, 30.3), bkFrameMat);
    bkRibFrameE.position.set(13.68, 7.15, -1.0);
    const bkRibWinW = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.55, 30.0), smokedGlassMat);
    bkRibWinW.position.set(-13.72, 7.15, 0);
    const bkRibFrameW = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.76, 30.3), bkFrameMat);
    bkRibFrameW.position.set(-13.68, 7.15, 0);
    bussan.add(bkRibFrameS, bkRibWinS, bkRibFrameE, bkRibWinE, bkRibFrameW, bkRibWinW);

    // Vibrant nobori flags out front on the south plaza (flanking entrance doors & Sanomaru panel cleanly)
    addNoboriFlag(tg, bkx - 8.5, bky, bkz + 21.8, 0, '#c62828', '#ffffff', '#f4c030', '佐野らーめん', poleMat, this.flagMeshes, 0.5, this.noboriAtlas, this._noboriEntries);
    addNoboriFlag(tg, bkx - 6.0, bky, bkz + 21.8, 0, '#d96b1f', '#ffffff', '#fff2c2', 'いもフライ', poleMat, this.flagMeshes, 1.3, this.noboriAtlas, this._noboriEntries);
    addNoboriFlag(tg, bkx + 6.5, bky, bkz + 21.8, 0, '#1d5d9b', '#ffffff', '#b8dcff', 'おみやげ', poleMat, this.flagMeshes, 2.2, this.noboriAtlas, this._noboriEntries);

    this.cityManager.addCustomBoxCollider(bkx, bkz, 13.7, 19.6);
    tg.add(bussan);

    // Kasuga-doro Stone Lanterns (石灯籠) lining the approach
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
    const sageRoofMat = new THREE.MeshStandardMaterial({
      color: '#6c877c',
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
    const kinenWallMat = new THREE.MeshStandardMaterial({
      color: '#bfb8aa',
      roughness: 0.74,
      normalMap: this.texFacadeNor,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const latticeMat = new THREE.MeshStandardMaterial({ map: this.texLattice, roughness: 0.65 });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: '#8f723b', metalness: 0.75, roughness: 0.28 });
    const darkIronMat = new THREE.MeshStandardMaterial({ color: '#272a2e', metalness: 0.55, roughness: 0.42 });
    const stoneMat = new THREE.MeshStandardMaterial({
      color: '#7c7b74',
      roughness: 0.9,
      normalMap: this.texPaverNor,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: this.texPaverRough,
    });
    const earthMat = new THREE.MeshStandardMaterial({
      color: '#5a503f',
      roughness: 0.94,
      normalMap: this.texGrassNor,
      normalScale: new THREE.Vector2(0.65, 0.65),
    });
    const azaleaMat = new THREE.MeshStandardMaterial({ color: '#d63e7c', roughness: 0.85 });
    const lampGlowMat = new THREE.MeshStandardMaterial({
      color: '#fff6de',
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 0.15,
      roughness: 0.22,
    });
    this.emissiveMaterials.push({ mat: lampGlowMat, day: 0.1, night: 1.55 });

    // === 1. 万葉の里・城山記念館 (OSM centroid: -4.68, -186.37) ===
    const kmx = -4.68;
    const kmz = -186.37;
    const kmy = this.terrain.getHeightAt(kmx, kmz);
    const kinen = new THREE.Group();
    kinen.position.set(kmx, kmy, kmz);
    kinen.rotation.y = 0.188; // Matches actual 10.8 deg park alignment

    const kPlinth = new THREE.Mesh(new THREE.BoxGeometry(24.8, 0.62, 34.0), stoneMat);
    kPlinth.position.y = 0.31;
    const kBody = new THREE.Mesh(new THREE.BoxGeometry(23.2, 4.4, 29.0), kinenWallMat);
    kBody.position.y = 2.8;
    kinen.add(kPlinth, kBody);

    // 4 rough-aggregate cylindrical stone columns supporting deep porch overhang (ピロティ) facing South/West
    for (const cxOff of [-8.4, -2.8, 2.8, 8.4]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 4.5, 14), stoneMat);
      col.position.set(cxOff, 2.75, 15.8);
      kinen.add(col);
    }
    const kSoffit = new THREE.Mesh(new THREE.BoxGeometry(23.8, 0.28, 3.8), new THREE.MeshStandardMaterial({ color: '#ece7dc', roughness: 0.78 }));
    kSoffit.position.set(0, 4.95, 15.2);
    const kGlass = new THREE.Mesh(new THREE.BoxGeometry(11.6, 2.85, 0.26), new THREE.MeshStandardMaterial({ color: '#2e414c', roughness: 0.2, metalness: 0.48 }));
    kGlass.position.set(0, 2.1, 14.55);
    kinen.add(kSoffit, kGlass);

    // Patina verdigris copper-green horizontal gable roof (#3d6958) + white latticework pediment (格子)
    const kRoof = createGabledRoofMesh(35.0, 25.6, 3.65, kinenRoofMat, kinenWallMat);
    kRoof.rotation.y = Math.PI * 0.5;
    kRoof.position.y = 5.0;
    kinen.add(kRoof);

    // Centered front latticework pediment gable facing +Z (south entrance)
    const pedShape = new THREE.Shape();
    pedShape.moveTo(-6.2, 0);
    pedShape.lineTo(0, 2.65);
    pedShape.lineTo(6.2, 0);
    pedShape.closePath();
    const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(pedShape, { depth: 0.35, bevelEnabled: false }), latticeMat);
    ped.position.set(0, 5.05, 17.58);
    kinen.add(ped);

    // Low stone name plinth + magenta azalea shrubs out front
    const kSignMat = this._makeLitSignMat('#8c7a69', '#faf7f0', '#d9d2c4', '万葉の里・城山記念館', '佐野城跡 三の丸・二の丸', 384, 112);
    const kSign = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.88, 0.45), kSignMat);
    kSign.position.set(-7.5, 1.05, 17.6);
    kinen.add(kSign);
    for (const ax of [-10.5, -5.2, 5.4, 9.8]) {
      const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), azaleaMat);
      bush.scale.set(1.4, 0.65, 1.1);
      bush.position.set(ax, 0.68, 17.2);
      kinen.add(bush);
    }
    this.cityManager.addCustomBoxCollider(kmx, kmz, 12.2, 16.0, 0.188);
    pg.add(kinen);

    // === 2. 本丸・二の丸間の堀切と木橋 (Dry Moat Horikiri & Timber Footbridge at 9.78, -269.86) ===
    const mxB = 9.78;
    const mzB = -269.86;
    const myB = this.terrain.getHeightAt(mxB, mzB);
    const moat = new THREE.Group();
    moat.position.set(mxB, myB, mzB);

    // Sloped earthen V-shaped dry moat banks (土塁) flanking the timber bridge
    for (const sz of [-4.2, 4.2]) {
      const bank = new THREE.Mesh(new THREE.BoxGeometry(20.0, 1.85, 3.2), earthMat);
      bank.position.set(0, -0.55, sz);
      bank.rotation.x = sz > 0 ? -0.35 : 0.35;
      moat.add(bank);
    }
    // Timber pedestrian footbridge crossing north-south over the dry moat
    for (let i = 0; i < 16; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 0.48), woodMat);
      plank.position.set(0, 0.32, -4.4 + i * 0.58);
      moat.add(plank);
    }
    for (const sx of [-1.32, 1.32]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 9.6), woodMat);
      rail.position.set(sx, 1.32, 0);
      moat.add(rail);
      for (const pz of [-4.2, -1.4, 1.4, 4.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.15, 0.12), woodMat);
        post.position.set(sx, 0.82, pz);
        moat.add(post);
      }
    }
    const horikiriSign = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.72, 0.12), this._makeLitSignMat('#382c22', '#f7f3e8', '#c8a962', '堀切（空堀）・土塁', '佐野城跡', 256, 112));
    horikiriSign.position.set(2.4, 1.1, -4.2);
    moat.add(horikiriSign);
    pg.add(moat);

    // === 3. Battered castle-ruin stone wall (石垣) accents flanking the summit rim ===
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

    // === 4. Helper for Hexagonal Sage-Green Observation Gazebos ===
    const addGazebo = (gx, gz, radius = 3.15, labelText = null) => {
      const gy = this.terrain.getHeightAt(gx, gz);
      const gBaseLow = new THREE.Mesh(new THREE.CylinderGeometry(radius + 1.35, radius + 1.6, 0.34, 8), stoneMat);
      gBaseLow.position.set(gx, gy + 0.14, gz);
      const gBaseTop = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.9, radius + 1.05, 0.24, 8), stoneMat);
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
        const sign = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.65, 0.12), this._makeLitSignMat('#3a2d21', '#f7f4ea', '#c8a962', labelText, 'SHIROYAMA PARK', 320, 96));
        sign.position.set(gx + radius + 1.2, gy + 1.25, gz + radius * 0.5);
        pg.add(sign);
      }
    };

    // Honmaru scenic gazebo & real Kitademaru Observation Gazebo (北出丸 展望あずまや: 38.86, -449.25)
    addGazebo(-14.0, -292.0, 3.15, null);
    addGazebo(38.86, -449.25, 4.4, '北出丸 展望あずまや');

    // Classic Park Lamps
    for (const [lx, lz] of [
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

    // Crisp Park Monument Sign ("史跡 佐野城跡 城山公園") at (4.5, -281)
    const mx = 4.5;
    const mz = -281.0;
    const my = this.terrain.getHeightAt(mx, mz);
    const mPlinth = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.36, 0.72), stoneMat);
    mPlinth.position.set(mx, my + 0.18, mz);
    const signFrame = new THREE.Mesh(new THREE.BoxGeometry(3.96, 1.48, 0.28), woodMat);
    signFrame.position.set(mx, my + 1.5, mz);
    const signMat = this._makeLitSignMat('#243b2d', '#f7f4ea', '#c8a962', '史跡 佐野城跡  城山公園', 'SHIROYAMA PARK', 512, 160);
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
}
