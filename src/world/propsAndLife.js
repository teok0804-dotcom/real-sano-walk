import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SANO_SPECIES_IDS, buildSanoBotanicalsBatch } from './sanoBotanicals.js';
import { createSanoYukaCrowd } from '../engine/yukaCrowd.js';

const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpDeltaQ = new THREE.Quaternion();
const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpUp = new THREE.Vector3(0, 1, 0);

// Deterministic PRNG for procedural botanical leaves, textures, and street variation
function makeRng(seed = 12345) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function prepForMerge(
  geom,
  { withUV = true, withColor = false, colorHex = null, withLensId = false, lensId = 0 } = {},
) {
  const g = geom.index ? geom.toNonIndexed() : geom.clone();
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  const count = g.attributes.position.count;
  if (withUV) {
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
  } else if (g.attributes.uv) {
    g.deleteAttribute('uv');
  }
  if (withColor) {
    if (!g.attributes.color) {
      const c = new THREE.Color(colorHex || '#ffffff');
      const arr = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        arr[i * 3] = c.r;
        arr[i * 3 + 1] = c.g;
        arr[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
  } else if (g.attributes.color) {
    g.deleteAttribute('color');
  }
  if (withLensId) {
    const arr = new Float32Array(count);
    arr.fill(lensId);
    g.setAttribute('aLensId', new THREE.BufferAttribute(arr, 1));
  } else if (g.attributes.aLensId) {
    g.deleteAttribute('aLensId');
  }
  for (const attr of Object.keys(g.attributes)) {
    if (
      attr !== 'position' &&
      attr !== 'normal' &&
      !(withUV && attr === 'uv') &&
      !(withColor && attr === 'color') &&
      !(withLensId && attr === 'aLensId')
    ) {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

function remapGeometryUV(geom, u0, v0, u1, v1) {
  const uv = geom.attributes.uv;
  if (!uv) return geom;
  const du = u1 - u0;
  const dv = v1 - v0;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * du, v0 + uv.getY(i) * dv);
  }
  uv.needsUpdate = true;
  return geom;
}

function createColoredGeomClone(geom, colorHex, matrix = null) {
  const g = prepForMerge(geom, { withUV: false, withColor: true, colorHex });
  if (matrix) g.applyMatrix4(matrix);
  return g;
}

// ============================================================================
// Procedural High-Resolution Botanical & Japanese Street Canvas Textures
// ============================================================================

/**
 * Generates a crisp 512x512 alpha-cutout botanical branch-sprig texture.
 * species: 'zelkova' (ケヤキ), 'sakura' (桜), 'conifer' (松・イチョウ/杉)
 */
function createBotanicalLeafTexture(species = 'zelkova', seed = 409) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const rand = makeRng(seed);

  // Subtle woody twig skeleton branching from lower center upward
  const drawTwig = (x0, y0, ang, len, width, depth) => {
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    const cx = (x0 + x1) * 0.5 + (rand() - 0.5) * len * 0.22;
    const cy = (y0 + y1) * 0.5 + (rand() - 0.5) * len * 0.14;
    ctx.strokeStyle = depth > 1 ? '#3c3127' : '#4a3d30';
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();

    if (depth > 0) {
      const subCount = depth === 2 ? 4 : 2;
      for (let i = 0; i < subCount; i++) {
        const t = 0.28 + (i / subCount) * 0.65 + (rand() - 0.5) * 0.08;
        const bx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
        const by = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1;
        const side = i % 2 === 0 ? -1 : 1;
        const spread = side * (0.42 + rand() * 0.36);
        drawTwig(bx, by, ang + spread, len * (0.5 + rand() * 0.18), width * 0.58, depth - 1);
      }
    }
    return { x1, y1 };
  };

  drawTwig(256, 488, -Math.PI * 0.5 + (rand() - 0.5) * 0.1, 355, 7.5, 2);
  drawTwig(256, 430, -Math.PI * 0.5 - 0.68, 200, 5.0, 1);
  drawTwig(256, 422, -Math.PI * 0.5 + 0.66, 205, 5.0, 1);

  // Natural deep urban olive / forest / sunlit-moss greens (never cartoon neon green)
  const palettes = {
    zelkova: [
      '#28361c',
      '#314222',
      '#3a4e28',
      '#44592f',
      '#4f6435',
      '#5a6f3a',
      '#657a40',
      '#384723',
      '#6e8047',
    ],
    sakura: ['#2c3c22', '#364829', '#415530', '#4c6036', '#586b3d', '#637544', '#465732', '#6f7f4b'],
    conifer: ['#1c2918', '#24341e', '#2c3e24', '#344929', '#3c532e', '#465c34', '#273820', '#50643a'],
  };
  const pal = palettes[species] || palettes.zelkova;

  const drawSerratedLeaf = (cx, cy, ang, len, wid, col, shadeMod) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);

    const teeth = species === 'sakura' ? 6 : 7;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 1; i <= teeth; i++) {
      const t = i / (teeth + 1);
      const env = Math.sin(t * Math.PI) * (1.0 - t * 0.16);
      const rOut = wid * env * 1.06;
      const rIn = wid * env * 0.8;
      ctx.lineTo(len * (t - 0.045), -rOut);
      ctx.lineTo(len * (t + 0.015), -rIn);
    }
    ctx.lineTo(len, 0);
    for (let i = teeth; i >= 1; i--) {
      const t = i / (teeth + 1);
      const env = Math.sin(t * Math.PI) * (1.0 - t * 0.16);
      const rOut = wid * env * 1.06;
      const rIn = wid * env * 0.8;
      ctx.lineTo(len * (t + 0.015), rIn);
      ctx.lineTo(len * (t - 0.045), rOut);
    }
    ctx.closePath();

    ctx.fillStyle = col;
    ctx.fill();

    // Soft longitudinal shading across blade (darker base/underside, slightly sunlit edge)
    const grad = ctx.createLinearGradient(0, -wid, len, wid);
    grad.addColorStop(0.0, 'rgba(18, 26, 12, 0.28)');
    grad.addColorStop(0.55, `rgba(185, 200, 125, ${0.06 + shadeMod * 0.1})`);
    grad.addColorStop(1.0, 'rgba(205, 215, 145, 0.14)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Crisp central midrib & faint lateral veins
    ctx.strokeStyle = 'rgba(160, 178, 108, 0.32)';
    ctx.lineWidth = Math.max(0.8, wid * 0.08);
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.lineTo(len * 0.88, 0);
    ctx.stroke();

    ctx.restore();
  };

  const drawConiferSprig = (cx, cy, ang, len, wid, col) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.strokeStyle = col;
    ctx.lineCap = 'round';
    const needles = 11;
    for (let i = 0; i < needles; i++) {
      const f = i / (needles - 1) - 0.5;
      const nAng = f * 1.35;
      const nLen = len * (0.65 + (1 - Math.abs(f * 1.6)) * 0.45);
      ctx.lineWidth = Math.max(2.2, wid * 0.18);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(nAng) * nLen, Math.sin(nAng) * nLen);
      ctx.stroke();
    }
    ctx.restore();
  };

  // Layer 185 leaves in 3 depth passes (dark core -> mid -> sunlit outer tips)
  const leafCount = species === 'conifer' ? 175 : 195;
  for (let i = 0; i < leafCount; i++) {
    const pass = i / leafCount; // 0 = inner/darker, 1 = outer/sunlit
    const rr = (0.14 + Math.pow(rand(), 0.72) * 0.86) * 208;
    const theta = rand() * Math.PI * 2;
    const x = 256 + Math.cos(theta) * rr * (0.96 + rand() * 0.08);
    const y = 256 + Math.sin(theta) * rr * (0.94 + rand() * 0.08) - 8;
    if (x < 28 || x > size - 28 || y < 22 || y > size - 28) continue;

    // Orient leaves organically outward along branch spray
    const outAng = Math.atan2(y - 310, x - 256) + (rand() - 0.5) * 1.15;
    const palIdx = Math.min(
      pal.length - 1,
      Math.max(0, Math.floor(pass * (pal.length - 1) + (rand() - 0.35) * 2.2)),
    );
    const col = pal[palIdx];

    if (species === 'conifer') {
      drawConiferSprig(x, y, outAng, 30 + rand() * 24, 10 + rand() * 5, col);
    } else {
      const len = species === 'zelkova' ? 32 + rand() * 26 : 36 + rand() * 26;
      const wid = species === 'zelkova' ? 11 + rand() * 7.5 : 14 + rand() * 8.5;
      drawSerratedLeaf(x, y, outAng, len, wid, col, pass);
    }
  }

  // Softly trim extreme border pixels so alphaTest cards never clip on quad edges
  ctx.globalCompositeOperation = 'destination-in';
  const edgeMask = ctx.createRadialGradient(256, 256, 175, 256, 256, 250);
  edgeMask.addColorStop(0.0, 'rgba(255,255,255,1)');
  edgeMask.addColorStop(0.82, 'rgba(255,255,255,1)');
  edgeMask.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = edgeMask;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates a slotted Japanese cast-iron sidewalk tree grate texture (街路樹グレーチング).
 */
function createTreeGrateTexture() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);

  // Dark weathered cast-iron base plate
  ctx.fillStyle = '#2d3136';
  ctx.fillRect(0, 0, s, s);

  // Outer frame border & split-seam
  ctx.strokeStyle = '#3d4248';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, s - 10, s - 10);
  ctx.fillStyle = '#1b1d20';
  ctx.fillRect(0, s * 0.5 - 2, s, 4);

  // Crisp drainage slots (alpha cutout so dark mulch bed shows through cleanly)
  ctx.globalCompositeOperation = 'destination-out';
  // Radial/parallel iron grid slots
  for (let i = 0; i < 11; i++) {
    const pos = 22 + i * 20;
    for (let j = 0; j < 2; j++) {
      const y0 = j === 0 ? 18 : 136;
      ctx.fillRect(pos, y0, 9, 100);
    }
  }
  // Center trunk aperture hole
  ctx.beginPath();
  ctx.arc(s * 0.5, s * 0.5, 42, 0, Math.PI * 2);
  ctx.fill();

  // Subtle metallic wear highlight along top iron ribs
  ctx.globalCompositeOperation = 'source-atop';
  ctx.strokeStyle = 'rgba(130, 140, 150, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(s * 0.5, s * 0.5, 48, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates crisp Japanese blue-and-white intersection name plate CanvasTexture (交差点名標示板).
 */
function createIntersectionPlateTexture(jpName, enName = '') {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Authentic MLIT white background + bold blue border + blue Japanese lettering
  ctx.fillStyle = '#f4f7fa';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#0b468c';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#0b468c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontSize = jpName.length >= 6 ? 48 : 56;
  ctx.font = `bold ${fontSize}px "Noto Sans JP", "Hiragino Kaku Gothic ProN", sans-serif`;
  ctx.fillText(jpName, w * 0.5, enName ? h * 0.42 : h * 0.52);

  if (enName) {
    ctx.font = 'bold 22px "Noto Sans JP", sans-serif';
    ctx.fillText(enName, w * 0.5, h * 0.78);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates authentic Japanese blue highway direction sign (青看・道路案内標識).
 */
function createBlueDirectionSignTexture(cfg) {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // MLIT reflective blue
  ctx.fillStyle = '#0b468c';
  ctx.fillRect(0, 0, w, h);

  // Rounded crisp white inset border
  ctx.strokeStyle = '#f4f7fc';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(10, 10, w - 20, h - 20, 16);
  ctx.stroke();

  // White routing arrow lines
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Main trunk straight arrow
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h - 26);
  ctx.lineTo(w * 0.5, 86);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 62);
  ctx.lineTo(w * 0.5 - 20, 92);
  ctx.lineTo(w * 0.5 + 20, 92);
  ctx.closePath();
  ctx.fill();

  // Left & Right cross arrows
  if (cfg.left) {
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 168);
    ctx.lineTo(132, 168);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(106, 168);
    ctx.lineTo(136, 150);
    ctx.lineTo(136, 186);
    ctx.closePath();
    ctx.fill();
  }
  if (cfg.right) {
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 168);
    ctx.lineTo(w - 132, 168);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w - 106, 168);
    ctx.lineTo(w - 136, 150);
    ctx.lineTo(w - 136, 186);
    ctx.closePath();
    ctx.fill();
  }

  // Japanese labels
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  if (cfg.ahead) {
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px "Noto Sans JP", sans-serif';
    ctx.fillText(cfg.ahead, w * 0.5, 42);
  }
  if (cfg.left) {
    ctx.textAlign = 'left';
    ctx.font = 'bold 26px "Noto Sans JP", sans-serif';
    ctx.fillText(cfg.left, 28, 128);
  }
  if (cfg.right) {
    ctx.textAlign = 'right';
    ctx.font = 'bold 26px "Noto Sans JP", sans-serif';
    ctx.fillText(cfg.right, w - 28, 128);
  }

  // Prefectural route hexagon / national route shield badge
  const drawShield = (x, y, label, isNational = false) => {
    ctx.save();
    ctx.translate(x, y);
    if (isNational) {
      ctx.fillStyle = '#0b468c';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -20);
      ctx.lineTo(22, -6);
      ctx.lineTo(15, 20);
      ctx.lineTo(-15, 20);
      ctx.lineTo(-22, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = '#0b468c';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -20);
      ctx.lineTo(21, -8);
      ctx.lineTo(21, 8);
      ctx.lineTo(0, 20);
      ctx.lineTo(-21, 8);
      ctx.lineTo(-21, -8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(label, 0, 1);
    ctx.restore();
  };

  if (cfg.shieldLeft) drawShield(64, 210, cfg.shieldLeft, cfg.shieldLeft === '50');
  if (cfg.shieldCenter) drawShield(w * 0.5 + 48, 216, cfg.shieldCenter, cfg.shieldCenter === '50');
  if (cfg.shieldRight) drawShield(w - 64, 210, cfg.shieldRight, cfg.shieldRight === '50');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates pedestrian signal silhouette texture (walking green / standing red).
 */
function createPedSignalTexture(isGo) {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0d1012';
  ctx.fillRect(0, 0, s, s);
  ctx.fillStyle = isGo ? '#20f095' : '#ff3b30';
  if (isGo) {
    // Simple crisp walking figure
    ctx.beginPath();
    ctx.arc(64, 28, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#20f095';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(64, 44);
    ctx.lineTo(58, 76);
    ctx.lineTo(40, 108);
    ctx.moveTo(58, 76);
    ctx.lineTo(84, 108);
    ctx.moveTo(62, 52);
    ctx.lineTo(38, 74);
    ctx.moveTo(62, 52);
    ctx.lineTo(90, 68);
    ctx.stroke();
  } else {
    // Standing figure
    ctx.beginPath();
    ctx.arc(64, 28, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(52, 46, 24, 38);
    ctx.fillRect(52, 84, 9, 28);
    ctx.fillRect(67, 84, 9, 28);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates backlit Japanese vending machine beverage display window (自動販売機).
 */
function createVendingDisplayTexture(theme = 'white') {
  const w = 256;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Crisp bright backlit inner display backing
  ctx.fillStyle = theme === 'blue' ? '#edf4fb' : theme === 'red' ? '#fbf0ee' : '#f4f6f7';
  ctx.fillRect(0, 0, w, h);

  const canColors = [
    ['#d92d20', '#184e77', '#2b9348', '#f5f5f5', '#f2b705', '#1d3557', '#6c757d'],
    ['#2a9d8f', '#e9c46a', '#264653', '#e76f51', '#3a86ff', '#d62828', '#e5e5e5'],
    ['#4a7c59', '#d4a373', '#0077b6', '#8d99ae', '#c1121f', '#ffb703', '#f8f9fa'],
  ];

  // 3 shelves of crisp drink cans & PET bottles with hot/cold strips & price labels
  for (let row = 0; row < 3; row++) {
    const shelfY = 26 + row * 94;
    // Shelf metal rail
    ctx.fillStyle = '#c5ccd4';
    ctx.fillRect(8, shelfY + 62, w - 16, 18);

    // Hot (red) / Cold (blue) indicator bar
    const cols = canColors[row % canColors.length];
    for (let i = 0; i < 7; i++) {
      const cx = 16 + i * 32;
      const isHot = row === 2 && i < 3;
      const isTall = row < 2 && i % 2 === 0;
      const ch = isTall ? 52 : 38;
      const cy = shelfY + 60 - ch;

      // Bottle/can silhouette
      ctx.fillStyle = cols[i];
      ctx.beginPath();
      ctx.roundRect(cx, cy, 23, ch, isTall ? 5 : 3);
      ctx.fill();
      if (isTall) {
        ctx.fillStyle = '#d9dfe6';
        ctx.fillRect(cx + 6, cy - 5, 11, 6);
      }
      // Label highlight stripe
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.fillRect(cx + 2, cy + ch * 0.34, 19, ch * 0.28);

      // Cold/Hot tag strip
      ctx.fillStyle = isHot ? '#d92626' : '#1a66cc';
      ctx.fillRect(cx + 1, shelfY + 65, 21, 5);
      // Price bar
      ctx.fillStyle = '#222830';
      ctx.fillRect(cx + 4, shelfY + 72, 15, 4);
    }
  }

  // Subtle horizontal divider & bottom advertising panel
  ctx.fillStyle = theme === 'red' ? '#b82025' : theme === 'blue' ? '#164a8a' : '#2d4f3d';
  ctx.fillRect(10, 316, w - 20, 56);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    theme === 'red' ? 'COLD / HOT' : theme === 'blue' ? 'DRINK 130円〜' : '天然水・お茶',
    w * 0.5,
    344,
  );

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates iconic red Japanese post box front graphic (〒).
 */
function createPostBoxTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c82820';
  ctx.fillRect(0, 0, s, s);
  ctx.fillStyle = '#f8f8f8';
  ctx.font = 'bold 58px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('〒', s * 0.5, s * 0.54);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates cast-iron municipal manhole cover texture.
 */
function createManholeTexture() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);

  const cx = s * 0.5;
  const cy = s * 0.5;
  // Base cast iron disc
  ctx.fillStyle = '#3b3e42';
  ctx.beginPath();
  ctx.arc(cx, cy, 120, 0, Math.PI * 2);
  ctx.fill();

  // Outer rim ring
  ctx.strokeStyle = '#53585e';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, 114, 0, Math.PI * 2);
  ctx.stroke();

  // Classic Japanese geometric concentric tread rings
  ctx.strokeStyle = '#25282c';
  ctx.lineWidth = 4;
  for (const r of [94, 72, 48, 24]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = '#4d5258';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30);
    ctx.lineTo(cx + Math.cos(a) * 108, cy + Math.sin(a) * 108);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates rectangular slotted gutter storm drain grate texture.
 */
function createGutterGrateTexture() {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#50565d';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#181a1d';
  for (let y = 14; y < h - 14; y += 22) {
    ctx.fillRect(14, y, w - 28, 12);
  }
  ctx.fillStyle = '#686f77';
  ctx.fillRect(w * 0.5 - 4, 8, 8, h - 16);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates diagonal yellow/black guy-wire guard stripe texture (支線ガード).
 */
function createHazardStripeTexture() {
  const w = 64;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e5b81a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1d1e20';
  for (let y = -64; y < h + 64; y += 44) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y + 24);
    ctx.lineTo(w, y + 44);
    ctx.lineTo(0, y + 20);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Generates crisp Japanese license plate CanvasTexture ('white' | 'yellow' | 'green').
 */
function createLicensePlateTexture(kind = 'white') {
  const w = 128;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const bg = kind === 'yellow' ? '#e8bd1f' : kind === 'green' ? '#175933' : '#f2f4ef';
  const fg = kind === 'green' ? '#f4f6f0' : kind === 'yellow' ? '#181a18' : '#185430';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 16px "Noto Sans JP", sans-serif';
  ctx.fillText('とちぎ 500', w * 0.5, 19);
  ctx.font = 'bold 28px monospace';
  const num = kind === 'green' ? '24-08' : kind === 'yellow' ? '37-14' : '48-21';
  ctx.fillText(num, w * 0.5, 44);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates soft dark under-car contact shadow quad texture.
 */
function createContactShadowTexture() {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 14, w * 0.5, h * 0.5, 62);
  grad.addColorStop(0.0, 'rgba(10, 12, 16, 0.72)');
  grad.addColorStop(0.55, 'rgba(10, 12, 16, 0.42)');
  grad.addColorStop(1.0, 'rgba(10, 12, 16, 0.0)');
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(1.0, 1.92);
  ctx.translate(-w * 0.5, -h * 0.5);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeadlightBeamTexture() {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, 'rgba(255, 240, 198, 0.72)');
  grad.addColorStop(0.28, 'rgba(255, 232, 178, 0.36)');
  grad.addColorStop(0.68, 'rgba(255, 224, 160, 0.10)');
  grad.addColorStop(1.0, 'rgba(255, 220, 150, 0.0)');
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(w * 0.42, 0);
  ctx.lineTo(w * 0.58, 0);
  ctx.lineTo(w * 0.98, h);
  ctx.lineTo(w * 0.02, h);
  ctx.closePath();
  ctx.fill();

  ctx.globalCompositeOperation = 'destination-in';
  const sideGrad = ctx.createLinearGradient(0, 0, w, 0);
  sideGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
  sideGrad.addColorStop(0.22, 'rgba(255,255,255,0.85)');
  sideGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
  sideGrad.addColorStop(0.78, 'rgba(255,255,255,0.85)');
  sideGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates glowing Japanese taxi rooftop lantern texture (タクシー).
 */
function createTaxiLanternTexture() {
  const w = 128;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffdf6b';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#1c1f24';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  ctx.fillStyle = '#16191e';
  ctx.font = 'bold 28px "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('タクシー', w * 0.5, h * 0.54);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Helper to pack multiple CanvasTextures into one shared atlas CanvasTexture.
 * Returns { texture, getTileUV(index) } where UV coordinates inset slightly to prevent bleeding.
 */
function packCanvasAtlas(textures, cols, rows, tileW, tileH, { flipY = true, anisotropy = 4 } = {}) {
  const W = cols * tileW;
  const H = rows * tileH;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  textures.forEach((t, i) => {
    if (!t) return;
    const col = i % cols;
    const row = Math.floor(i / cols);
    if (t.image) {
      ctx.drawImage(t.image, col * tileW, row * tileH, tileW, tileH);
    }
    t.dispose();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = flipY;
  tex.anisotropy = anisotropy;
  const padU = 1.5 / W;
  const padV = 1.5 / H;
  return {
    texture: tex,
    getTileUV(idx) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const u0 = col / cols + padU;
      const u1 = (col + 1) / cols - padU;
      const vTop = 1.0 - row / rows - padV;
      const vBot = 1.0 - (row + 1) / rows + padV;
      return [u0, vBot, u1, vTop];
    },
  };
}

/**
 * Builds a single 512x128 traffic signal lens atlas:
 * tile 0 = solid white circle base (tinted by vertexColors for R/Y/G LEDs),
 * tile 1 = white walking ped silhouette on dark backing (tinted green),
 * tile 2 = white standing ped silhouette on dark backing (tinted red).
 */
function createTrafficSignalLensAtlas() {
  const tileW = 128;
  const tileH = 128;
  const c = document.createElement('canvas');
  c.width = tileW * 3;
  c.height = tileH;
  const ctx = c.getContext('2d');

  // Tile 0: bright uniform lens base
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tileW, tileH);

  // Tile 1: walking pedestrian silhouette (white on black so vertex color tints it green)
  ctx.fillStyle = '#0d1012';
  ctx.fillRect(tileW, 0, tileW, tileH);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(tileW + 64, 28, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(tileW + 64, 44);
  ctx.lineTo(tileW + 58, 76);
  ctx.lineTo(tileW + 40, 108);
  ctx.moveTo(tileW + 58, 76);
  ctx.lineTo(tileW + 84, 108);
  ctx.moveTo(tileW + 62, 52);
  ctx.lineTo(tileW + 38, 74);
  ctx.moveTo(tileW + 62, 52);
  ctx.lineTo(tileW + 90, 68);
  ctx.stroke();

  // Tile 2: standing pedestrian silhouette (white on black so vertex color tints it red)
  const tx2 = tileW * 2;
  ctx.fillStyle = '#0d1012';
  ctx.fillRect(tx2, 0, tileW, tileH);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(tx2 + 64, 28, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(tx2 + 52, 46, 24, 38);
  ctx.fillRect(tx2 + 52, 84, 9, 28);
  ctx.fillRect(tx2 + 67, 84, 9, 28);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a single 256x256 white road markings atlas (tile 0 = stop bar, tile 1 = advance diamond ◇).
 */
function createRoadMarkingsAtlas() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  // Left half: crisp solid white stop bar
  ctx.fillStyle = 'rgba(235, 237, 240, 0.90)';
  ctx.fillRect(8, 8, 112, 240);

  // Right half: advance pedestrian crosswalk diamond (◇)
  ctx.strokeStyle = 'rgba(236, 238, 242, 0.88)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(192, 16);
  ctx.lineTo(234, 128);
  ctx.lineTo(192, 240);
  ctx.lineTo(150, 128);
  ctx.closePath();
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a paired 512x256 vehicle detail atlas (color + emissive mask):
 * Top row: white plate, yellow kei plate, green taxi plate, taxi lantern
 * Bottom row: headlight lens, taillight lens
 */
function createVehicleDetailAtlas() {
  const W = 512;
  const H = 256;
  const cCol = document.createElement('canvas');
  cCol.width = W;
  cCol.height = H;
  const ctx = cCol.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  const cEm = document.createElement('canvas');
  cEm.width = W;
  cEm.height = H;
  const ectx = cEm.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, W, H);

  const pWhite = createLicensePlateTexture('white');
  const pYellow = createLicensePlateTexture('yellow');
  const pGreen = createLicensePlateTexture('green');
  const lantern = createTaxiLanternTexture();

  [pWhite, pYellow, pGreen, lantern].forEach((t, i) => {
    if (t.image) ctx.drawImage(t.image, i * 128, 0, 128, 128);
    if (i === 3 && t.image) {
      ectx.drawImage(t.image, i * 128, 0, 128, 128);
    }
    t.dispose();
  });

  // Bottom left (0..256, 128..256): headlight lens
  ctx.fillStyle = '#fff6d8';
  ctx.fillRect(0, 128, 256, 128);
  ectx.fillStyle = '#fff0bd';
  ectx.fillRect(0, 128, 256, 128);

  // Bottom right (256..512, 128..256): taillight lens
  ctx.fillStyle = '#d92822';
  ctx.fillRect(256, 128, 256, 128);
  ectx.fillStyle = '#ff241d';
  ectx.fillRect(256, 128, 256, 128);

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(cEm);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const pu = 2.0 / W;
  const pv = 2.0 / H;
  return {
    map,
    emissiveMap,
    uv: {
      whitePlate: [0.0 + pu, 0.5 + pv, 0.25 - pu, 1.0 - pv],
      yellowPlate: [0.25 + pu, 0.5 + pv, 0.5 - pu, 1.0 - pv],
      greenPlate: [0.5 + pu, 0.5 + pv, 0.75 - pu, 1.0 - pv],
      lantern: [0.75 + pu, 0.5 + pv, 1.0 - pu, 1.0 - pv],
      headlight: [0.0 + pu, 0.0 + pv, 0.5 - pu, 0.5 - pv],
      taillight: [0.5 + pu, 0.0 + pv, 1.0 - pu, 0.5 - pv],
    },
  };
}

/**
 * Helper to create a curved/cupped botanical leaf card crown with radial bent normals and core-to-tip AO.
 * Uses 12 larger (+18% scale) curved crossed cards for lush volume at ~45–60% fewer triangles.
 */
function buildBotanicalCrownGeometry(cardCount = 12, seed = 91, crownCenterY = 4.6, spreadScale = 1.0) {
  const rand = makeRng(seed);
  const parts = [];
  const center = new THREE.Vector3(0, crownCenterY, 0);
  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  const tmpCol = new THREE.Color();
  const sizeBoost = cardCount <= 14 ? 1.18 : 1.0;

  // Golden-angle layered spherical canopy layout (lower skirt, lush mid-crown, sunlit apex)
  const lowerCut = Math.max(1, Math.round(cardCount * 0.33));
  const midCut = Math.max(lowerCut + 1, Math.round(cardCount * 0.75));
  for (let i = 0; i < cardCount; i++) {
    let rHoriz;
    let cy;
    let cardSize;
    if (i < lowerCut) {
      // Lower spreading skirt framing the 5 forked limbs
      rHoriz = (1.06 + rand() * 0.46) * spreadScale;
      cy = crownCenterY - 0.88 + (rand() - 0.5) * 0.42;
      cardSize = (2.08 + rand() * 0.45) * spreadScale * sizeBoost;
    } else if (i < midCut) {
      // Lush mid-crown body wrapping outward
      rHoriz = (0.64 + rand() * 0.86) * spreadScale;
      cy = crownCenterY + 0.06 + (rand() - 0.5) * 0.65;
      cardSize = (2.28 + rand() * 0.5) * spreadScale * sizeBoost;
    } else {
      // Sunlit upper dome
      rHoriz = (0.18 + rand() * 0.66) * spreadScale;
      cy = crownCenterY + 0.94 + (rand() - 0.35) * 0.46;
      cardSize = (1.96 + rand() * 0.44) * spreadScale * sizeBoost;
    }

    const ang = i * 2.399963 + (rand() - 0.5) * 0.38;
    const cx = Math.cos(ang) * rHoriz;
    const cz = Math.sin(ang) * rHoriz;

    // 2x2 subdivided curved quad (8 tris/card) preserves smooth 2-axis parabolic dome cupping
    const card = new THREE.PlaneGeometry(cardSize, cardSize * 0.94, 2, 2);
    const pos = card.attributes.position;
    const cupDepth = 0.28 + rand() * 0.16;
    for (let v = 0; v < pos.count; v++) {
      const lx = pos.getX(v);
      const ly = pos.getY(v);
      const nx = lx / (cardSize * 0.5);
      const ny = ly / (cardSize * 0.47);
      const bulge = (1.0 - (nx * nx * 0.55 + ny * ny * 0.45)) * cupDepth * cardSize * 0.55;
      pos.setZ(v, bulge);
    }

    // Orient card mostly outward from crown center with crossed-card roll for zero flat X-planes
    const quat = new THREE.Quaternion();
    const outDir = new THREE.Vector3(cx, (cy - crownCenterY) * 0.85 + 0.55, cz).normalize();
    quat.setFromUnitVectors(new THREE.Vector3(0, 0, 1), outDir);
    const tilt = new THREE.Quaternion().setFromEuler(
      new THREE.Euler((rand() - 0.5) * 0.95, (rand() - 0.5) * 1.15, (rand() - 0.5) * 1.85),
    );
    quat.multiply(tilt);
    card.applyQuaternion(quat);
    card.translate(cx, cy, cz);

    // Bent spherical vertex normals pointing radially outward from crownCenter + core-to-tip AO colors
    const pAttr = card.attributes.position;
    const nAttr = card.attributes.normal;
    const colArr = new Float32Array(pAttr.count * 3);
    for (let v = 0; v < pAttr.count; v++) {
      tmpPos.fromBufferAttribute(pAttr, v);
      tmpNorm.subVectors(tmpPos, center);
      const dist = tmpNorm.length();
      if (dist > 0.001) {
        tmpNorm.divideScalar(dist);
      } else {
        tmpNorm.set(0, 1, 0);
      }
      tmpNorm.y += 0.24;
      tmpNorm.normalize();
      nAttr.setXYZ(v, tmpNorm.x, tmpNorm.y, tmpNorm.z);

      const radialAO = THREE.MathUtils.clamp((dist - 0.55 * spreadScale) / (2.05 * spreadScale), 0, 1);
      const verticalAO = THREE.MathUtils.clamp((tmpPos.y - (crownCenterY - 1.75)) / 3.45, 0, 1);
      const ao = THREE.MathUtils.lerp(0.48, 1.08, radialAO * 0.62 + verticalAO * 0.38);
      tmpCol.setRGB(ao * 0.98, ao * 1.01, ao * 0.92);
      colArr[v * 3] = tmpCol.r;
      colArr[v * 3 + 1] = tmpCol.g;
      colArr[v * 3 + 2] = tmpCol.b;
    }
    card.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    parts.push(prepForMerge(card, { withUV: true, withColor: true }));
    card.dispose();
  }
  return mergeGeometries(parts, false);
}

/**
 * Helper to create a curved shrub cluster geometry (azalea sidewalk planters).
 */
function buildShrubClusterGeometry() {
  const parts = [];
  const rand = makeRng(701);
  const center = new THREE.Vector3(0, 0.34, 0);
  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    const g = new THREE.PlaneGeometry(0.95, 0.66, 2, 1);
    const p = g.attributes.position;
    for (let v = 0; v < p.count; v++) {
      const lx = p.getX(v);
      p.setZ(v, (1 - (lx * lx) / 0.25) * 0.14);
    }
    g.rotateY((i / 8) * Math.PI + (rand() - 0.5) * 0.35);
    g.rotateX((rand() - 0.5) * 0.72 - 0.35);
    g.translate((rand() - 0.5) * 0.55, 0.3 + (rand() - 0.5) * 0.14, (rand() - 0.5) * 0.25);

    const pa = g.attributes.position;
    const na = g.attributes.normal;
    const cols = new Float32Array(pa.count * 3);
    for (let v = 0; v < pa.count; v++) {
      tmpPos.fromBufferAttribute(pa, v);
      tmpNorm.subVectors(tmpPos, center).normalize();
      tmpNorm.y += 0.35;
      tmpNorm.normalize();
      na.setXYZ(v, tmpNorm.x, tmpNorm.y, tmpNorm.z);
      const ao = THREE.MathUtils.lerp(0.55, 1.04, THREE.MathUtils.clamp(tmpPos.y / 0.68, 0, 1));
      cols[v * 3] = ao * 0.94;
      cols[v * 3 + 1] = ao * 1.0;
      cols[v * 3 + 2] = ao * 0.88;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(prepForMerge(g, { withUV: true, withColor: true }));
    g.dispose();
  }
  return mergeGeometries(parts, false);
}

/**
 * Generates a single 1024x1024 (4x4 grid, 256x256 tiles) street-sign, plaque & banner atlas.
 * Alpha cutouts (round/hex signs) use alphaTest so they render crisp in 1 draw call.
 */
function createStreetSignAtlas() {
  const tile = 256;
  const cols = 4;
  const rows = 4;
  const c = document.createElement('canvas');
  c.width = cols * tile;
  c.height = rows * tile;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);

  const cell = (idx, drawFn) => {
    const ox = (idx % cols) * tile;
    const oy = Math.floor(idx / cols) * tile;
    ctx.save();
    ctx.translate(ox, oy);
    drawFn(ctx, tile, tile);
    ctx.restore();
  };

  // Helper: draw vertical Japanese characters centered
  const drawVertText = (ctx, text, x, y0, step, font, color) => {
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < text.length; i++) {
      ctx.fillText(text[i], x, y0 + i * step);
    }
  };

  // 0: 駅前通り gold-on-dark-olive oval plaque (t05716.jpg)
  cell(0, (ctx, w, h) => {
    ctx.fillStyle = '#383d32';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.5, w * 0.46, h * 0.25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d7b94e';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = '#252820';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.5, w * 0.4, h * 0.19, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#edd269';
    ctx.font = 'bold 46px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('駅前通り', w * 0.5, h * 0.52);
  });

  // 1: さのまる vertical celebratory banner (t05716.jpg)
  cell(1, (ctx, w, h) => {
    ctx.fillStyle = '#f8f9f5';
    ctx.fillRect(10, 6, w - 20, h - 12);
    // Soft rainbow arc behind mascot
    const rbCols = ['#e84e43', '#f29e38', '#f2d94e', '#4bb36a', '#4b8fd9'];
    rbCols.forEach((col, i) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(w * 0.5, 118, 92 - i * 7, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    });
    // Sunburst rays
    ctx.fillStyle = 'rgba(245, 204, 70, 0.35)';
    for (let i = 0; i < 6; i++) {
      const a = -0.3 + i * 0.48;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, 140);
      ctx.lineTo(w * 0.5 + Math.cos(a) * 110, 140 + Math.sin(a) * 100);
      ctx.lineTo(w * 0.5 + Math.cos(a + 0.18) * 110, 140 + Math.sin(a + 0.18) * 100);
      ctx.closePath();
      ctx.fill();
    }
    // Header text
    ctx.fillStyle = '#2d8a62';
    ctx.font = 'bold 21px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('あいさつ通り', w * 0.5, 32);
    ctx.fillStyle = '#d94c26';
    ctx.font = 'bold 24px "Noto Sans JP", sans-serif';
    ctx.fillText('祝 グランプリ', w * 0.5, 62);
    ctx.fillText('おめでとう！', w * 0.5, 88);
    // Sanomaru mascot (cute white head, ramen bowl hat, brown hakama)
    ctx.fillStyle = '#f2ede4';
    ctx.strokeStyle = '#332920';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w * 0.5, 140, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Ramen bowl hat
    ctx.fillStyle = '#f6f6f0';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, 114, 38, 17, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#d64b3b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 32, 112);
    ctx.lineTo(w * 0.5 + 32, 112);
    ctx.stroke();
    // Crown
    ctx.fillStyle = '#f2c835';
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 12, 99);
    ctx.lineTo(w * 0.5 - 16, 86);
    ctx.lineTo(w * 0.5 - 4, 94);
    ctx.lineTo(w * 0.5, 82);
    ctx.lineTo(w * 0.5 + 4, 94);
    ctx.lineTo(w * 0.5 + 16, 86);
    ctx.lineTo(w * 0.5 + 12, 99);
    ctx.closePath();
    ctx.fill();
    // Eyes
    ctx.fillStyle = '#251e18';
    ctx.beginPath();
    ctx.arc(w * 0.5 - 11, 138, 3.5, 0, Math.PI * 2);
    ctx.arc(w * 0.5 + 11, 138, 3.5, 0, Math.PI * 2);
    ctx.fill();
    // Hakama body
    ctx.fillStyle = '#5c4636';
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 24, 168);
    ctx.lineTo(w * 0.5 + 24, 168);
    ctx.lineTo(w * 0.5 + 32, 206);
    ctx.lineTo(w * 0.5 - 32, 206);
    ctx.closePath();
    ctx.fill();
    // Imofurai skewer
    ctx.fillStyle = '#9c5a2a';
    ctx.beginPath();
    ctx.ellipse(w * 0.5 + 34, 162, 12, 18, 0.45, 0, Math.PI * 2);
    ctx.fill();
    // Footer text
    ctx.fillStyle = '#2d442e';
    ctx.font = 'bold 20px "Noto Sans JP", sans-serif';
    ctx.fillText('さのまる応援！', w * 0.5, 232);
    // Border
    ctx.strokeStyle = '#d4d8cc';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 6, w - 20, h - 12);
  });

  // 2: 高砂町中央通り vertical dark-green plaque (t05813.jpg)
  cell(2, (ctx, w, h) => {
    ctx.fillStyle = '#26332c';
    ctx.fillRect(68, 6, 120, h - 12);
    ctx.strokeStyle = '#d7dcd6';
    ctx.lineWidth = 5;
    ctx.strokeRect(73, 11, 110, h - 22);
    drawVertText(ctx, '高砂町中央通り', w * 0.5, 32, 31, 'bold 27px "Noto Sans JP", sans-serif', '#f2f4f0');
  });

  // 3: ギオン小路 vertical dark-brown/gold plaque (t051003.jpg)
  cell(3, (ctx, w, h) => {
    ctx.fillStyle = '#332b24';
    ctx.fillRect(72, 8, 112, h - 16);
    ctx.strokeStyle = '#cfa848';
    ctx.lineWidth = 5;
    ctx.strokeRect(77, 13, 102, h - 26);
    drawVertText(ctx, 'ギオン小路', w * 0.5, 42, 42, 'bold 34px "Noto Sans JP", sans-serif', '#ebd07c');
  });

  // 4: 三日月通り vertical white plaque (t05906.jpg)
  cell(4, (ctx, w, h) => {
    ctx.fillStyle = '#f2f3ef';
    ctx.fillRect(74, 8, 108, h - 16);
    ctx.strokeStyle = '#2c5c4b';
    ctx.lineWidth = 6;
    ctx.strokeRect(78, 12, 100, h - 24);
    drawVertText(ctx, '三日月通り', w * 0.5, 42, 42, 'bold 34px "Noto Sans JP", sans-serif', '#21483b');
  });

  // 5: 大町通り vertical mint-teal flag (t051202.jpg)
  cell(5, (ctx, w, h) => {
    ctx.fillStyle = '#53897a';
    ctx.fillRect(68, 8, 120, h - 16);
    ctx.strokeStyle = '#e8f0ed';
    ctx.lineWidth = 5;
    ctx.strokeRect(74, 14, 108, h - 28);
    drawVertText(ctx, '大町通り', w * 0.5, 48, 52, 'bold 38px "Noto Sans JP", sans-serif', '#ffffff');
  });

  // 6: Speed Limit 40 circular sign (alpha cutout)
  cell(6, (ctx, w, h) => {
    ctx.fillStyle = '#f7f8fa';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, 114, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#cf2420';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, 98, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#144282';
    ctx.font = 'bold 104px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('40', w * 0.5, h * 0.53);
  });

  // 7: No Stopping/Parking (駐停車禁止 red X on blue disc)
  cell(7, (ctx, w, h) => {
    ctx.fillStyle = '#0e4a94';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, 114, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f4f6f8';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = '#d12622';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, 98, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 66, h * 0.5 - 66);
    ctx.lineTo(w * 0.5 + 66, h * 0.5 + 66);
    ctx.moveTo(w * 0.5 + 66, h * 0.5 - 66);
    ctx.lineTo(w * 0.5 - 66, h * 0.5 + 66);
    ctx.stroke();
  });

  // 8: No Parking (駐車禁止 red slash on blue disc)
  cell(8, (ctx, w, h) => {
    ctx.fillStyle = '#0e4a94';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, 114, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f4f6f8';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = '#d12622';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, 98, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 66, h * 0.5 - 66);
    ctx.lineTo(w * 0.5 + 66, h * 0.5 + 66);
    ctx.stroke();
  });

  // 9: Blue Hexagonal Route Shield 県道 215 (t05701.jpg)
  cell(9, (ctx, w, h) => {
    ctx.fillStyle = '#0e4a94';
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 12);
    ctx.lineTo(w - 22, 68);
    ctx.lineTo(w - 22, h - 68);
    ctx.lineTo(w * 0.5, h - 12);
    ctx.lineTo(22, h - 68);
    ctx.lineTo(22, 68);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f4f7fc';
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 28px "Noto Sans JP", sans-serif';
    ctx.fillText('県道', w * 0.5, 76);
    ctx.font = 'bold 80px "Noto Sans JP", sans-serif';
    ctx.fillText('215', w * 0.5, 138);
    ctx.font = 'bold 26px "Noto Sans JP", sans-serif';
    ctx.fillText('栃木', w * 0.5, 198);
  });

  // 10: Blue circular pedestrian/bicycle regulatory sign
  cell(10, (ctx, w, h) => {
    ctx.fillStyle = '#0e4a94';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, 112, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f4f7fc';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(w * 0.5 - 32, 82, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(w * 0.5 - 46, 102, 28, 52);
    ctx.fillRect(w * 0.5 - 44, 152, 10, 42);
    ctx.fillRect(w * 0.5 - 28, 152, 10, 42);
    // Simple bicycle icon right side
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(w * 0.5 + 20, 154, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w * 0.5 + 68, 154, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + 20, 154);
    ctx.lineTo(w * 0.5 + 42, 122);
    ctx.lineTo(w * 0.5 + 68, 154);
    ctx.stroke();
  });

  // 11: あいさつ通り Aisatsu-dori St. stainless heritage plaque (t05902.jpg)
  cell(11, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#c8ced4');
    grad.addColorStop(0.5, '#dde2e6');
    grad.addColorStop(1, '#b6bec6');
    ctx.fillStyle = grad;
    ctx.fillRect(6, 26, w - 12, h - 52);
    ctx.strokeStyle = '#4a5258';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 30, w - 20, h - 60);
    // Top heading bar
    ctx.fillStyle = '#2d4438';
    ctx.fillRect(14, 34, w - 28, 44);
    ctx.fillStyle = '#f2f4ef';
    ctx.font = 'bold 24px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('あいさつ通り Aisatsu-dori', w * 0.5, 62);
    // Mini map box left
    ctx.fillStyle = '#e8e2ce';
    ctx.fillRect(22, 88, 92, 114);
    ctx.strokeStyle = '#5c6b58';
    ctx.lineWidth = 3;
    ctx.strokeRect(22, 88, 92, 114);
    ctx.strokeStyle = '#d4822e';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(26, 146);
    ctx.lineTo(110, 142);
    ctx.stroke();
    ctx.fillStyle = '#334036';
    ctx.font = 'bold 14px "Noto Sans JP", sans-serif';
    ctx.fillText('駅南地区案内図', 68, 108);
    // Right heritage copy lines
    ctx.fillStyle = '#2a3034';
    ctx.textAlign = 'left';
    ctx.font = 'bold 16px "Noto Sans JP", sans-serif';
    ctx.fillText('日光例幣使街道', 124, 106);
    ctx.font = '13px "Noto Sans JP", sans-serif';
    ctx.fillText('江戸時代の天明宿', 124, 132);
    ctx.fillText('本陣跡を今に伝える', 124, 154);
    ctx.fillText('歴史と交流の商店街', 124, 176);
  });

  // 12: 佐野市万町駐車場 (2時間無料) blue sign (t051007.jpg)
  cell(12, (ctx, w, h) => {
    ctx.fillStyle = '#15509a';
    ctx.fillRect(58, 6, 140, h - 12);
    ctx.strokeStyle = '#f2f5fa';
    ctx.lineWidth = 6;
    ctx.strokeRect(64, 12, 128, h - 24);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText('P', w * 0.5, 68);
    ctx.font = 'bold 21px "Noto Sans JP", sans-serif';
    ctx.fillText('万町駐車場', w * 0.5, 118);
    ctx.fillText('佐野市営', w * 0.5, 146);
    ctx.fillStyle = '#ffe35c';
    ctx.fillRect(72, 170, 112, 54);
    ctx.fillStyle = '#182438';
    ctx.font = 'bold 20px "Noto Sans JP", sans-serif';
    ctx.fillText('2時間無料', w * 0.5, 204);
  });

  // 13: 交通ルールを守ろう yellow kiosk sign (t051007.jpg)
  cell(13, (ctx, w, h) => {
    ctx.fillStyle = '#f0c82e';
    ctx.fillRect(10, 46, w - 20, h - 92);
    ctx.strokeStyle = '#22201c';
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 50, w - 28, h - 100);
    ctx.fillStyle = '#1d1b18';
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px "Noto Sans JP", sans-serif';
    ctx.fillText('交通安全監視所', w * 0.5, 108);
    ctx.fillStyle = '#b82820';
    ctx.font = 'bold 26px "Noto Sans JP", sans-serif';
    ctx.fillText('交通ルールを守ろう', w * 0.5, 162);
  });

  // 14: シートベルトをしめよう light-blue overhead banner (t05813.jpg)
  cell(14, (ctx, w, h) => {
    ctx.fillStyle = '#9fc4df';
    ctx.fillRect(4, 58, w - 8, h - 116);
    ctx.strokeStyle = '#1d4675';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 62, w - 16, h - 124);
    ctx.fillStyle = '#143259';
    ctx.textAlign = 'center';
    ctx.font = 'bold 28px "Noto Sans JP", sans-serif';
    ctx.fillText('シートベルトをしめよう', w * 0.5, 118);
    ctx.font = 'bold 14px "Noto Sans JP", sans-serif';
    ctx.fillText('佐野警察署・佐野交通安全協会・佐野市', w * 0.5, 160);
  });

  // 15: ギオン小路 charcoal monument base plaque (t051001.jpg)
  cell(15, (ctx, w, h) => {
    ctx.fillStyle = '#383b40';
    ctx.fillRect(72, 6, 112, h - 12);
    ctx.strokeStyle = '#6c727a';
    ctx.lineWidth = 4;
    ctx.strokeRect(76, 10, 104, h - 20);
    drawVertText(ctx, 'ギオン小路', w * 0.5, 42, 42, 'bold 34px "Noto Sans JP", sans-serif', '#d8dee4');
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const padU = 2.0 / c.width;
  const padV = 2.0 / c.height;
  return {
    texture: tex,
    getTileUV(idx) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const u0 = col / cols + padU;
      const u1 = (col + 1) / cols - padU;
      const vTop = 1.0 - row / rows - padV;
      const vBot = 1.0 - (row + 1) / rows + padV;
      return [u0, vBot, u1, vTop];
    },
  };
}

/**
 * Generates a tileable perforated silver wire-mesh texture for ギオン小路 south gate bollards (t051001.jpg).
 */
function createPerforatedMeshTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#c2c8cf';
  ctx.fillRect(0, 0, s, s);
  ctx.globalCompositeOperation = 'destination-out';
  for (let y = 8; y < s; y += 16) {
    for (let x = 8; x < s; x += 16) {
      ctx.beginPath();
      ctx.arc(x, y, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

/**
 * Generates an airy 512x512 alpha-cutout light-spring-green zelkova leaf-sprig texture
 * specifically for pruned boulevard trees so sky & architecture remain visible through the crown.
 */
function createLightSpringZelkovaSprigTexture(seed = 733) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const rand = makeRng(seed);

  // Fine cool grey-brown branching twigs radiating delicately from bottom center
  const tips = [];
  const drawTwig = (x0, y0, ang, len, width, depth) => {
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    const cx = (x0 + x1) * 0.5 + (rand() - 0.5) * len * 0.24;
    const cy = (y0 + y1) * 0.5 + (rand() - 0.5) * len * 0.16;
    ctx.strokeStyle = depth > 1 ? '#4e4a45' : '#5e5952';
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();

    tips.push({ x: x1, y: y1, ang, depth });
    if (depth > 0) {
      const n = depth === 2 ? 4 : 2;
      for (let i = 0; i < n; i++) {
        const t = 0.28 + (i / n) * 0.68;
        const bx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
        const by = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1;
        const side = i % 2 === 0 ? -1 : 1;
        const spread = side * (0.38 + rand() * 0.42);
        tips.push({ x: bx, y: by, ang: ang + spread, depth });
        drawTwig(bx, by, ang + spread, len * (0.48 + rand() * 0.2), width * 0.58, depth - 1);
      }
    }
  };

  drawTwig(256, 476, -Math.PI * 0.5 + (rand() - 0.5) * 0.12, 290, 5.5, 2);
  drawTwig(256, 420, -Math.PI * 0.5 - 0.65, 170, 3.8, 1);
  drawTwig(256, 416, -Math.PI * 0.5 + 0.62, 175, 3.8, 1);

  // Airy light-spring-green zelkova leaf palette
  const pal = ['#526e37', '#5e7d3f', '#6b8c47', '#789b50', '#86a85b', '#93b466', '#678443', '#7ea154'];

  const drawLeaf = (cx, cy, ang, len, wid, col) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.45, -wid, len, 0);
    ctx.quadraticCurveTo(len * 0.45, wid, 0, 0);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = 'rgba(215, 232, 172, 0.30)';
    ctx.lineWidth = Math.max(0.8, wid * 0.1);
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.lineTo(len * 0.85, 0);
    ctx.stroke();
    ctx.restore();
  };

  // Sparse airy clusters anchored tightly along twig tips so open sky gaps remain visible
  for (const tp of tips) {
    const count = tp.depth === 0 ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const ang = tp.ang + (rand() - 0.5) * 1.9;
      const dist = 4 + rand() * 34;
      const lx = tp.x + Math.cos(ang) * dist;
      const ly = tp.y + Math.sin(ang) * dist;
      if (lx < 28 || lx > size - 28 || ly < 24 || ly > size - 24) continue;
      const len = 26 + rand() * 24;
      const wid = 8.5 + rand() * 6.5;
      drawLeaf(lx, ly, ang + (rand() - 0.5) * 0.45, len, wid, pal[Math.floor(rand() * pal.length)]);
    }
  }

  // Softly fade extreme quad perimeter
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(256, 240, 145, 256, 240, 246);
  mask.addColorStop(0.0, 'rgba(255,255,255,1)');
  mask.addColorStop(0.8, 'rgba(255,255,255,1)');
  mask.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Builds sparse, airy botanical leaf-sprig cards HIGH in the upper crown (y = 4.3..6.8m, r <= 1.45m)
 * of pruned boulevard trees so 1F-2F shop signs stay 100% unobstructed.
 */
function buildPrunedBoulevardCrownGeometry(seed = 739) {
  const rand = makeRng(seed);
  const parts = [];
  const center = new THREE.Vector3(0, 5.45, 0);
  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  const cardCount = 9;

  for (let i = 0; i < cardCount; i++) {
    const isTop = i >= cardCount - 2;
    const isLow = i < 3;
    const ang = i * 2.399963 + (rand() - 0.5) * 0.35;
    const rHoriz = isTop ? 0.08 + rand() * 0.24 : isLow ? 0.58 + rand() * 0.28 : 0.46 + rand() * 0.38;
    const cy = isTop ? 6.15 + rand() * 0.28 : isLow ? 4.88 + rand() * 0.3 : 5.45 + rand() * 0.42;
    const cardSize = isTop ? 1.05 + rand() * 0.16 : 1.12 + rand() * 0.2;
    // Guarantee compact outer envelope <= 1.45m radius and bottom >= 4.3m
    const cx = Math.cos(ang) * rHoriz;
    const cz = Math.sin(ang) * rHoriz;

    const card = new THREE.PlaneGeometry(cardSize, cardSize * 0.92, 2, 2);
    const pos = card.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const lx = pos.getX(v);
      const ly = pos.getY(v);
      const nx = lx / (cardSize * 0.5);
      const ny = ly / (cardSize * 0.46);
      const bulge = (1.0 - (nx * nx * 0.55 + ny * ny * 0.45)) * 0.16;
      pos.setZ(v, bulge);
    }

    const outDir = new THREE.Vector3(cx, (cy - center.y) * 0.8 + 0.65, cz).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), outDir);
    quat.multiply(
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler((rand() - 0.5) * 0.72, (rand() - 0.5) * 0.95, (rand() - 0.5) * 1.35),
      ),
    );
    card.applyQuaternion(quat);
    card.translate(cx, cy, cz);

    const pAttr = card.attributes.position;
    const nAttr = card.attributes.normal;
    const colArr = new Float32Array(pAttr.count * 3);
    for (let v = 0; v < pAttr.count; v++) {
      tmpPos.fromBufferAttribute(pAttr, v);
      if (tmpPos.y < 4.32) tmpPos.y = 4.32;
      if (tmpPos.y > 6.8) tmpPos.y = 6.8;
      const hr = Math.hypot(tmpPos.x, tmpPos.z);
      if (hr > 1.42) {
        const s = 1.42 / hr;
        tmpPos.x *= s;
        tmpPos.z *= s;
      }
      pAttr.setXYZ(v, tmpPos.x, tmpPos.y, tmpPos.z);

      tmpNorm.subVectors(tmpPos, center).normalize();
      tmpNorm.y += 0.3;
      tmpNorm.normalize();
      nAttr.setXYZ(v, tmpNorm.x, tmpNorm.y, tmpNorm.z);

      const vAO = THREE.MathUtils.clamp((tmpPos.y - 4.3) / 2.4, 0, 1);
      const ao = THREE.MathUtils.lerp(0.76, 1.06, vAO);
      colArr[v * 3] = ao * 0.98;
      colArr[v * 3 + 1] = ao * 1.03;
      colArr[v * 3 + 2] = ao * 0.9;
    }
    card.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    parts.push(prepForMerge(card, { withUV: true, withColor: true }));
    card.dispose();
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged;
}

/**
 * Builds a slim pruned upright-branch zelkova boulevard tree matching 駅前通り & 市役所前 (t05701, t05705, t05801).
 * Leaves 100% of adjacent 1F-2F storefront signage clearly readable.
 */
function buildPrunedBoulevardTreeGeometry() {
  const parts = [];
  const mainTrunk = new THREE.CylinderGeometry(0.135, 0.235, 2.75, 8, 3, true);
  const pos = mainTrunk.attributes.position;
  for (let v = 0; v < pos.count; v++) {
    let x = pos.getX(v);
    const y = pos.getY(v);
    let z = pos.getZ(v);
    const ny = (y + 1.375) / 2.75;
    if (ny < 0.2) {
      const flare = 1.0 + Math.pow(1.0 - ny / 0.2, 2) * 0.32;
      x *= flare;
      z *= flare;
    }
    x += Math.sin(ny * 2.1) * 0.045;
    z += Math.cos(ny * 1.6) * 0.03;
    pos.setXYZ(v, x, y, z);
  }
  mainTrunk.computeVertexNormals();
  mainTrunk.translate(0, 1.375, 0);
  parts.push(prepForMerge(mainTrunk, { withUV: true }));
  mainTrunk.dispose();

  const addLimb = (p0, p1, r0, r1, segs = 5) => {
    _tmpVecA.set(...p0);
    _tmpVecB.set(...p1);
    const dir = _tmpVecB.clone().sub(_tmpVecA);
    const len = dir.length();
    if (len < 0.05) return;
    const cyl = new THREE.CylinderGeometry(r1, r0, len, segs, 1, false);
    _tmpQuat.setFromUnitVectors(_tmpUp, dir.clone().normalize());
    cyl.applyQuaternion(_tmpQuat);
    const mid = _tmpVecA.clone().addScaledVector(dir, 0.5);
    cyl.translate(mid.x, mid.y, mid.z);
    parts.push(prepForMerge(cyl, { withUV: true }));
    cyl.dispose();
  };

  // Steep upright zelkova vase scaffolds + finer tapered secondary & tertiary upper twigs
  const scaffolds = [
    [[0.02, 2.35, 0.02], [0.56, 5.05, 0.38], 0.08, 0.028],
    [[-0.03, 2.42, 0.03], [-0.54, 5.18, 0.4], 0.078, 0.026],
    [[0.03, 2.48, -0.04], [0.44, 5.32, -0.5], 0.076, 0.026],
    [[-0.02, 2.52, -0.03], [-0.46, 5.02, -0.48], 0.074, 0.026],
    [[0.0, 2.55, 0.0], [0.08, 5.95, 0.06], 0.084, 0.024],
    [[0.04, 2.58, -0.01], [0.72, 4.78, -0.08], 0.066, 0.022],
    [[-0.04, 2.56, 0.01], [-0.7, 4.72, 0.06], 0.064, 0.022],
  ];
  scaffolds.forEach(([p0, p1, r0, r1], idx) => {
    addLimb(p0, p1, r0, r1, 6);
    const mx = THREE.MathUtils.lerp(p0[0], p1[0], 0.64);
    const my = THREE.MathUtils.lerp(p0[1], p1[1], 0.64);
    const mz = THREE.MathUtils.lerp(p0[2], p1[2], 0.64);
    const sideSign = idx % 2 === 0 ? 1 : -1;

    // Secondary tapered upright forks
    const f1 = [p1[0] * 1.24, Math.min(6.42, p1[1] + 0.72), p1[2] * 1.18 + sideSign * 0.14];
    const f2 = [p1[0] * 0.78 - sideSign * 0.16, Math.min(6.58, p1[1] + 0.88), p1[2] * 0.82 - sideSign * 0.18];
    const f3 = [p1[0] * 1.05 + sideSign * 0.1, Math.min(6.2, p1[1] + 0.56), p1[2] * 1.28];
    addLimb([mx, my, mz], f1, r1 * 1.18, 0.012, 4);
    addLimb([mx * 0.9, my - 0.14, mz * 0.9], f2, r1 * 1.1, 0.011, 4);
    addLimb(p1, f3, r1 * 0.92, 0.01, 4);

    // Tertiary delicate twig tips in upper crown (y = 5.0..6.7m)
    const tx = THREE.MathUtils.lerp(mx, f1[0], 0.58);
    const ty = THREE.MathUtils.lerp(my, f1[1], 0.58);
    const tz = THREE.MathUtils.lerp(mz, f1[2], 0.58);
    addLimb(
      [tx, ty, tz],
      [f1[0] * 1.12, Math.min(6.72, f1[1] + 0.42), f1[2] * 1.1 - sideSign * 0.12],
      0.013,
      0.007,
      4,
    );
    addLimb(
      [p1[0], p1[1], p1[2]],
      [p1[0] * 0.92 + sideSign * 0.22, Math.min(6.65, p1[1] + 0.95), p1[2] * 0.94 + 0.12],
      0.014,
      0.007,
      4,
    );
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged;
}

/**
 * Helper to compute centerline point along Ekimae-dori boulevard (pole-free zone reference).
 */
function ekimaeCenterX(z) {
  if (z <= 81.3) return THREE.MathUtils.lerp(-7.9, -8.2, (z - 28) / (81.3 - 28));
  if (z <= 165.3) return THREE.MathUtils.lerp(-8.2, -10.7, (z - 81.3) / (165.3 - 81.3));
  if (z <= 250.2) return THREE.MathUtils.lerp(-10.7, -13.9, (z - 165.3) / (250.2 - 165.3));
  return THREE.MathUtils.lerp(-13.9, -41.6, Math.min(1, (z - 250.2) / (309.8 - 250.2)));
}

/**
 * Strict exclusion box for custom-modeled South Exit Station Plaza (stationPlaza.js).
 */
function isInsideSouthExitPlaza(x, z) {
  return x >= -62 && x <= 45 && z >= -45 && z <= 26.5;
}

/**
 * Helper: keep Ekimae-dori underground-cabled boulevard & station rotary completely pole-free.
 */
function isUndergroundCabledBoulevard(x, z) {
  if (isInsideSouthExitPlaza(x, z)) return true;
  if (z >= 0 && z <= 305 && Math.abs(x - -8) < 22) return true; // Exact prompt-mandated Ekimae-dori corridor
  if (z >= 26.5 && z <= 305) {
    const cx = ekimaeCenterX(z);
    if (Math.abs(x - cx) < 19.0) return true;
  }
  return false;
}

/**
 * Sightline exclusion zones keeping hero shopfront signboards clear of obstructing tree trunks/canopies.
 * - `tokyodo_1314`: TOKYODO（東京堂 宝石・メガネ・時計）fascia at x=-23.44, z=123.77, w=8.8 (z=119.37..128.17), facing +X.
 */
const EKIMAE_SIGN_TREE_EXCLUSIONS = [
  { id: 'tokyodo_1314', xMin: -25.0, xMax: -14.5, zMin: 114.0, zMax: 130.5 },
];

function isInsideSignboardExclusion(x, z) {
  return EKIMAE_SIGN_TREE_EXCLUSIONS.some(
    (ex) => x >= ex.xMin && x <= ex.xMax && z >= ex.zMin && z <= ex.zMax,
  );
}

/**
 * Helper: sample points & normals evenly along a polyline.
 */
function samplePolyline(pts, spacing) {
  const out = [];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.1) continue;
    const tx = dx / len;
    const tz = dz / len;
    const nx = -tz;
    const nz = tx;
    let d = carry;
    while (d <= len) {
      out.push({
        x: x0 + tx * d,
        z: z0 + tz * d,
        tx,
        tz,
        nx,
        nz,
        yaw: Math.atan2(tx, tz),
      });
      d += spacing;
    }
    carry = d - len;
  }
  return out;
}

function pointInPoly2D(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Builds a smooth beveled extruded vehicle side-profile body centered at x=0, wheels at y=0, forward +Z.
 */
function buildExtrudedCarBody(profilePts, width, bevel = 0.08) {
  const shape = new THREE.Shape();
  profilePts.forEach(([z, y], idx) => {
    if (idx === 0) shape.moveTo(z, y);
    else shape.lineTo(z, y);
  });
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.72,
    bevelSegments: 1,
    curveSegments: 2,
  });
  // Extrude runs along +Z with shape (x=carZ, y=carY); rotateY(-PI/2) puts shapeX -> +Z, extrudeDepth -> +X
  geom.translate(0, 0, -(width - bevel * 2) * 0.5);
  geom.rotateY(-Math.PI * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Real Sano Walk — Botanical Foliage, Authentic Japanese Street Infrastructure,
 * Traffic Signals, Blue Direction Signs, Vending Machines, Overhead Wires & Vehicles.
 */
export class StreetPropsAndLife {
  constructor(scene, terrain, materials, meta) {
    this.scene = scene;
    this.terrain = terrain;
    this.materials = materials;
    this.meta = meta || {};

    this.group = new THREE.Group();
    this.group.name = 'SanoPropsAndLife';
    this.scene.add(this.group);

    // Wind sway time uniform fallback (prefers sharedUniforms.uTime so it syncs with world clock)
    this._windUniform = this.materials?.sharedUniforms?.uTime || { value: 0.0 };

    // Streetlamp emissive bronze lantern glass (shared by bronze globes & steel lamp heads)
    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: '#fff6e0',
      emissive: new THREE.Color('#ffcb75'),
      emissiveIntensity: 0.14,
      roughness: 0.22,
      metalness: 0.0,
    });

    // Vending machine glowing display materials (atlas shared across all machines)
    this.vendingDisplayMats = [];

    // Unified 10-channel emissive array for all traffic & pedestrian signal lenses (1 draw call total!)
    // [0:NS_G, 1:NS_Y, 2:NS_R, 3:NS_PED_R, 4:NS_PED_G, 5:EW_G, 6:EW_Y, 7:EW_R, 8:EW_PED_R, 9:EW_PED_G]
    this._sigEmValues = [1.65, 0.04, 0.04, 0.04, 1.35, 0.04, 0.04, 1.65, 1.35, 0.04];
    this._sigEmUniform = { value: this._sigEmValues.slice() };
    this.signalLensMat = this._createUnifiedSignalLensMaterial();

    // Backwards-compatible state mirrors (in case anything inspects them)
    this.sigGreenMat = { emissiveIntensity: 1.65 };
    this.sigYellowMat = { emissiveIntensity: 0.04 };
    this.sigRedMat = { emissiveIntensity: 0.04 };
    this.sigGreenMatEW = { emissiveIntensity: 0.04 };
    this.sigYellowMatEW = { emissiveIntensity: 0.04 };
    this.sigRedMatEW = { emissiveIntensity: 1.65 };

    this.signalPhase = 0; // 0..24s full cycle
    this.nsIsGreen = true;
    this.ewIsGreen = false;

    // Static batch geometry buckets (merged into tight draw calls after builders complete)
    this._staticMetalGeoms = [];
    this._staticMatteGeoms = [];
    this._staticDoubleMatteGeoms = [];
    this._lampBulbGeoms = [];
    this._signAtlas = createStreetSignAtlas();
    this._signFaceParts = [];
    this._hazardTex = createHazardStripeTexture();
    this._hazardGeoms = [];
    this._crossingRedLGeoms = [];
    this._crossingRedRGeoms = [];
    this._gionMeshGeoms = [];
    this._extraWireVerts = [];
    this._crossingTime = 0;
    this._crossingRedLMat = new THREE.MeshStandardMaterial({
      color: '#d92620',
      emissive: new THREE.Color('#ff2b20'),
      emissiveIntensity: 0.45,
      roughness: 0.22,
    });
    this._crossingRedRMat = new THREE.MeshStandardMaterial({
      color: '#d92620',
      emissive: new THREE.Color('#ff2b20'),
      emissiveIntensity: 0.08,
      roughness: 0.22,
    });

    this.crowdLevel = 'low';
    this.vehicles = [];
    this.npcWalkers = [];
    this.headlightBeamMats = [];
    this.taxiLanternMats = [];
    this.parkedChunkGroups = new Map();
    this.parkedGroup = new THREE.Group();
    this.parkedGroup.name = 'SanoParkedVehicles';
    this.group.add(this.parkedGroup);

    this.lifeGroup = new THREE.Group();
    this.lifeGroup.name = 'SanoAmbientLife';
    this.group.add(this.lifeGroup);

    this._botanicalsBatch = null;
    this.yukaCrowd = null;

    // Shared car resources so both moving traffic and dynamic parking lots reuse them cleanly
    this._sharedCarAssets = this._createSharedCarAssets();

    this._buildCrosswalksSignalsAndSigns();
    this._buildUtilityPolesAndPowerLines();
    this._buildRoadMarkingsManholesAndDrains();
    this._buildGuardrailsVendingPostboxesAndBikes();
    this._buildTreesShrubsAndBoulevardLamps();
    this._finalizeStaticBatches();
    this._buildAmbientLifePool();
    this._initYukaCrowd();
    this._loadGnmPedestriansAsync();

    // Populate any top-level parking[] if meta already provides them
    if (Array.isArray(this.meta.parking) && this.meta.parking.length > 0) {
      this.registerChunkParking('meta', this.meta.parking);
    }

    this.setCrowdLevel('low');
  }

  _initYukaCrowd() {
    try {
      this.yukaCrowd = createSanoYukaCrowd({
        terrain: this.terrain,
        meta: this.meta,
        crowdLevel: this.crowdLevel,
        maxPedestrians: this.npcWalkers.length,
        maxVehicles: this.vehicles.length,
      });
      this.yukaCrowd.bindPedestrianMeshes(this.npcWalkers.map((p) => p.mesh));
      this.yukaCrowd.bindVehicleMeshes(this.vehicles.map((v) => v.mesh));
    } catch (err) {
      console.warn('Yuka crowd steering unavailable, using deterministic fallback:', err);
      this.yukaCrowd = null;
    }
  }

  init() {
    return this;
  }

  _addSignQuad(tileIdx, w, h, baseMat4, ox = 0, oy = 0, oz = 0, rotY = 0) {
    const g = new THREE.PlaneGeometry(w, h);
    remapGeometryUV(g, ...this._signAtlas.getTileUV(tileIdx));
    if (rotY) g.rotateY(rotY);
    if (ox || oy || oz) g.translate(ox, oy, oz);
    if (baseMat4) g.applyMatrix4(baseMat4);
    this._signFaceParts.push(prepForMerge(g, { withUV: true }));
    g.dispose();
  }

  _createUnifiedSignalLensMaterial() {
    const atlasTex = createTrafficSignalLensAtlas();
    const mat = new THREE.MeshStandardMaterial({
      map: atlasTex,
      vertexColors: true,
      roughness: 0.22,
      metalness: 0.0,
      emissive: new THREE.Color('#000000'),
    });
    const emUniform = this._sigEmUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSigEm = emUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute float aLensId;
           varying float vLensId;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vLensId = aLensId;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uSigEm[10];
           varying float vLensId;
           float readSigEm(float rawId) {
             int idx = int(rawId + 0.5);
             if (idx == 0) return uSigEm[0];
             if (idx == 1) return uSigEm[1];
             if (idx == 2) return uSigEm[2];
             if (idx == 3) return uSigEm[3];
             if (idx == 4) return uSigEm[4];
             if (idx == 5) return uSigEm[5];
             if (idx == 6) return uSigEm[6];
             if (idx == 7) return uSigEm[7];
             if (idx == 8) return uSigEm[8];
             return uSigEm[9];
           }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float sigEmAmt = readSigEm(vLensId);
           vec3 baseSigCol = diffuseColor.rgb;
           diffuseColor.rgb *= mix(0.52, 1.0, clamp(sigEmAmt, 0.0, 1.0));`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           totalEmissiveRadiance += baseSigCol * sigEmAmt;`,
        );
    };
    mat.customProgramCacheKey = () => 'unified-traffic-signal-lens-v1';
    return mat;
  }

  _finalizeStaticBatches() {
    const flush = (list, mat, castShadow = true, receiveShadow = true) => {
      if (!list || list.length === 0) return;
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      list.length = 0;
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      this.group.add(mesh);
    };

    flush(
      this._staticMetalGeoms,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.48 }),
      true,
      true,
    );
    flush(
      this._staticMatteGeoms,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.08 }),
      true,
      true,
    );
    flush(
      this._staticDoubleMatteGeoms,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.54,
        metalness: 0.28,
        side: THREE.DoubleSide,
      }),
      false,
      true,
    );
    flush(this._lampBulbGeoms, this.lampBulbMat, false, false);
    flush(
      this._signFaceParts,
      new THREE.MeshStandardMaterial({
        map: this._signAtlas.texture,
        alphaTest: 0.35,
        side: THREE.DoubleSide,
        roughness: 0.42,
        metalness: 0.14,
      }),
      false,
      true,
    );
    flush(
      this._hazardGeoms,
      new THREE.MeshStandardMaterial({
        map: this._hazardTex,
        roughness: 0.52,
        metalness: 0.14,
      }),
      false,
      true,
    );
    flush(this._crossingRedLGeoms, this._crossingRedLMat, false, false);
    flush(this._crossingRedRGeoms, this._crossingRedRMat, false, false);
    if (this._gionMeshGeoms.length > 0) {
      const meshTex = createPerforatedMeshTexture();
      flush(
        this._gionMeshGeoms,
        new THREE.MeshStandardMaterial({
          map: meshTex,
          alphaTest: 0.35,
          side: THREE.DoubleSide,
          roughness: 0.36,
          metalness: 0.72,
        }),
        true,
        true,
      );
    }
  }

  _injectWindSwayShader(mat, amp = 0.065) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this._windUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWindTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float windMask = smoothstep(2.4, 6.2, transformed.y);
           #ifdef USE_INSTANCING
             float wPhase = instanceMatrix[3][0] * 0.19 + instanceMatrix[3][2] * 0.17;
           #else
             float wPhase = position.x * 0.4 + position.z * 0.3;
           #endif
           float swayX = sin(uWindTime * 1.15 + wPhase + transformed.y * 0.45) * ${amp.toFixed(4)};
           float swayZ = cos(uWindTime * 0.92 + wPhase * 1.3 + transformed.x * 0.55) * ${(amp * 0.72).toFixed(4)};
           transformed.x += swayX * windMask;
           transformed.z += swayZ * windMask;`,
        );
    };
    mat.customProgramCacheKey = () => `botanical-wind-${amp}`;
  }

  // --------------------------------------------------------------------------
  // 1. Crosswalks, Stop Lines, Traffic Signals, Intersection Plates & Blue Signs
  // --------------------------------------------------------------------------
  _buildCrosswalksSignalsAndSigns() {
    const intersections = (this.meta.intersections || []).slice(0, 27);

    const namedSpots = [
      { x: -8.1, z: 25.3, jp: '佐野駅前', en: 'Sano Station' },
      { x: -20.0, z: 198.0, jp: '市役所前', en: 'City Hall' },
      { x: -44.5, z: 310.1, jp: '佐野駅入口', en: 'Sanoeki Iriguchi' },
      { x: -138.3, z: 306.0, jp: '高砂町', en: 'Takasagocho' },
      { x: -239.8, z: 301.3, jp: '大町', en: 'Omachi' },
      { x: -352.7, z: 296.6, jp: '本町', en: 'Honcho' },
      { x: -56.5, z: 544.3, jp: '金井上町', en: 'Kanai Kamicho' },
      { x: -576.0, z: 498.0, jp: '厄除け大師前', en: 'Yakuyoke Daishi' },
      { x: -332.3, z: -313.4, jp: '天神町', en: 'Tenjincho' },
      { x: 283.7, z: 325.6, jp: '佐野東高校入口', en: 'Sano Higashi HS' },
    ];

    const findIntersectionLabel = (ix, iz) => {
      let best = null;
      let bestD = 32;
      for (const s of namedSpots) {
        const d = Math.hypot(ix - s.x, iz - s.z);
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
      return best;
    };

    const cwGeom = new THREE.PlaneGeometry(1, 1);
    cwGeom.rotateX(-Math.PI / 2);

    const dummy = new THREE.Object3D();
    const cwCount = intersections.length * 4;
    const cwInst = new THREE.InstancedMesh(cwGeom, this.materials.crosswalkMaterial, cwCount);
    cwInst.receiveShadow = true;
    cwInst.userData.skipGtao = true;

    const stopLineSpecs = [];
    const diamondSpecs = [];
    const sigTransforms = [];
    const controlCabinets = [];
    const plateSpecs = [];

    let cwIdx = 0;
    for (const it of intersections) {
      const rOffset = Math.max(5.5, it.width * 0.52);
      const cwW = Math.min(11.0, Math.max(5.2, it.width * 0.68));
      const cwD = 3.4;

      for (let side = 0; side < 4; side++) {
        const ang = it.angle + side * (Math.PI * 0.5);
        const cx = it.x + Math.cos(ang) * rOffset;
        const cz = it.z + Math.sin(ang) * rOffset;
        if (isInsideSouthExitPlaza(cx, cz)) continue;
        const cy = this.terrain.getHeightAt(cx, cz) + 0.088;

        dummy.position.set(cx, cy, cz);
        dummy.rotation.set(0, -ang + Math.PI * 0.5, 0);
        dummy.scale.set(cwW, 1, cwD);
        dummy.updateMatrix();
        cwInst.setMatrixAt(cwIdx++, dummy.matrix);

        // Crisp white 0.45m Stop Line (停止線) 2.2m behind the crosswalk on the left-hand approach lane
        const stopDist = rOffset + cwD * 0.5 + 2.2;
        const laneOff = cwW * 0.25;
        const lx = it.x + Math.cos(ang) * stopDist + Math.cos(ang - Math.PI * 0.5) * laneOff;
        const lz = it.z + Math.sin(ang) * stopDist + Math.sin(ang - Math.PI * 0.5) * laneOff;
        if (!isInsideSouthExitPlaza(lx, lz)) {
          stopLineSpecs.push({ x: lx, z: lz, yaw: -ang + Math.PI * 0.5, w: cwW * 0.46 });
        }

        // ◇ Pedestrian crosswalk advance diamond 11m ahead of major crosswalks
        if (it.width >= 12.0) {
          const diamDist = rOffset + cwD * 0.5 + 11.5;
          const dx = it.x + Math.cos(ang) * diamDist + Math.cos(ang - Math.PI * 0.5) * laneOff;
          const dz = it.z + Math.sin(ang) * diamDist + Math.sin(ang - Math.PI * 0.5) * laneOff;
          if (!isInsideSouthExitPlaza(dx, dz)) {
            diamondSpecs.push({ x: dx, z: dz, yaw: -ang + Math.PI * 0.5 });
          }
        }
      }

      const distStation = Math.hypot(it.x, it.z - 160);
      const distDaishi = Math.hypot(it.x - -588, it.z - 532);
      const label = findIntersectionLabel(it.x, it.z);
      if (distStation < 560 || distDaishi < 170 || label) {
        for (let dir = 0; dir < 2; dir++) {
          const isEW = dir === 1;
          const ang = it.angle + (isEW ? Math.PI * 0.5 : 0);
          const px = it.x + Math.cos(ang) * (rOffset + 1.85) + Math.cos(ang + Math.PI * 0.5) * (cwW * 0.54);
          const pz = it.z + Math.sin(ang) * (rOffset + 1.85) + Math.sin(ang + Math.PI * 0.5) * (cwW * 0.54);
          if (isInsideSouthExitPlaza(px, pz)) continue;
          // Skip redundant cantilevered pole right at Ekimae-dori north entrance (handled by authentic span-wire gantry below)
          if (Math.abs(it.x - -8.09) < 3 && Math.abs(it.z - 25.34) < 3) continue;
          const py = this.terrain.getHeightAt(px, pz);
          const yaw = -ang + Math.PI * 0.5;
          sigTransforms.push({ x: px, y: py, z: pz, yaw, isEW });

          if (label && dir === 0) {
            plateSpecs.push({ x: px, y: py + 5.2, z: pz, yaw, jp: label.jp, en: label.en });
          }
          if (dir === 1 && it.width >= 12.5) {
            controlCabinets.push({
              x: px + Math.cos(ang + Math.PI * 0.5) * 0.72,
              z: pz + Math.sin(ang + Math.PI * 0.5) * 0.72,
              yaw,
            });
          }
        }
      }
    }

    cwInst.count = cwIdx;
    cwInst.instanceMatrix.needsUpdate = true;
    this.group.add(cwInst);

    // Build all 12 in-bounds railway level crossings (踏切) and register their stop lines
    this._buildRailwayCrossings(stopLineSpecs);

    // Merged Stop Lines (停止線) + Pedestrian Crosswalk Advance Diamonds (◇) -> 1 Mesh!
    if (stopLineSpecs.length > 0 || diamondSpecs.length > 0) {
      const markTex = createRoadMarkingsAtlas();
      const markParts = [];
      const stopBase = new THREE.PlaneGeometry(1, 0.45);
      stopBase.rotateX(-Math.PI / 2);
      remapGeometryUV(stopBase, 0.04, 0.04, 0.46, 0.96);

      stopLineSpecs.forEach((sl) => {
        const sy = this.terrain.getHeightAt(sl.x, sl.z) + 0.09;
        dummy.position.set(sl.x, sy, sl.z);
        dummy.rotation.set(0, sl.yaw, 0);
        dummy.scale.set(sl.w, 1, 1);
        dummy.updateMatrix();
        const g = prepForMerge(stopBase, { withUV: true });
        g.applyMatrix4(dummy.matrix);
        markParts.push(g);
      });
      stopBase.dispose();

      const diamBase = new THREE.PlaneGeometry(1.4, 3.6);
      diamBase.rotateX(-Math.PI / 2);
      remapGeometryUV(diamBase, 0.52, 0.02, 0.98, 0.98);
      diamondSpecs.forEach((ds) => {
        const dy = this.terrain.getHeightAt(ds.x, ds.z) + 0.09;
        dummy.position.set(ds.x, dy, ds.z);
        dummy.rotation.set(0, ds.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const g = prepForMerge(diamBase, { withUV: true });
        g.applyMatrix4(dummy.matrix);
        markParts.push(g);
      });
      diamBase.dispose();

      const markMesh = new THREE.Mesh(
        mergeGeometries(markParts, false),
        new THREE.MeshBasicMaterial({ map: markTex, transparent: true, depthWrite: false }),
      );
      markParts.forEach((g) => g.dispose());
      markMesh.userData.skipGtao = true;
      this.group.add(markMesh);
    }

    if (sigTransforms.length > 0) {
      // Build lean per-signal template geometries merged into shared static metal & double-matte buckets
      const poleParts = [];
      const post = new THREE.CylinderGeometry(0.088, 0.145, 5.75, 8);
      post.translate(0, 2.875, 0);
      poleParts.push(createColoredGeomClone(post, '#78808a'));
      post.dispose();

      const baseCollar = new THREE.CylinderGeometry(0.19, 0.24, 0.42, 8);
      baseCollar.translate(0, 0.21, 0);
      poleParts.push(createColoredGeomClone(baseCollar, '#78808a'));
      baseCollar.dispose();

      const cap = new THREE.SphereGeometry(0.1, 6, 4);
      cap.translate(0, 5.78, 0);
      poleParts.push(createColoredGeomClone(cap, '#78808a'));
      cap.dispose();

      const armCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 4.95, 0),
        new THREE.Vector3(-0.65, 5.38, 0),
        new THREE.Vector3(-2.65, 5.26, 0),
      );
      const armGeo = new THREE.TubeGeometry(armCurve, 7, 0.056, 6, false);
      poleParts.push(createColoredGeomClone(armGeo, '#78808a'));
      armGeo.dispose();

      const upperBrace = new THREE.BoxGeometry(2.35, 0.06, 0.06);
      upperBrace.translate(-1.18, 5.52, 0);
      poleParts.push(createColoredGeomClone(upperBrace, '#78808a'));
      upperBrace.dispose();

      const diag = new THREE.BoxGeometry(1.18, 0.052, 0.052);
      diag.rotateZ(0.45);
      diag.translate(-0.52, 4.96, 0);
      poleParts.push(createColoredGeomClone(diag, '#78808a'));
      diag.dispose();

      const pedBracketTop = new THREE.BoxGeometry(0.32, 0.055, 0.055);
      pedBracketTop.translate(0.16, 3.34, 0);
      poleParts.push(createColoredGeomClone(pedBracketTop, '#78808a'));
      pedBracketTop.dispose();

      const pedBracketBot = new THREE.BoxGeometry(0.32, 0.055, 0.055);
      pedBracketBot.translate(0.16, 2.74, 0);
      poleParts.push(createColoredGeomClone(pedBracketBot, '#78808a'));
      pedBracketBot.dispose();

      const plateBackGeom = new THREE.BoxGeometry(1.36, 0.46, 0.04);
      plateBackGeom.translate(-1.95, 5.26, -0.17);
      poleParts.push(createColoredGeomClone(plateBackGeom, '#d7dde3'));
      plateBackGeom.dispose();

      const pushBoxGeom = new THREE.BoxGeometry(0.13, 0.24, 0.1);
      pushBoxGeom.translate(0.0, 1.15, 0.15);
      poleParts.push(createColoredGeomClone(pushBoxGeom, '#e6b822'));
      pushBoxGeom.dispose();

      const poleTemplate = mergeGeometries(poleParts, false);
      poleParts.forEach((g) => g.dispose());

      // Dark signal head housings + deep curved sun visors (庇)
      const hoodParts = [];
      const mainBox = new THREE.BoxGeometry(1.28, 0.4, 0.32);
      mainBox.translate(-1.95, 5.26, 0);
      hoodParts.push(createColoredGeomClone(mainBox, '#20242a'));
      mainBox.dispose();

      for (const lx of [-2.32, -1.95, -1.58]) {
        const visor = new THREE.CylinderGeometry(
          0.135,
          0.135,
          0.28,
          6,
          1,
          true,
          -Math.PI * 0.62,
          Math.PI * 1.24,
        );
        visor.rotateX(Math.PI * 0.5);
        visor.rotateZ(Math.PI);
        visor.translate(lx, 5.27, 0.22);
        hoodParts.push(createColoredGeomClone(visor, '#20242a'));
        visor.dispose();
      }

      const pedBox = new THREE.BoxGeometry(0.34, 0.74, 0.26);
      pedBox.translate(0.32, 3.04, 0.04);
      hoodParts.push(createColoredGeomClone(pedBox, '#20242a'));
      pedBox.dispose();

      for (const ly of [3.2, 2.88]) {
        const pVisor = new THREE.BoxGeometry(0.26, 0.03, 0.2);
        pVisor.translate(0.32, ly + 0.12, 0.22);
        hoodParts.push(createColoredGeomClone(pVisor, '#20242a'));
        pVisor.dispose();
      }

      const hoodTemplate = mergeGeometries(hoodParts, false);
      hoodParts.forEach((g) => g.dispose());

      // Build unified traffic & pedestrian signal lenses -> 1 single Mesh!
      const bulbBase = new THREE.SphereGeometry(0.115, 7, 4);
      remapGeometryUV(bulbBase, 0.02, 0.04, 0.31, 0.96);
      const pedGoBase = new THREE.PlaneGeometry(0.22, 0.24);
      remapGeometryUV(pedGoBase, 0.34, 0.02, 0.66, 0.98);
      const pedStopBase = new THREE.PlaneGeometry(0.22, 0.24);
      remapGeometryUV(pedStopBase, 0.67, 0.02, 0.99, 0.98);

      const lensParts = [];
      const pushLens = (tpl, colHex, lensId, ox, oy, oz, mat4) => {
        const g = prepForMerge(tpl, {
          withUV: true,
          withColor: true,
          colorHex: colHex,
          withLensId: true,
          lensId,
        });
        g.translate(ox, oy, oz);
        g.applyMatrix4(mat4);
        lensParts.push(g);
      };

      sigTransforms.forEach((s) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this._staticMetalGeoms.push(createColoredGeomClone(poleTemplate, '#ffffff', dummy.matrix));
        this._staticDoubleMatteGeoms.push(createColoredGeomClone(hoodTemplate, '#ffffff', dummy.matrix));

        const baseId = s.isEW ? 5 : 0;
        pushLens(bulbBase, '#26f59b', baseId + 0, -2.32, 5.26, 0.16, dummy.matrix);
        pushLens(bulbBase, '#ffc82e', baseId + 1, -1.95, 5.26, 0.16, dummy.matrix);
        pushLens(bulbBase, '#ff3b30', baseId + 2, -1.58, 5.26, 0.16, dummy.matrix);
        pushLens(pedStopBase, '#ff3b30', baseId + 3, 0.32, 3.2, 0.175, dummy.matrix);
        pushLens(pedGoBase, '#22f295', baseId + 4, 0.32, 2.88, 0.175, dummy.matrix);
      });

      // Authentic Ekimae-dori traffic signals (t05701.jpg at z=33.2: east-pole cantilevered horizontal arm + west-pole diagonal guy-wires; t05705.jpg at z=165.3)
      const spanGantries = [
        { z: 33.2, halfSpan: 8.6, isEW: false, isStationMouth: true },
        { z: 165.3, halfSpan: 8.6, isEW: false, isStationMouth: false },
      ];
      const spPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.75, 8);
      spPoleGeo.translate(0, 3.375, 0);
      const spHeadGeo = new THREE.BoxGeometry(1.24, 0.38, 0.3);
      const spRibGeo = new THREE.BoxGeometry(0.06, 0.34, 0.08);
      const spBracketGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.42, 6);
      const spVisorGeo = new THREE.CylinderGeometry(
        0.13,
        0.13,
        0.24,
        6,
        1,
        true,
        -Math.PI * 0.62,
        Math.PI * 1.24,
      );
      spVisorGeo.rotateX(Math.PI * 0.5);
      spVisorGeo.rotateZ(Math.PI);

      for (const sg of spanGantries) {
        const cx = ekimaeCenterX(sg.z);
        const wx = cx - sg.halfSpan;
        const ex = cx + sg.halfSpan;
        const wy = this.terrain.getHeightAt(wx, sg.z);
        const ey = this.terrain.getHeightAt(ex, sg.z);
        const topY = Math.max(wy, ey) + 6.45;
        const midWireY = Math.max(wy, ey) + 5.75;

        // Flanking dark-grey steel poles
        for (const [px, py] of [
          [wx, wy],
          [ex, ey],
        ]) {
          dummy.position.set(px, py, sg.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this._staticMetalGeoms.push(createColoredGeomClone(spPoleGeo, '#50565e', dummy.matrix));
        }

        if (sg.isStationMouth) {
          // t05701.jpg: left (east, +X) dark-grey pole has a cantilevered horizontal arm holding
          // the single horizontal 3-light LED head; right (west, -X) pole carries diagonal guy-wire span cables!
          const headX = cx + 2.85;
          const armEndX = headX - 0.95;
          const armLen = ex - armEndX;
          const armMidX = (ex + armEndX) * 0.5;
          const armY = midWireY + 0.06;

          const armMainGeo = new THREE.CylinderGeometry(0.068, 0.092, armLen, 8);
          armMainGeo.rotateZ(Math.PI * 0.5);
          dummy.position.set(armMidX, armY, sg.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this._staticMetalGeoms.push(createColoredGeomClone(armMainGeo, '#50565e', dummy.matrix));
          armMainGeo.dispose();

          // Upper tapered truss brace on the cantilevered arm
          const braceLen = ex - (armEndX + 0.85);
          const braceGeo = new THREE.CylinderGeometry(0.04, 0.052, braceLen, 6);
          braceGeo.rotateZ(Math.PI * 0.5);
          dummy.position.set((ex + armEndX + 0.85) * 0.5, armY + 0.34, sg.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this._staticMetalGeoms.push(createColoredGeomClone(braceGeo, '#585f68', dummy.matrix));
          braceGeo.dispose();

          // Tension stays & ground-anchored guy-wires (every endpoint meets a real steel arm, pole, or ground cleat!)
          const addGroundAnchor = (ax, az) => {
            const ay = this.terrain.getHeightAt(ax, az);
            const ag = new THREE.CylinderGeometry(0.05, 0.072, 0.22, 6);
            ag.translate(ax, ay + 0.11, az);
            this._staticMetalGeoms.push(createColoredGeomClone(ag, '#464d56'));
            ag.dispose();
            return ay + 0.18;
          };
          const aW1Y = addGroundAnchor(wx - 1.9, sg.z + 3.1);
          const aW2Y = addGroundAnchor(wx - 2.3, sg.z - 2.6);
          const aE1Y = addGroundAnchor(ex + 1.6, sg.z + 2.8);
          this._extraWireVerts.push(
            wx,
            topY,
            sg.z,
            armEndX,
            armY + 0.04,
            sg.z,
            wx,
            topY - 0.08,
            sg.z,
            headX,
            armY + 0.34,
            sg.z,
            wx,
            midWireY - 0.1,
            sg.z,
            armEndX + 0.85,
            armY + 0.04,
            sg.z,
            wx,
            topY - 0.18,
            sg.z,
            wx - 1.9,
            aW1Y,
            sg.z + 3.1,
            wx,
            midWireY + 0.18,
            sg.z,
            wx - 2.3,
            aW2Y,
            sg.z - 2.6,
            ex,
            topY - 0.12,
            sg.z,
            ex + 1.6,
            aE1Y,
            sg.z + 2.8,
            // Vertical arm-to-head mounting stays
            headX - 0.34,
            armY + 0.34,
            sg.z,
            headX - 0.34,
            midWireY - 0.18,
            sg.z,
            headX + 0.34,
            armY + 0.34,
            sg.z,
            headX + 0.34,
            midWireY - 0.18,
            sg.z,
          );

          // Single horizontal 3-light LED head facing north (-Z) toward Station Plaza
          dummy.position.set(headX, midWireY - 0.24, sg.z);
          dummy.rotation.set(0, Math.PI, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          const m4 = dummy.matrix.clone();
          this._staticDoubleMatteGeoms.push(createColoredGeomClone(spHeadGeo, '#262b32', m4));
          // Subtle ribbed rear housing details + mounting brackets (never a flat featureless box)
          for (const rx of [-0.46, -0.22, 0.0, 0.22, 0.46]) {
            const rg = createColoredGeomClone(spRibGeo, '#383e46');
            rg.translate(rx, 0, -0.17);
            rg.applyMatrix4(m4);
            this._staticDoubleMatteGeoms.push(rg);
          }
          for (const bx of [-0.34, 0.34]) {
            const br = createColoredGeomClone(spBracketGeo, '#4d545d');
            br.translate(bx, 0.3, 0);
            br.applyMatrix4(m4);
            this._staticMetalGeoms.push(br);
          }
          const baseId = sg.isEW ? 5 : 0;
          const lenses = [
            { lx: -0.37, col: '#26f59b', id: baseId + 0 },
            { lx: 0.0, col: '#ffc82e', id: baseId + 1 },
            { lx: 0.37, col: '#ff3b30', id: baseId + 2 },
          ];
          for (const ln of lenses) {
            const vg = createColoredGeomClone(spVisorGeo, '#1d2127');
            vg.translate(ln.lx, 0.02, 0.21);
            vg.applyMatrix4(m4);
            this._staticDoubleMatteGeoms.push(vg);
            pushLens(bulbBase, ln.col, ln.id, ln.lx, 0, 0.155, m4);
          }
        } else {
          // Horizontal steel span wires & ground-anchored down-guys (merged into wireLines draw call)
          const addSpanAnchor = (ax, az) => {
            const ay = this.terrain.getHeightAt(ax, az);
            const ag = new THREE.CylinderGeometry(0.05, 0.072, 0.22, 6);
            ag.translate(ax, ay + 0.11, az);
            this._staticMetalGeoms.push(createColoredGeomClone(ag, '#464d56'));
            ag.dispose();
            return ay + 0.18;
          };
          const aSWY = addSpanAnchor(wx - 1.6, sg.z + 2.8);
          const aSEY = addSpanAnchor(ex + 1.6, sg.z + 2.8);
          this._extraWireVerts.push(
            wx,
            topY,
            sg.z,
            ex,
            topY,
            sg.z,
            wx,
            midWireY,
            sg.z,
            ex,
            midWireY,
            sg.z,
            wx,
            topY - 0.15,
            sg.z,
            wx + sg.halfSpan * 0.45,
            midWireY + 0.05,
            sg.z,
            ex,
            topY - 0.15,
            sg.z,
            ex - sg.halfSpan * 0.45,
            midWireY + 0.05,
            sg.z,
            wx,
            midWireY + 0.5,
            sg.z,
            wx - 1.6,
            aSWY,
            sg.z + 2.8,
            ex,
            midWireY + 0.5,
            sg.z,
            ex + 1.6,
            aSEY,
            sg.z + 2.8,
          );

          // Dual 3-light LED heads facing north (from Station Plaza) and south (approaching station)
          const headOffsets = [
            { x: cx + 2.85, yaw: Math.PI },
            { x: cx - 2.85, yaw: 0 },
          ];
          for (const hd of headOffsets) {
            this._extraWireVerts.push(
              hd.x - 0.35,
              topY,
              sg.z,
              hd.x - 0.35,
              midWireY - 0.18,
              sg.z,
              hd.x + 0.35,
              topY,
              sg.z,
              hd.x + 0.35,
              midWireY - 0.18,
              sg.z,
            );
            dummy.position.set(hd.x, midWireY - 0.32, sg.z);
            dummy.rotation.set(0, hd.yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            const m4 = dummy.matrix.clone();
            this._staticDoubleMatteGeoms.push(createColoredGeomClone(spHeadGeo, '#262b32', m4));
            for (const rx of [-0.46, -0.22, 0.0, 0.22, 0.46]) {
              const rg = createColoredGeomClone(spRibGeo, '#383e46');
              rg.translate(rx, 0, -0.17);
              rg.applyMatrix4(m4);
              this._staticDoubleMatteGeoms.push(rg);
            }
            const baseId = sg.isEW ? 5 : 0;
            const lenses = [
              { lx: -0.37, col: '#26f59b', id: baseId + 0 },
              { lx: 0.0, col: '#ffc82e', id: baseId + 1 },
              { lx: 0.37, col: '#ff3b30', id: baseId + 2 },
            ];
            for (const ln of lenses) {
              const vg = createColoredGeomClone(spVisorGeo, '#1d2127');
              vg.translate(ln.lx, 0.02, 0.21);
              vg.applyMatrix4(m4);
              this._staticDoubleMatteGeoms.push(vg);
              pushLens(bulbBase, ln.col, ln.id, ln.lx, 0, 0.155, m4);
            }
          }
        }
      }
      spPoleGeo.dispose();
      spHeadGeo.dispose();
      spRibGeo.dispose();
      spBracketGeo.dispose();
      spVisorGeo.dispose();

      poleTemplate.dispose();
      hoodTemplate.dispose();
      bulbBase.dispose();
      pedGoBase.dispose();
      pedStopBase.dispose();

      if (lensParts.length > 0) {
        const mergedLenses = mergeGeometries(lensParts, false);
        lensParts.forEach((g) => g.dispose());
        const lensMesh = new THREE.Mesh(mergedLenses, this.signalLensMat);
        this.group.add(lensMesh);
      }

      // Grey roadside signal control cabinets (信号制御機) -> merged into static metal bucket
      if (controlCabinets.length > 0) {
        const cabGeom = new THREE.BoxGeometry(0.68, 1.38, 0.44);
        cabGeom.translate(0, 0.69, 0);
        controlCabinets.forEach((cb) => {
          const cy = this.terrain.getHeightAt(cb.x, cb.z);
          dummy.position.set(cb.x, cy, cb.z);
          dummy.rotation.set(0, cb.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this._staticMetalGeoms.push(createColoredGeomClone(cabGeom, '#8f969e', dummy.matrix));
        });
        cabGeom.dispose();
      }

      // Blue-and-white Japanese intersection name plates -> 1 single atlas Mesh!
      if (plateSpecs.length > 0) {
        const plateTexList = plateSpecs.map((ps) => createIntersectionPlateTexture(ps.jp, ps.en));
        const plateCols = 2;
        const plateRows = Math.ceil(plateSpecs.length / plateCols);
        const plateAtlas = packCanvasAtlas(plateTexList, plateCols, plateRows, 512, 128);
        const plateFaceMat = new THREE.MeshStandardMaterial({
          map: plateAtlas.texture,
          roughness: 0.42,
          metalness: 0.1,
          emissive: '#dbe8f8',
          emissiveMap: plateAtlas.texture,
          emissiveIntensity: 0.08,
        });

        const plateBoxGeo = new THREE.BoxGeometry(1.18, 0.31, 0.045);
        const plateFaceGeo = new THREE.PlaneGeometry(1.18, 0.31);
        const plateFaceParts = [];

        plateSpecs.forEach((ps, i) => {
          dummy.position.set(ps.x, ps.y - 0.56, ps.z);
          dummy.rotation.set(0, ps.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.translateX(-0.98);
          dummy.updateMatrix();

          this._staticMetalGeoms.push(createColoredGeomClone(plateBoxGeo, '#d8dee6', dummy.matrix));

          const [u0, v0, u1, v1] = plateAtlas.getTileUV(i);
          for (const side of [1, -1]) {
            const fg = prepForMerge(plateFaceGeo, { withUV: true });
            remapGeometryUV(fg, u0, v0, u1, v1);
            if (side === -1) fg.rotateY(Math.PI);
            fg.translate(0, 0, side * 0.024);
            fg.applyMatrix4(dummy.matrix);
            plateFaceParts.push(fg);
          }
        });
        plateBoxGeo.dispose();
        plateFaceGeo.dispose();

        const plateMesh = new THREE.Mesh(mergeGeometries(plateFaceParts, false), plateFaceMat);
        plateFaceParts.forEach((g) => g.dispose());
        this.group.add(plateMesh);
      }
    }

    // Authentic MLIT blue Japanese highway direction signs (青看・道路案内標識) -> 1 atlas Mesh!
    const blueSigns = [
      {
        x: -22.5,
        z: 174.5,
        yaw: 0.0,
        ahead: '佐野駅',
        left: '城山公園',
        right: '厄除け大師',
        shieldCenter: '215',
        shieldRight: '67',
      },
      {
        x: -31.0,
        z: 294.5,
        yaw: -0.22,
        ahead: '佐野駅',
        left: '厄除け大師',
        right: '国道50号',
        shieldCenter: '215',
        shieldLeft: '67',
        shieldRight: '50',
      },
      {
        x: -226.5,
        z: 291.5,
        yaw: -1.54,
        ahead: '足利',
        left: '佐野厄除け大師',
        right: '佐野駅',
        shieldLeft: '67',
        shieldRight: '215',
      },
      {
        x: -588.0,
        z: 527.5,
        yaw: -0.78,
        ahead: '佐野厄除け大師',
        left: '国道50号',
        right: '佐野駅',
        shieldLeft: '50',
        shieldRight: '67',
      },
    ];

    const blueTexList = blueSigns.map((bs) => createBlueDirectionSignTexture(bs));
    const blueAtlas = packCanvasAtlas(blueTexList, 2, 2, 512, 256);
    const blueFaceMat = new THREE.MeshStandardMaterial({
      map: blueAtlas.texture,
      roughness: 0.36,
      metalness: 0.18,
      emissive: '#4c7fb8',
      emissiveMap: blueAtlas.texture,
      emissiveIntensity: 0.06,
    });

    const postGeo = new THREE.CylinderGeometry(0.09, 0.115, 5.4, 7);
    postGeo.translate(0, 2.7, 0);
    const boardBackGeo = new THREE.BoxGeometry(3.4, 1.72, 0.09);
    const boardFaceGeo = new THREE.PlaneGeometry(3.4, 1.72);
    const blueFaceParts = [];

    blueSigns.forEach((bs, i) => {
      const by = this.terrain.getHeightAt(bs.x, bs.z);
      dummy.position.set(bs.x, by, bs.z);
      dummy.rotation.set(0, bs.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const baseMat = dummy.matrix.clone();

      for (const ox of [-1.05, 1.05]) {
        const pg = createColoredGeomClone(postGeo, '#78808a');
        pg.translate(ox, 0, 0);
        pg.applyMatrix4(baseMat);
        this._staticMetalGeoms.push(pg);
      }

      const bg = createColoredGeomClone(boardBackGeo, '#b4bcc4');
      bg.translate(0, 4.75, 0.09);
      bg.applyMatrix4(baseMat);
      this._staticMetalGeoms.push(bg);

      const [u0, v0, u1, v1] = blueAtlas.getTileUV(i);
      const fg = prepForMerge(boardFaceGeo, { withUV: true });
      remapGeometryUV(fg, u0, v0, u1, v1);
      fg.translate(0, 4.75, 0.138);
      fg.applyMatrix4(baseMat);
      blueFaceParts.push(fg);
    });
    postGeo.dispose();
    boardBackGeo.dispose();
    boardFaceGeo.dispose();

    const blueFaceMesh = new THREE.Mesh(mergeGeometries(blueFaceParts, false), blueFaceMat);
    blueFaceParts.forEach((g) => g.dispose());
    blueFaceMesh.receiveShadow = true;
    this.group.add(blueFaceMesh);

    // Exact Ekimae-dori regulatory sign poles (t05701.jpg: vertical triple round stack + 県道215 shield + bike/ped)
    const signStacks = [
      // North entrance east sidewalk (exact match to t05701.jpg left side looking south)
      { x: 4.8, z: 36.0, yaw: Math.PI, includeRoute215: true, includeBikePed: true },
      { x: -16.8, z: 36.2, yaw: Math.PI, includeRoute215: false, includeBikePed: false },
      // Mid-boulevard approach to Gion-dori
      { x: -0.9, z: 158.0, yaw: Math.PI, includeRoute215: true, includeBikePed: true },
      { x: -19.2, z: 158.5, yaw: 0, includeRoute215: false, includeBikePed: true },
      // South approach toward Sanoeki Iriguchi
      { x: -18.5, z: 286.0, yaw: Math.PI, includeRoute215: true, includeBikePed: false },
    ];
    const rPoleGeo = new THREE.CylinderGeometry(0.048, 0.056, 4.35, 7);
    rPoleGeo.translate(0, 2.175, 0);
    const auxPlateGeo = new THREE.BoxGeometry(0.32, 0.14, 0.025);
    const backDiscGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.02, 12);
    backDiscGeo.rotateX(Math.PI * 0.5);

    for (const ss of signStacks) {
      if (isInsideSouthExitPlaza(ss.x, ss.z)) continue;
      const sy = this.terrain.getHeightAt(ss.x, ss.z);
      dummy.position.set(ss.x, sy, ss.z);
      dummy.rotation.set(0, ss.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const m4 = dummy.matrix.clone();

      this._staticMetalGeoms.push(createColoredGeomClone(rPoleGeo, '#6f767e', m4));

      // Vertical triple round sign: top=40 (tile 6), mid=駐停車禁止 (tile 7), bot=駐車禁止 (tile 8)
      const roundDefs = [
        { tile: 6, y: 3.92 },
        { tile: 7, y: 3.24 },
        { tile: 8, y: 2.56 },
      ];
      for (const rd of roundDefs) {
        const bd = createColoredGeomClone(backDiscGeo, '#c0c6cc');
        bd.translate(0, rd.y, 0.03);
        bd.applyMatrix4(m4);
        this._staticMetalGeoms.push(bd);
        this._addSignQuad(rd.tile, 0.62, 0.62, m4, 0, rd.y, 0.05);
        this._addSignQuad(rd.tile, 0.62, 0.62, m4, 0, rd.y, 0.01, Math.PI);
      }
      // Small white regulatory auxiliary plate between signs
      const ap = createColoredGeomClone(auxPlateGeo, '#e8ecf0');
      ap.translate(0, 2.9, 0.035);
      ap.applyMatrix4(m4);
      this._staticMetalGeoms.push(ap);

      // Adjacent blue hexagonal 県道 215 route shield (tile 9)
      if (ss.includeRoute215) {
        const sideM = m4.clone().multiply(new THREE.Matrix4().makeTranslation(-0.92, 0, 0.25));
        const sp2 = createColoredGeomClone(rPoleGeo, '#6f767e');
        sp2.scale(1, 0.8, 1);
        sp2.applyMatrix4(sideM);
        this._staticMetalGeoms.push(sp2);
        this._addSignQuad(9, 0.56, 0.62, sideM, 0, 2.75, 0.045);
        this._addSignQuad(9, 0.56, 0.62, sideM, 0, 2.75, -0.045, Math.PI);
      }
      // Small blue circular bike/pedestrian sign (tile 10)
      if (ss.includeBikePed) {
        const bx = ss.includeRoute215 ? 0.68 : -0.58;
        this._addSignQuad(10, 0.48, 0.48, m4, bx, 2.86, 0.045);
        this._addSignQuad(10, 0.48, 0.48, m4, bx, 2.86, -0.02, Math.PI);
      }
    }
    rPoleGeo.dispose();
    auxPlateGeo.dispose();
    backDiscGeo.dispose();
  }

  // --------------------------------------------------------------------------
  // 1b. 12 In-Bounds Japanese Railway Level Crossings (踏切)
  // --------------------------------------------------------------------------
  _buildRailwayCrossings(stopLineSpecs) {
    const fallbackCrossings = [
      {
        id: 'rc_02',
        x: -267.87,
        z: -310.5,
        road_width_m: 6.5,
        rail_yaw_rad: -1.6389,
        road_yaw_rad: -3.1084,
        gate_type: 'standard_bar',
      },
      {
        id: 'rc_03',
        x: -226.99,
        z: -180.86,
        road_width_m: 6.5,
        rail_yaw_rad: -2.1939,
        road_yaw_rad: -1.5743,
        gate_type: 'standard_bar',
      },
      {
        id: 'rc_04',
        x: -114.94,
        z: -82.3,
        road_width_m: 6.5,
        rail_yaw_rad: -2.7437,
        road_yaw_rad: 2.0647,
        gate_type: 'standard_bar',
      },
      {
        id: 'rc_05',
        x: -714.68,
        z: -17.28,
        road_width_m: 12.8,
        rail_yaw_rad: -0.0367,
        road_yaw_rad: -1.5656,
        gate_type: 'wide_double_bar',
      },
      {
        id: 'rc_06',
        x: -484.33,
        z: -25.88,
        road_width_m: 6.5,
        rail_yaw_rad: -0.0367,
        road_yaw_rad: 1.6266,
        gate_type: 'standard_bar',
      },
      {
        id: 'rc_07',
        x: -345.34,
        z: -31.85,
        road_width_m: 12.8,
        rail_yaw_rad: -0.0436,
        road_yaw_rad: -1.5272,
        gate_type: 'wide_double_bar',
      },
      {
        id: 'rc_08',
        x: -230.66,
        z: -38.15,
        road_width_m: 6.5,
        rail_yaw_rad: -0.0698,
        road_yaw_rad: 1.583,
        gate_type: 'standard_bar',
      },
      {
        id: 'rc_09',
        x: 251.93,
        z: -54.48,
        road_width_m: 6.5,
        rail_yaw_rad: -0.0297,
        road_yaw_rad: -1.5289,
        gate_type: 'standard_bar',
      },
      {
        id: 'rc_10',
        x: 253.45,
        z: -90.1,
        road_width_m: 6.5,
        rail_yaw_rad: 2.8554,
        road_yaw_rad: -1.5289,
        gate_type: 'standard_bar',
      },
      {
        id: 'rc_11',
        x: 415.8,
        z: -60.39,
        road_width_m: 6.5,
        rail_yaw_rad: -0.0349,
        road_yaw_rad: 1.5167,
        gate_type: 'standard_bar',
      },
      {
        id: 'rc_12',
        x: 410.79,
        z: -165.41,
        road_width_m: 6.5,
        rail_yaw_rad: 2.8972,
        road_yaw_rad: 1.5237,
        gate_type: 'standard_bar',
      },
      {
        id: 'rc_13',
        x: 318.99,
        z: 749.56,
        road_width_m: 12.8,
        rail_yaw_rad: -0.3456,
        road_yaw_rad: 1.1781,
        gate_type: 'wide_double_bar',
      },
    ];

    const crossings =
      Array.isArray(this.meta.railwayCrossings) && this.meta.railwayCrossings.length > 0
        ? this.meta.railwayCrossings.filter((c) => c.inside_bounds !== false)
        : fallbackCrossings;

    const dummy = new THREE.Object3D();
    const mastGeo = new THREE.CylinderGeometry(0.072, 0.088, 4.2, 8);
    mastGeo.translate(0, 2.1, 0);
    const baseBoxGeo = new THREE.BoxGeometry(0.42, 0.9, 0.36);
    baseBoxGeo.translate(0, 0.45, 0);
    const crossBladeGeo = new THREE.BoxGeometry(1.02, 0.14, 0.036);
    const crossBorderGeo = new THREE.BoxGeometry(1.06, 0.18, 0.022);
    const hoodGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.22, 8);
    hoodGeo.rotateX(Math.PI * 0.5);
    const lensGeo = new THREE.CircleGeometry(0.108, 8);
    const arrowBoxGeo = new THREE.BoxGeometry(0.56, 0.22, 0.16);
    const emBoxGeo = new THREE.BoxGeometry(0.24, 0.32, 0.18);
    const deckGeo = new THREE.BoxGeometry(1.0, 0.06, 4.4);
    const curbBlockGeo = new THREE.BoxGeometry(0.32, 0.26, 0.65);

    for (const rc of crossings) {
      const rx = rc.x;
      const rz = rc.z;
      if (isInsideSouthExitPlaza(rx, rz)) continue;
      const roadW = rc.road_width_m || rc.roadWidth || 6.5;
      const roadYaw = rc.road_yaw_rad ?? rc.roadYaw ?? 0;
      const railYaw = rc.rail_yaw_rad ?? rc.railYaw ?? 0;
      const isWide = rc.gate_type === 'wide_double_bar' || roadW >= 11.0;

      const rtx = Math.cos(roadYaw);
      const rtz = Math.sin(roadYaw);
      const rnx = -rtz;
      const rnz = rtx;
      const halfW = roadW * 0.5;
      const shoulderDist = halfW + 1.15;
      const trackSideDist = 3.3;

      // Flush dark-charcoal concrete/timber flangeway crossing mat across road width
      const cy = this.terrain.getHeightAt(rx, rz);
      dummy.position.set(rx, cy + 0.062, rz);
      dummy.rotation.set(0, -railYaw, 0);
      dummy.scale.set(roadW + 0.4, 1, 1);
      dummy.updateMatrix();
      this._staticMatteGeoms.push(createColoredGeomClone(deckGeo, '#3c3e42', dummy.matrix));

      // Place yellow-and-black striped warning masts & raised barrier arms cleanly OUTSIDE road center
      const cornerDefs = isWide
        ? [
            { tSign: 1, nSign: -1, fullMast: true },
            { tSign: 1, nSign: 1, fullMast: false },
            { tSign: -1, nSign: 1, fullMast: true },
            { tSign: -1, nSign: -1, fullMast: false },
          ]
        : [
            { tSign: 1, nSign: -1, fullMast: true },
            { tSign: -1, nSign: 1, fullMast: true },
          ];

      for (const cd of cornerDefs) {
        const px = rx + rtx * trackSideDist * cd.tSign + rnx * shoulderDist * cd.nSign;
        const pz = rz + rtz * trackSideDist * cd.tSign + rnz * shoulderDist * cd.nSign;
        const py = this.terrain.getHeightAt(px, pz);
        // Face outward toward oncoming traffic
        const faceYaw = Math.atan2(rtx * cd.tSign, rtz * cd.tSign);

        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, faceYaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const m4 = dummy.matrix.clone();

        // Low yellow-black caution block on shoulder edge
        const cb = createColoredGeomClone(curbBlockGeo, '#e8b918');
        cb.translate(0, 0.13, 0.25);
        cb.applyMatrix4(m4);
        this._staticMatteGeoms.push(cb);

        // Motorized yellow gate housing (遮断機) offset slightly toward road edge
        const gateOffX = cd.nSign > 0 ? -0.32 : 0.32;
        const baseM = m4.clone().multiply(new THREE.Matrix4().makeTranslation(gateOffX, 0, -0.32));
        this._staticMetalGeoms.push(createColoredGeomClone(baseBoxGeo, '#e6b81c', baseM));

        // Raised/angled yellow-and-black striped barrier pole (遮断桿, angled ~76° upright so road stays walkable!)
        const armLen = isWide ? 4.4 : 3.7;
        const armGeo = new THREE.CylinderGeometry(0.032, 0.044, armLen, 6);
        armGeo.translate(0, armLen * 0.5, 0);
        const tiltDir = cd.nSign > 0 ? 0.22 : -0.22;
        armGeo.rotateZ(tiltDir);
        armGeo.translate(0, 0.88, 0.0);
        const ag = prepForMerge(armGeo, { withUV: true });
        ag.applyMatrix4(baseM);
        this._hazardGeoms.push(ag);
        armGeo.dispose();

        if (cd.fullMast) {
          // Striped warning mast
          const mg = prepForMerge(mastGeo, { withUV: true });
          mg.applyMatrix4(m4);
          this._hazardGeoms.push(mg);

          // White × crossbuck (踏切警標) with black border at h = 3.38m
          for (const ang of [Math.PI * 0.25, -Math.PI * 0.25]) {
            const bl = createColoredGeomClone(crossBladeGeo, '#f4f6f8');
            bl.rotateZ(ang);
            bl.translate(0, 3.38, 0.12);
            bl.applyMatrix4(m4);
            this._staticDoubleMatteGeoms.push(bl);
            const br = createColoredGeomClone(crossBorderGeo, '#1b1d20');
            br.rotateZ(ang);
            br.translate(0, 3.38, 0.105);
            br.applyMatrix4(m4);
            this._staticDoubleMatteGeoms.push(br);
          }

          // Twin round black hooded red LED warning lights at h = 2.66m (alternating flash!)
          for (const side of [-1, 1]) {
            const hg = createColoredGeomClone(hoodGeo, '#1d1f22');
            hg.translate(side * 0.24, 2.66, 0.12);
            hg.applyMatrix4(m4);
            this._staticMetalGeoms.push(hg);

            const lg = prepForMerge(lensGeo, { withUV: false });
            lg.translate(side * 0.24, 2.66, 0.235);
            lg.applyMatrix4(m4);
            if (side < 0) this._crossingRedLGeoms.push(lg);
            else this._crossingRedRGeoms.push(lg);
          }

          // Directional arrow LED box (列車進行方向指示器) with twin alternating red LED chevron lenses + bright yellow emergency button box
          const arb = createColoredGeomClone(arrowBoxGeo, '#22262b');
          arb.translate(0, 2.15, 0.1);
          arb.applyMatrix4(m4);
          this._staticMetalGeoms.push(arb);

          // Left '<' and Right '>' emissive red LED indicator lenses (zero extra draw calls via _crossingRedL/R!)
          const mkArrowTri = (dir) => {
            const shp = new THREE.Shape();
            shp.moveTo(dir * 0.085, 0);
            shp.lineTo(-dir * 0.045, 0.068);
            shp.lineTo(-dir * 0.045, -0.068);
            shp.closePath();
            return new THREE.ShapeGeometry(shp);
          };
          const leftArrow = mkArrowTri(-1);
          leftArrow.translate(-0.115, 2.15, 0.168);
          leftArrow.applyMatrix4(m4);
          this._crossingRedLGeoms.push(prepForMerge(leftArrow, { withUV: false }));
          leftArrow.dispose();

          const rightArrow = mkArrowTri(1);
          rightArrow.translate(0.115, 2.15, 0.168);
          rightArrow.applyMatrix4(m4);
          this._crossingRedRGeoms.push(prepForMerge(rightArrow, { withUV: false }));
          rightArrow.dispose();

          const emb = createColoredGeomClone(emBoxGeo, '#f0c419');
          emb.translate(0, 1.25, 0.14);
          emb.applyMatrix4(m4);
          this._staticMetalGeoms.push(emb);
        }
      }

      // Add white approach stop lines ~5.2m before each gate
      if (stopLineSpecs) {
        for (const tSign of [-1, 1]) {
          const sx = rx + rtx * 5.2 * tSign;
          const sz = rz + rtz * 5.2 * tSign;
          stopLineSpecs.push({ x: sx, z: sz, yaw: Math.atan2(rtx, rtz), w: roadW * 0.48 });
        }
      }
    }

    mastGeo.dispose();
    baseBoxGeo.dispose();
    crossBladeGeo.dispose();
    crossBorderGeo.dispose();
    hoodGeo.dispose();
    lensGeo.dispose();
    arrowBoxGeo.dispose();
    emBoxGeo.dispose();
    deckGeo.dispose();
    curbBlockGeo.dispose();
  }

  // --------------------------------------------------------------------------
  // 2. Concrete Utility Poles (電柱), Transformers & Catenary Power Lines (電線)
  // --------------------------------------------------------------------------
  _buildUtilityPolesAndPowerLines() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#9a9e9f', roughness: 0.88, metalness: 0.05 });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#565e66', metalness: 0.62, roughness: 0.42 });
    const transMat = new THREE.MeshStandardMaterial({ color: '#7e868d', roughness: 0.56, metalness: 0.45 });
    const guardTex = this._hazardTex;
    const guardMat = new THREE.MeshStandardMaterial({ map: guardTex, roughness: 0.55, metalness: 0.12 });

    // Authentic Sano pole corridors (avoiding underground-cabled Ekimae-dori & South Exit Plaza!)
    const lines = [
      // 例幣使街道 / 大町・本町・高砂町中央通り (dense BOTH sides matching t05813, t051101, t051202!)
      {
        pts: [
          [-755, 276.4],
          [-625, 279.0],
          [-505, 286.0],
          [-385, 294.2],
          [-354, 295.1],
          [-282, 298.9],
          [-238.6, 300.7],
          [-170.5, 303.1],
          [-137.8, 304.5],
          [-41.6, 309.8],
        ],
        side: -1,
        offset: 6.2,
        spacing: 28,
      },
      {
        pts: [
          [-755, 276.4],
          [-625, 279.0],
          [-505, 286.0],
          [-385, 294.2],
          [-354, 295.1],
          [-282, 298.9],
          [-238.6, 300.7],
          [-170.5, 303.1],
          [-137.8, 304.5],
        ],
        side: 1,
        offset: 6.4,
        spacing: 32,
      },
      // 高砂町中央通り east of Sanoeki Iriguchi (dense north & south poles, t05813.jpg)
      {
        pts: [
          [-20, 311.0],
          [71.7, 315.8],
          [182, 321.8],
          [283.7, 325.6],
        ],
        side: -1,
        offset: 6.2,
        spacing: 27,
      },
      {
        pts: [
          [-20, 311.0],
          [71.7, 315.8],
          [182, 321.8],
          [283.7, 325.6],
        ],
        side: 1,
        offset: 6.3,
        spacing: 30,
      },
      // ギオン通り (east of Ekimae-dori — stark contrast with undergrounded Ekimae-dori!)
      {
        pts: [
          [20, 165.3],
          [95, 168.0],
          [180, 171.5],
        ],
        side: -1,
        offset: 4.1,
        spacing: 25,
      },
      // ギオン小路
      {
        pts: [
          [-164.0, 200.0],
          [-167.0, 248.0],
          [-170.5, 292.0],
        ],
        side: 1,
        offset: 3.3,
        spacing: 24,
      },
      // 殿町通り (Tonomachi-dori)
      {
        pts: [
          [-230.4, -52],
          [-230.7, -21.5],
          [-231.6, 31.6],
          [-233.0, 82.3],
          [-237.7, 246.1],
          [-238.6, 294],
        ],
        side: 1,
        offset: 5.5,
        spacing: 29,
      },
      // 三日月通り (narrow shopping alley with service drops)
      {
        pts: [
          [-188.5, 312.0],
          [-185.5, 368.0],
          [-184.4, 422.0],
        ],
        side: 1,
        offset: 2.8,
        spacing: 26,
      },
      // 大正通り (east of South Exit Plaza, dense Showa wires, t05603.jpg)
      {
        pts: [
          [56, 25.0],
          [115, 23.5],
          [175, 22.8],
          [235, 22.5],
        ],
        side: -1,
        offset: 3.1,
        spacing: 24,
      },
      // 大町・金井上町 / 万町 south axis
      {
        pts: [
          [-44.0, 322.6],
          [-50.2, 428.2],
          [-56.5, 544.3],
          [-61.5, 628],
        ],
        side: 1,
        offset: 6.0,
        spacing: 30,
      },
      // 昭和通り & 大祝町通り（江戸街道） (north-south major corridor, t05210.jpg)
      {
        pts: [
          [-339.4, -144],
          [-346, 80],
          [-352.7, 290],
          [-358.0, 413],
          [-363.9, 529],
          [-369.7, 641.5],
          [-379, 800],
        ],
        side: -1,
        offset: 5.6,
        spacing: 30,
      },
      // 金井通り / 大師通り (east-west Daishi corridor)
      {
        pts: [
          [-780, 513.0],
          [-630.5, 521.0],
          [-518.8, 524.5],
          [-372, 529.0],
        ],
        side: -1,
        offset: 5.4,
        spacing: 28,
      },
      // Local side street approaching Yakuyoke Daishi (north-east side)
      {
        pts: [
          [-485, 430],
          [-530, 470],
          [-576, 498],
          [-625, 545],
        ],
        side: -1,
        offset: 5.6,
        spacing: 30,
      },
    ];

    const poles = [];
    const wireVerts = [];

    for (const ln of lines) {
      const sampled = samplePolyline(ln.pts, ln.spacing);
      const linePoles = [];
      for (const s of sampled) {
        const px = s.x + s.nx * ln.offset * ln.side;
        const pz = s.z + s.nz * ln.offset * ln.side;
        // Double-check underground boulevard exclusion & station rotary
        if (isUndergroundCabledBoulevard(px, pz)) continue;
        // Skip directly on top of main road intersection centers
        let skipIntersection = false;
        for (const it of this.meta.intersections || []) {
          if (Math.hypot(px - it.x, pz - it.z) < 9.5) {
            skipIntersection = true;
            break;
          }
        }
        if (skipIntersection) continue;
        const py = this.terrain.getHeightAt(px, pz);
        const h = 9.8 + ((poles.length * 17) % 10) * 0.1;
        const p = {
          x: px,
          y: py,
          z: pz,
          yaw: s.yaw,
          nx: s.nx,
          nz: s.nz,
          h,
          hasTrans: poles.length % 3 === 1,
          hasGuard: poles.length % 4 === 0,
        };
        poles.push(p);
        linePoles.push(p);
      }

      // Build sagging catenary power wires between consecutive poles on this corridor
      for (let i = 0; i < linePoles.length - 1; i++) {
        const a = linePoles[i];
        const b = linePoles[i + 1];
        const span = Math.hypot(b.x - a.x, b.z - a.z);
        if (span > 46 || span < 6) continue;
        if (isUndergroundCabledBoulevard((a.x + b.x) * 0.5, (a.z + b.z) * 0.5)) continue;

        // 3 top high-voltage wires + 2 lower service wires
        const strands = [
          { yOff: -0.35, side: -0.68, sag: 0.42 },
          { yOff: -0.35, side: 0.0, sag: 0.46 },
          { yOff: -0.35, side: 0.68, sag: 0.42 },
          { yOff: -1.65, side: -0.45, sag: 0.56 },
          { yOff: -1.65, side: 0.45, sag: 0.58 },
        ];
        const segs = 7;
        for (const st of strands) {
          const ax = a.x + a.nx * st.side;
          const az = a.z + a.nz * st.side;
          const ay = a.y + a.h + st.yOff;
          const bx = b.x + b.nx * st.side;
          const bz = b.z + b.nz * st.side;
          const by = b.y + b.h + st.yOff;
          const sagAmt = st.sag * (span / 30);

          let prevX = ax;
          let prevY = ay;
          let prevZ = az;
          for (let k = 1; k <= segs; k++) {
            const t = k / segs;
            const nx = THREE.MathUtils.lerp(ax, bx, t);
            const nz = THREE.MathUtils.lerp(az, bz, t);
            const ny = THREE.MathUtils.lerp(ay, by, t) - 4.0 * sagAmt * t * (1.0 - t);
            wireVerts.push(prevX, prevY, prevZ, nx, ny, nz);
            prevX = nx;
            prevY = ny;
            prevZ = nz;
          }
        }
      }
    }

    if (poles.length === 0) return;

    const dummy = new THREE.Object3D();

    // Tapered concrete pole shaft (normalized height 1.0 -> scaled to h) -> static matte bucket
    const shaftGeom = new THREE.CylinderGeometry(0.11, 0.21, 1.0, 8);
    shaftGeom.translate(0, 0.5, 0);

    // Crossarms + diagonal steel braces + porcelain insulators -> merged template into static metal bucket
    const armParts = [];
    const topArm = new THREE.BoxGeometry(1.75, 0.09, 0.09);
    topArm.translate(0, -0.35, 0);
    armParts.push(createColoredGeomClone(topArm, '#565e66'));
    topArm.dispose();
    const lowArm = new THREE.BoxGeometry(1.32, 0.075, 0.075);
    lowArm.translate(0, -1.65, 0);
    armParts.push(createColoredGeomClone(lowArm, '#565e66'));
    lowArm.dispose();
    for (const ix of [-0.68, 0.0, 0.68]) {
      const ins = new THREE.CylinderGeometry(0.045, 0.055, 0.14, 5);
      ins.translate(ix, -0.24, 0);
      armParts.push(createColoredGeomClone(ins, '#d4d8dc'));
      ins.dispose();
    }
    const brL = new THREE.BoxGeometry(0.75, 0.04, 0.04);
    brL.rotateZ(0.65);
    brL.translate(-0.34, -0.64, 0);
    armParts.push(createColoredGeomClone(brL, '#565e66'));
    brL.dispose();
    const brR = new THREE.BoxGeometry(0.75, 0.04, 0.04);
    brR.rotateZ(-0.65);
    brR.translate(0.34, -0.64, 0);
    armParts.push(createColoredGeomClone(brR, '#565e66'));
    brR.dispose();
    const armTemplate = mergeGeometries(armParts, false);
    armParts.forEach((g) => g.dispose());

    const transGeom = new THREE.CylinderGeometry(0.24, 0.24, 0.92, 8);
    transGeom.translate(0.32, -1.15, 0.08);

    const guardPoles = poles.filter((p) => p.hasGuard);
    const guardGeom = new THREE.CylinderGeometry(0.036, 0.036, 2.35, 6);
    guardGeom.rotateZ(0.28);
    guardGeom.translate(-0.52, 1.1, 0);
    const guardInst =
      guardPoles.length > 0 ? new THREE.InstancedMesh(guardGeom, guardMat, guardPoles.length) : null;
    if (guardInst) guardInst.castShadow = false;

    poles.forEach((p) => {
      dummy.position.set(p.x, p.y - 0.1, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(1, p.h, 1);
      dummy.updateMatrix();
      this._staticMatteGeoms.push(createColoredGeomClone(shaftGeom, '#9a9e9f', dummy.matrix));

      dummy.position.set(p.x, p.y + p.h - 0.1, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._staticMetalGeoms.push(createColoredGeomClone(armTemplate, '#ffffff', dummy.matrix));
      if (p.hasTrans) {
        this._staticMetalGeoms.push(createColoredGeomClone(transGeom, '#7e868d', dummy.matrix));
      }
    });
    shaftGeom.dispose();
    armTemplate.dispose();
    transGeom.dispose();

    if (guardInst) {
      guardPoles.forEach((p, i) => {
        dummy.position.set(p.x, p.y - 0.05, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        guardInst.setMatrixAt(i, dummy.matrix);
      });
      guardInst.instanceMatrix.needsUpdate = true;
      this.group.add(guardInst);
    }

    // Merge Ekimae-dori traffic signal horizontal span/guy wires into same 1-draw-call mesh!
    if (this._extraWireVerts && this._extraWireVerts.length > 0) {
      for (let i = 0; i < this._extraWireVerts.length; i++) {
        wireVerts.push(this._extraWireVerts[i]);
      }
      this._extraWireVerts.length = 0;
    }

    // Overhead sagging catenary power lines + signal span wires (1 single draw call!)
    if (wireVerts.length > 0) {
      const wireGeom = new THREE.BufferGeometry();
      wireGeom.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
      const wireMat = new THREE.LineBasicMaterial({ color: '#1b1e23', transparent: true, opacity: 0.86 });
      const wireLines = new THREE.LineSegments(wireGeom, wireMat);
      wireLines.frustumCulled = false;
      this.group.add(wireLines);
    }
  }

  // --------------------------------------------------------------------------
  // 3. Cast-Iron Manholes & Gutter Storm Drain Grates (グレーチング) -> 1 Atlas Mesh!
  // --------------------------------------------------------------------------
  _buildRoadMarkingsManholesAndDrains() {
    const dummy = new THREE.Object3D();
    const manholeTex = createManholeTexture();
    const grateTex = createGutterGrateTexture();
    const atlas = packCanvasAtlas([manholeTex, grateTex], 2, 1, 256, 256);

    const drainMat = new THREE.MeshStandardMaterial({
      map: atlas.texture,
      transparent: true,
      roughness: 0.68,
      metalness: 0.52,
      depthWrite: false,
    });

    const mhBase = new THREE.PlaneGeometry(0.76, 0.76);
    mhBase.rotateX(-Math.PI / 2);
    remapGeometryUV(mhBase, ...atlas.getTileUV(0));

    const grateBase = new THREE.PlaneGeometry(0.42, 0.86);
    grateBase.rotateX(-Math.PI / 2);
    remapGeometryUV(grateBase, ...atlas.getTileUV(1));

    const manholes = [];
    const grates = [];

    for (let z = 36; z <= 278; z += 22) {
      const cx = ekimaeCenterX(z);
      manholes.push({ x: cx + (z % 44 === 36 ? -1.8 : 2.1), z, rot: (z * 0.7) % Math.PI });
      grates.push({ x: cx - 7.7, z: z + 5, yaw: 0 });
      grates.push({ x: cx + 7.7, z: z + 11, yaw: 0 });
    }
    for (let x = -340; x <= 140; x += 26) {
      const cz = 309.8 + (x + 41.6) * 0.05;
      manholes.push({ x, z: cz + (Math.abs(x) % 52 < 26 ? 1.1 : -1.2), rot: (x * 0.3) % Math.PI });
      grates.push({ x: x + 8, z: cz - 4.2, yaw: Math.PI * 0.5 });
      grates.push({ x: x + 16, z: cz + 4.2, yaw: Math.PI * 0.5 });
    }

    const parts = [];
    manholes.forEach((m) => {
      const my = this.terrain.getHeightAt(m.x, m.z) + 0.082;
      dummy.position.set(m.x, my, m.z);
      dummy.rotation.set(0, m.rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const g = prepForMerge(mhBase, { withUV: true });
      g.applyMatrix4(dummy.matrix);
      parts.push(g);
    });
    grates.forEach((gr) => {
      const gy = this.terrain.getHeightAt(gr.x, gr.z) + 0.084;
      dummy.position.set(gr.x, gy, gr.z);
      dummy.rotation.set(0, gr.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const g = prepForMerge(grateBase, { withUV: true });
      g.applyMatrix4(dummy.matrix);
      parts.push(g);
    });
    mhBase.dispose();
    grateBase.dispose();

    if (parts.length > 0) {
      const mesh = new THREE.Mesh(mergeGeometries(parts, false), drainMat);
      parts.forEach((g) => g.dispose());
      mesh.userData.skipGtao = true;
      this.group.add(mesh);
    }
  }

  // --------------------------------------------------------------------------
  // 4. Guardrails, Vending Machines (自動販売機), Red 〒 Post Boxes & Bicycles
  // --------------------------------------------------------------------------
  _buildGuardrailsVendingPostboxesAndBikes() {
    const dummy = new THREE.Object3D();

    // --- 4.1 White Japanese sidewalk guardrails (白いガードレール) -> static metal bucket ---
    const grParts = [];
    for (const px of [-1.35, 0, 1.35]) {
      const post = new THREE.CylinderGeometry(0.042, 0.048, 0.82, 6);
      post.translate(px, 0.41, 0);
      grParts.push(createColoredGeomClone(post, '#eceff2'));
      post.dispose();
    }
    const topRail = new THREE.CylinderGeometry(0.038, 0.038, 3.0, 6);
    topRail.rotateZ(Math.PI * 0.5);
    topRail.translate(0, 0.74, 0);
    grParts.push(createColoredGeomClone(topRail, '#eceff2'));
    topRail.dispose();
    const midRail = new THREE.BoxGeometry(2.96, 0.12, 0.045);
    midRail.translate(0, 0.44, 0);
    grParts.push(createColoredGeomClone(midRail, '#eceff2'));
    midRail.dispose();
    const grTemplate = mergeGeometries(grParts, false);
    grParts.forEach((g) => g.dispose());

    const intersections = (this.meta.intersections || []).slice(0, 27);
    const isClearOfCrossings = (x, z, segHalfLen = 1.5, margin = 4.5) => {
      for (const it of intersections) {
        const rOff = Math.max(5.5, (it.width || 12.0) * 0.52);
        const clearR = rOff + 1.7 + margin + segHalfLen;
        if (Math.hypot(x - it.x, z - it.z) < clearR) return false;
      }
      return true;
    };

    const grSpecs = [];

    // Ekimae-dori (fullW=19.92, swW=3.0 -> halfRoad=6.96m; curb-aligned at halfRoad + 0.26 = 7.22m)
    // Placed in mid-block spans between tree grates (z=34 + 19*k) and clear of all side-street junctions/crosswalks
    const ekimaeHalfRoad = 6.96;
    const ekimaeGrOff = ekimaeHalfRoad + 0.26;
    const ekimaeSideJunctions = [28.0, 81.3, 165.3, 198.0, 232.6, 250.2, 309.8];
    const isClearEkimaeJunction = (z) => ekimaeSideJunctions.every((jz) => Math.abs(z - jz) >= 6.8);

    for (let z = 34; z <= 243; z += 19) {
      const spanMidZ = z + 9.5;
      for (const dz of [-3.3, 0.0, 3.3]) {
        const gz = spanMidZ + dz;
        if (!isClearEkimaeJunction(gz)) continue;
        const cx = ekimaeCenterX(gz);
        const cxNext = ekimaeCenterX(gz + 1.0);
        const roadYaw = -Math.PI * 0.5 + Math.atan2(cxNext - cx, 1.0);
        for (const side of [-1, 1]) {
          const gx = cx + side * ekimaeGrOff;
          if (isClearOfCrossings(gx, gz, 1.5, 4.5)) {
            grSpecs.push({ x: gx, z: gz, yaw: roadYaw, swLift: 0.203 });
          }
        }
      }
    }

    // Reiheishi Kaido (fullW=12.77, swW=2.81 -> halfRoad=3.575m; curb-aligned at halfRoad + 0.26 = 3.835m)
    const reiHalfRoad = (12.77 - 2.81 * 2) * 0.5;
    const reiGrOff = reiHalfRoad + 0.26;
    for (const gx of [-110, -106.8, -76, -72.8, -62, -58.8, -26, -22.8, 12, 15.2]) {
      const cz = 309.8 + (gx + 41.6) * 0.05;
      const gz = cz + reiGrOff;
      if (isClearOfCrossings(gx, gz, 1.5, 4.5)) {
        grSpecs.push({ x: gx, z: gz, yaw: -0.05, swLift: 0.1905 });
      }
    }

    grSpecs.forEach((sp) => {
      const gy = this.terrain.getHeightAt(sp.x, sp.z);
      dummy.position.set(sp.x, gy + sp.swLift, sp.z);
      dummy.rotation.set(0, sp.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._staticMetalGeoms.push(createColoredGeomClone(grTemplate, '#ffffff', dummy.matrix));
    });
    grTemplate.dispose();

    // --- 4.2 Backlit Japanese Vending Machines (自動販売機) -> 1 Atlas Display Mesh! ---
    const vmThemeColors = { white: '#eceef0', red: '#be2625', blue: '#194d8d' };
    const vmThemeIdx = { white: 0, red: 1, blue: 2 };
    const vmAtlas = packCanvasAtlas(
      [
        createVendingDisplayTexture('white'),
        createVendingDisplayTexture('red'),
        createVendingDisplayTexture('blue'),
      ],
      3,
      1,
      256,
      384,
    );
    const vmDispMat = new THREE.MeshStandardMaterial({
      map: vmAtlas.texture,
      emissive: '#ffffff',
      emissiveMap: vmAtlas.texture,
      emissiveIntensity: 0.42,
      roughness: 0.18,
    });
    this.vendingDisplayMats.push(vmDispMat);

    const vmSpecs = [
      { x: -18.8, z: 58.0, yaw: Math.PI * 0.5, theme: 'red' },
      { x: -18.8, z: 59.1, yaw: Math.PI * 0.5, theme: 'white' },
      { x: 3.4, z: 96.0, yaw: -Math.PI * 0.5, theme: 'blue' },
      { x: -20.2, z: 146.0, yaw: Math.PI * 0.5, theme: 'white' },
      { x: 1.6, z: 222.0, yaw: -Math.PI * 0.5, theme: 'red' },
      { x: -66.0, z: 302.5, yaw: 0, theme: 'red' },
      { x: -112.0, z: 300.2, yaw: 0, theme: 'blue' },
      { x: -195.0, z: 309.0, yaw: Math.PI, theme: 'white' },
      { x: -268.0, z: 293.8, yaw: 0, theme: 'red' },
      { x: -608.0, z: 526.0, yaw: -0.78, theme: 'white' },
    ];

    const vmBodyGeo = new THREE.BoxGeometry(0.96, 1.84, 0.72);
    vmBodyGeo.translate(0, 0.92, 0);
    const vmDispGeo = new THREE.PlaneGeometry(0.84, 1.18);
    const vmSlotGeo = new THREE.BoxGeometry(0.76, 0.24, 0.04);
    const vmDispParts = [];

    vmSpecs.forEach((vm) => {
      const vy = this.terrain.getHeightAt(vm.x, vm.z);
      dummy.position.set(vm.x, vy + 0.04, vm.z);
      dummy.rotation.set(0, vm.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const m4 = dummy.matrix.clone();

      this._staticMetalGeoms.push(createColoredGeomClone(vmBodyGeo, vmThemeColors[vm.theme], m4));

      const sg = createColoredGeomClone(vmSlotGeo, '#1b1e23');
      sg.translate(0, 0.3, 0.355);
      sg.applyMatrix4(m4);
      this._staticMatteGeoms.push(sg);

      const dg = prepForMerge(vmDispGeo, { withUV: true });
      remapGeometryUV(dg, ...vmAtlas.getTileUV(vmThemeIdx[vm.theme]));
      dg.translate(0, 1.16, 0.365);
      dg.applyMatrix4(m4);
      vmDispParts.push(dg);
    });
    vmBodyGeo.dispose();
    vmDispGeo.dispose();
    vmSlotGeo.dispose();

    const vmDispMesh = new THREE.Mesh(mergeGeometries(vmDispParts, false), vmDispMat);
    vmDispParts.forEach((g) => g.dispose());
    this.group.add(vmDispMesh);

    // --- 4.3 Iconic Red Japanese Post Boxes (郵便ポスト 〒) -> 1 Merged Face Mesh! ---
    const postTex = createPostBoxTexture();
    const postFaceMat = new THREE.MeshStandardMaterial({ map: postTex, roughness: 0.28, metalness: 0.15 });
    const postSpecs = [
      { x: -16.8, z: 32.5, yaw: Math.PI * 0.5 },
      { x: -20.5, z: 186.0, yaw: Math.PI * 0.5 },
      { x: -51.5, z: 302.5, yaw: 0 },
      { x: -587.0, z: 515.0, yaw: -0.78 },
    ];
    const pbPlinthGeo = new THREE.BoxGeometry(0.46, 0.26, 0.38);
    pbPlinthGeo.translate(0, 0.13, 0);
    const pbBodyGeo = new THREE.BoxGeometry(0.42, 0.96, 0.34);
    pbBodyGeo.translate(0, 0.74, 0);
    const pbCapGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.42, 8, 1, false, 0, Math.PI);
    pbCapGeo.rotateX(-Math.PI * 0.5);
    pbCapGeo.rotateZ(Math.PI * 0.5);
    pbCapGeo.translate(0, 1.22, 0);
    const pbFaceGeo = new THREE.PlaneGeometry(0.32, 0.32);
    const pbSlotGeo = new THREE.BoxGeometry(0.14, 0.04, 0.03);
    const postFaceParts = [];

    postSpecs.forEach((pb) => {
      const py = this.terrain.getHeightAt(pb.x, pb.z);
      dummy.position.set(pb.x, py + 0.04, pb.z);
      dummy.rotation.set(0, pb.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const m4 = dummy.matrix.clone();

      this._staticMatteGeoms.push(createColoredGeomClone(pbPlinthGeo, '#3a3e44', m4));
      this._staticMetalGeoms.push(createColoredGeomClone(pbBodyGeo, '#c82820', m4));
      this._staticMetalGeoms.push(createColoredGeomClone(pbCapGeo, '#c82820', m4));

      for (const sx of [-0.09, 0.09]) {
        const sl = createColoredGeomClone(pbSlotGeo, '#1b1e23');
        sl.translate(sx, 1.08, 0.17);
        sl.applyMatrix4(m4);
        this._staticMatteGeoms.push(sl);
      }

      const fg = prepForMerge(pbFaceGeo, { withUV: true });
      fg.translate(0, 0.8, 0.175);
      fg.applyMatrix4(m4);
      postFaceParts.push(fg);
    });
    pbPlinthGeo.dispose();
    pbBodyGeo.dispose();
    pbCapGeo.dispose();
    pbFaceGeo.dispose();
    pbSlotGeo.dispose();

    const postFaceMesh = new THREE.Mesh(mergeGeometries(postFaceParts, false), postFaceMat);
    postFaceParts.forEach((g) => g.dispose());
    this.group.add(postFaceMesh);

    // --- 4.4 Parked Japanese commuter bicycles (佐野市営 佐野駅前レンタサイクル, t05701.jpg — moved OUT of South Exit Plaza!) ---
    const bikeCoords = [];
    for (let i = 0; i < 10; i++) {
      const bz = 44.0 + i * 0.98;
      const bx = -18.55 + (i % 2 === 0 ? 0.0 : 0.1);
      bikeCoords.push({ x: bx, z: bz, yaw: 1.38 + ((i % 3) - 1) * 0.06 });
    }
    const rackBarGeo = new THREE.BoxGeometry(0.1, 0.08, 9.8);
    rackBarGeo.translate(-18.1, this.terrain.getHeightAt(-18.1, 48.5) + 0.24, 48.5);
    this._staticMetalGeoms.push(createColoredGeomClone(rackBarGeo, '#707882'));
    rackBarGeo.dispose();

    const frameParts = [];
    const addTube = (p0, p1, r = 0.018, targetArr = frameParts) => {
      const v0 = new THREE.Vector3(...p0);
      const v1 = new THREE.Vector3(...p1);
      const dir = new THREE.Vector3().subVectors(v1, v0);
      const len = dir.length();
      const cyl = new THREE.CylinderGeometry(r, r, len, 5);
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      cyl.applyQuaternion(quat);
      const mid = v0.addScaledVector(dir, len * 0.5);
      cyl.translate(mid.x, mid.y, mid.z);
      targetArr.push(prepForMerge(cyl, { withUV: false }));
      cyl.dispose();
    };

    addTube([0, 0.34, -0.54], [0, 0.72, -0.18], 0.017);
    addTube([0, 0.34, -0.54], [0, 0.3, -0.1], 0.016);
    addTube([0, 0.3, -0.1], [0, 0.8, -0.2], 0.02);
    addTube([0, 0.32, -0.09], [0, 0.58, 0.36], 0.02);
    addTube([0, 0.62, -0.17], [0, 0.72, 0.33], 0.017);
    addTube([0, 0.34, 0.54], [0, 0.82, 0.33], 0.019);
    const rearFender = new THREE.TorusGeometry(0.36, 0.025, 4, 8, Math.PI * 1.05);
    rearFender.rotateY(Math.PI * 0.5);
    rearFender.rotateX(-0.08);
    rearFender.translate(0, 0.34, -0.54);
    frameParts.push(prepForMerge(rearFender, { withUV: false }));
    rearFender.dispose();
    const frontFender = new THREE.TorusGeometry(0.36, 0.025, 4, 8, Math.PI * 0.85);
    frontFender.rotateY(Math.PI * 0.5);
    frontFender.rotateX(0.28);
    frontFender.translate(0, 0.34, 0.54);
    frameParts.push(prepForMerge(frontFender, { withUV: false }));
    frontFender.dispose();
    const frameTemplate = mergeGeometries(frameParts, false);
    frameParts.forEach((g) => g.dispose());

    const darkParts = [];
    for (const wz of [-0.54, 0.54]) {
      const tire = new THREE.TorusGeometry(0.315, 0.028, 5, 10);
      tire.rotateY(Math.PI * 0.5);
      tire.translate(0, 0.34, wz);
      darkParts.push(prepForMerge(tire, { withUV: false }));
      tire.dispose();
    }
    const saddle = new THREE.BoxGeometry(0.16, 0.06, 0.24);
    saddle.translate(0, 0.86, -0.22);
    darkParts.push(prepForMerge(saddle, { withUV: false }));
    saddle.dispose();
    const darkTemplate = mergeGeometries(darkParts, false);
    darkParts.forEach((g) => g.dispose());

    const metalParts = [];
    for (const wz of [-0.54, 0.54]) {
      const rim = new THREE.TorusGeometry(0.275, 0.011, 4, 10);
      rim.rotateY(Math.PI * 0.5);
      rim.translate(0, 0.34, wz);
      metalParts.push(prepForMerge(rim, { withUV: false }));
      rim.dispose();
    }
    addTube([0, 0.82, 0.33], [0, 1.02, 0.3], 0.015, metalParts);
    addTube([-0.24, 1.03, 0.22], [0.24, 1.03, 0.22], 0.013, metalParts);
    const basket = new THREE.BoxGeometry(0.32, 0.22, 0.24);
    basket.translate(0, 0.83, 0.48);
    metalParts.push(prepForMerge(basket, { withUV: false }));
    basket.dispose();
    const rearRack = new THREE.BoxGeometry(0.18, 0.028, 0.36);
    rearRack.translate(0, 0.72, -0.54);
    metalParts.push(prepForMerge(rearRack, { withUV: false }));
    rearRack.dispose();
    addTube([-0.06, 0.3, -0.1], [-0.19, 0.02, -0.12], 0.01, metalParts);
    const metalTemplate = mergeGeometries(metalParts, false);
    metalParts.forEach((g) => g.dispose());

    const bikeColors = [
      '#24364a',
      '#cfd5db',
      '#7d2f2f',
      '#3c5442',
      '#d7ceb8',
      '#26292e',
      '#4c6580',
      '#b8b2a6',
      '#334d5c',
      '#8c5a3c',
    ];

    bikeCoords.forEach((b, i) => {
      const by = this.terrain.getHeightAt(b.x, b.z) + 0.203;
      dummy.position.set(b.x, by, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._staticMetalGeoms.push(
        createColoredGeomClone(frameTemplate, bikeColors[i % bikeColors.length], dummy.matrix),
      );
      this._staticMatteGeoms.push(createColoredGeomClone(darkTemplate, '#212428', dummy.matrix));
      this._staticMetalGeoms.push(createColoredGeomClone(metalTemplate, '#adb6bf', dummy.matrix));
    });
    frameTemplate.dispose();
    darkTemplate.dispose();
    metalTemplate.dispose();

    // --- 4.5 Authentic District Corridor Props (zero extra draw calls except 1 Gion-koji perforated mesh!) ---
    this._buildDistrictCorridorProps();
  }

  _buildDistrictCorridorProps() {
    const dummy = new THREE.Object3D();

    // 1. ギオン小路 South Gate Charcoal Perforated-Mesh Uplight Bollards (t051001.jpg)
    const gionBaseGeo = new THREE.BoxGeometry(0.46, 1.48, 0.46);
    gionBaseGeo.translate(0, 0.74, 0);
    const gionShaftGeo = new THREE.BoxGeometry(0.18, 2.05, 0.18);
    gionShaftGeo.translate(0, 2.48, 0);
    const gionCapFrameGeo = new THREE.BoxGeometry(0.76, 0.05, 0.76);
    gionCapFrameGeo.translate(0, 3.84, 0);
    // Flared trapezoidal perforated silver wire-mesh uplight canopy top
    const meshHoodGeo = new THREE.CylinderGeometry(0.48, 0.14, 0.76, 4, 1, true);
    meshHoodGeo.rotateY(Math.PI * 0.25);
    meshHoodGeo.translate(0, 3.46, 0);
    const gionBulbGeo = new THREE.BoxGeometry(0.14, 0.08, 0.14);
    gionBulbGeo.translate(0, 3.32, 0);

    for (const gx of [-173.7, -167.3]) {
      const gz = 294.5;
      const gy = this.terrain.getHeightAt(gx, gz);
      dummy.position.set(gx, gy, gz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const m4 = dummy.matrix.clone();

      this._staticMatteGeoms.push(createColoredGeomClone(gionBaseGeo, '#3f4246', m4));
      this._staticMetalGeoms.push(createColoredGeomClone(gionShaftGeo, '#33363a', m4));
      this._staticMetalGeoms.push(createColoredGeomClone(gionCapFrameGeo, '#787f87', m4));
      const mg = prepForMerge(meshHoodGeo, { withUV: true });
      mg.applyMatrix4(m4);
      this._gionMeshGeoms.push(mg);
      const bg = prepForMerge(gionBulbGeo, { withUV: false });
      bg.applyMatrix4(m4);
      this._lampBulbGeoms.push(bg);
      // Engraved 'ギオン小路' vertical plaque on south face (tile 15)
      this._addSignQuad(15, 0.34, 0.88, m4, 0, 0.84, 0.236);
      this._addSignQuad(15, 0.34, 0.88, m4, 0, 0.84, -0.236, Math.PI);
    }
    gionBaseGeo.dispose();
    gionShaftGeo.dispose();
    gionCapFrameGeo.dispose();
    meshHoodGeo.dispose();
    gionBulbGeo.dispose();

    // 2. お話し Bronze Sculpture on Granite Plinth (t05902.jpg, in front of 群馬銀行 at -156.5, 295.0)
    {
      const sx = -156.5;
      const sz = 295.0;
      const sy = this.terrain.getHeightAt(sx, sz) + 0.14;
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(0, 0.12, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const m4 = dummy.matrix.clone();

      const plinth = new THREE.BoxGeometry(1.22, 0.84, 0.68);
      plinth.translate(0, 0.42, 0);
      this._staticMatteGeoms.push(createColoredGeomClone(plinth, '#b6b4ad', m4));
      plinth.dispose();

      const bronzeHex = '#485447';
      const pushBronze = (g, tx, ty, tz, rx = 0, rz = 0) => {
        if (rx) g.rotateX(rx);
        if (rz) g.rotateZ(rz);
        g.translate(tx, ty, tz);
        g.applyMatrix4(m4);
        this._staticMetalGeoms.push(createColoredGeomClone(g, bronzeHex));
        g.dispose();
      };
      // Crouching boy talking to two standing rabbits
      pushBronze(new THREE.BoxGeometry(0.28, 0.38, 0.24), -0.26, 1.06, 0.0, 0.28, 0);
      pushBronze(new THREE.SphereGeometry(0.115, 7, 6), -0.26, 1.36, 0.08);
      pushBronze(new THREE.BoxGeometry(0.18, 0.22, 0.2), -0.26, 0.94, 0.12);
      // Two rabbits facing boy
      for (const [rx, rz, hScale] of [
        [0.18, 0.04, 1.0],
        [0.38, -0.06, 0.86],
      ]) {
        pushBronze(new THREE.SphereGeometry(0.095 * hScale, 6, 5), rx, 0.95 * hScale + 0.04, rz);
        pushBronze(new THREE.SphereGeometry(0.068 * hScale, 6, 5), rx, 1.08 * hScale + 0.04, rz);
        pushBronze(
          new THREE.CylinderGeometry(0.016, 0.02, 0.16 * hScale, 5),
          rx - 0.025,
          1.18 * hScale + 0.04,
          rz,
          0,
          0.18,
        );
        pushBronze(
          new THREE.CylinderGeometry(0.016, 0.02, 0.16 * hScale, 5),
          rx + 0.025,
          1.18 * hScale + 0.04,
          rz,
          0,
          -0.18,
        );
      }
    }

    // 3. あいさつ通り Aisatsu-dori St. Brushed Stainless Heritage Info Board (t05902.jpg, at -159.8, 295.0)
    {
      const ix = -159.8;
      const iz = 295.0;
      const iy = this.terrain.getHeightAt(ix, iz) + 0.14;
      dummy.position.set(ix, iy, iz);
      dummy.rotation.set(0, 0.05, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const m4 = dummy.matrix.clone();

      const leg = new THREE.BoxGeometry(0.09, 1.08, 0.09);
      for (const lx of [-0.68, 0.68]) {
        const lg = createColoredGeomClone(leg, '#8d949b');
        lg.translate(lx, 0.54, 0);
        lg.applyMatrix4(m4);
        this._staticMetalGeoms.push(lg);
      }
      leg.dispose();
      const boardBack = new THREE.BoxGeometry(1.64, 0.88, 0.08);
      boardBack.translate(0, 1.08, 0);
      boardBack.rotateX(-0.32);
      boardBack.applyMatrix4(m4);
      this._staticMetalGeoms.push(createColoredGeomClone(boardBack, '#b6bec6'));
      boardBack.dispose();
      const crest = new THREE.CylinderGeometry(0.11, 0.11, 0.04, 10);
      crest.rotateX(Math.PI * 0.5 - 0.32);
      crest.translate(0, 1.56, -0.16);
      crest.applyMatrix4(m4);
      this._staticMetalGeoms.push(createColoredGeomClone(crest, '#5a5042'));
      crest.dispose();

      // Tilted face quad mapped to tile 11 (あいさつ通り heritage board)
      const fg = new THREE.PlaneGeometry(1.56, 0.82);
      remapGeometryUV(fg, ...this._signAtlas.getTileUV(11));
      fg.translate(0, 0, 0.046);
      fg.translate(0, 1.08, 0);
      fg.rotateX(-0.32);
      fg.applyMatrix4(m4);
      this._signFaceParts.push(prepForMerge(fg, { withUV: true }));
      fg.dispose();
    }

    // 4. 佐野市万町駐車場 & 交通安全監視所 Booth (t051007.jpg, SW corner of 東石美術館 x 殿町通り)
    {
      const kx = -242.5;
      const kz = 313.5;
      const ky = this.terrain.getHeightAt(kx, kz);
      dummy.position.set(kx, ky, kz);
      dummy.rotation.set(0, -0.05, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const m4 = dummy.matrix.clone();

      const body = new THREE.BoxGeometry(2.2, 2.38, 1.8);
      body.translate(0, 1.19, 0);
      this._staticMatteGeoms.push(createColoredGeomClone(body, '#dedad2', m4));
      body.dispose();
      const roof = new THREE.BoxGeometry(2.65, 0.14, 2.35);
      roof.rotateX(0.08);
      roof.translate(0, 2.48, 0.1);
      this._staticMetalGeoms.push(createColoredGeomClone(roof, '#585e64', m4));
      roof.dispose();
      const winBand = new THREE.BoxGeometry(1.96, 0.88, 1.84);
      winBand.translate(0, 1.48, 0);
      this._staticMetalGeoms.push(createColoredGeomClone(winBand, '#3a3430', m4));
      winBand.dispose();
      // Yellow '交通ルールを守ろう' sign on kiosk fascia (tile 13)
      this._addSignQuad(13, 1.65, 0.62, m4, 0, 2.18, 0.96);
      this._addSignQuad(13, 1.65, 0.62, m4, 0, 2.18, -0.96, Math.PI);

      // Tall blue vertical parking pylon sign '佐野市万町駐車場 (2時間無料)' (tile 12)
      const pPost = new THREE.CylinderGeometry(0.075, 0.085, 3.85, 7);
      pPost.translate(2.35, 1.925, -0.85);
      pPost.applyMatrix4(m4);
      this._staticMetalGeoms.push(createColoredGeomClone(pPost, '#d6dce2'));
      pPost.dispose();
      this._addSignQuad(12, 0.78, 1.72, m4, 2.35, 2.75, -0.78);
      this._addSignQuad(12, 0.78, 1.72, m4, 2.35, 2.75, -0.92, Math.PI);

      // White pipe perimeter fence segments bordering 万町駐車場
      const railGeo = new THREE.BoxGeometry(12.0, 0.06, 0.06);
      const fencePostGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.95, 5);
      for (const fy of [0.42, 0.86]) {
        const rg = createColoredGeomClone(railGeo, '#e4e8ec');
        rg.translate(-8.2, fy, -1.6);
        rg.applyMatrix4(m4);
        this._staticMetalGeoms.push(rg);
      }
      for (let fx = -14.0; fx <= -2.2; fx += 2.95) {
        const fp = createColoredGeomClone(fencePostGeo, '#e4e8ec');
        fp.translate(fx, 0.475, -1.6);
        fp.applyMatrix4(m4);
        this._staticMetalGeoms.push(fp);
      }
      railGeo.dispose();
      fencePostGeo.dispose();
    }

    // 5. 高砂町中央通り Overhead Safety Banner Arch 'シートベルトをしめよう' (t05813.jpg)
    {
      const ax = 225.0;
      const az = 323.5;
      const ay = this.terrain.getHeightAt(ax, az);
      dummy.position.set(ax, ay, az);
      dummy.rotation.set(0, -Math.PI * 0.5 + 0.05, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const m4 = dummy.matrix.clone();

      const aPole = new THREE.CylinderGeometry(0.11, 0.14, 6.2, 8);
      aPole.translate(0, 3.1, 0);
      for (const px of [-6.9, 6.9]) {
        const pg = createColoredGeomClone(aPole, '#707882');
        pg.translate(px, 0, 0);
        pg.applyMatrix4(m4);
        this._staticMetalGeoms.push(pg);
      }
      aPole.dispose();
      const truss = new THREE.BoxGeometry(13.8, 0.16, 0.16);
      truss.translate(0, 6.02, 0);
      this._staticMetalGeoms.push(createColoredGeomClone(truss, '#8f9aa4', m4));
      truss.dispose();
      this._addSignQuad(14, 10.6, 1.35, m4, 0, 5.42, 0.06);
      this._addSignQuad(14, 10.6, 1.35, m4, 0, 5.42, -0.06, Math.PI);
    }

    // 6. 岬広場 (Misaki Hiroba) east-apron stone fin-screen & bollards are owned exclusively by
    //    `corridorEkimae.js` `_buildMisakiHiroba()` — duplicate west-side seat walls removed.
  }

  // --------------------------------------------------------------------------
  // 5. Botanical Alpha-Card Foliage Trees, Iron Tree Grates, Shrubs & Bronze Lamps
  // --------------------------------------------------------------------------
  _buildTreesShrubsAndBoulevardLamps() {
    const zelkovaTrees = [];
    const sakuraTrees = [];
    const coniferTrees = [];
    const prunedTrees = [];
    const lollipopTrees = [];
    const planterCoords = [];
    const camelliaPlanters = []; // Low 0.55m tall × 2.4m long dark-stone/brick planters (t05701, t05801)
    const shrubCoords = []; // Generic/outer low shrub planters

    const ekimaeLamps = [];
    const takasagoLamps = [];
    const aisatsuLamps = [];
    const gionLamps = [];
    const mikazukiLamps = [];
    const honchoLamps = [];
    const omachiLamps = [];
    const taishoLamps = [];
    const edoLamps = [];
    const bronzeLampCoords = []; // Daishi / Kanai-dori twin-globe

    const shopEntrances = Array.isArray(this.meta?.pois) ? this.meta.pois : [];
    const resolveTreeAlongAxis = (tx, tz, dirX, dirZ) => {
      const nearShop = (px, pz) =>
        shopEntrances.some((p) => {
          const dx = Math.abs((p.x ?? 9999) - px);
          const dz = Math.abs((p.z ?? 9999) - pz);
          return dirZ !== 0 ? dx < 16.5 && dz < 5.8 : dz < 16.5 && dx < 5.8;
        });
      if (!nearShop(tx, tz)) return [tx, tz];
      for (const shift of [6.4, -6.4, 8.8, -8.8]) {
        const nx = tx + dirX * shift;
        const nz = tz + dirZ * shift;
        if (!nearShop(nx, nz)) return [nx, nz];
      }
      return null;
    };

    // 1. 駅前通り (t05701, t05703, t05705, t05716): slim pruned upright boulevard trees + low 0.55m dark-stone カンツバキ hedge planters + Victorian downward-bell saucer-hood lamps!
    const ekimaeJunctions = [81.3, 165.3, 198.0, 232.6];
    const isClearEkimae = (z, pad = 9.0) => ekimaeJunctions.every((jz) => Math.abs(z - jz) > pad);

    for (let z = 39; z <= 258; z += 19) {
      const cx = ekimaeCenterX(z);
      const wx = cx - 8.15;
      const ex = cx + 8.15;
      if (isClearEkimae(z, 8.5)) {
        const treeScaleW = 0.94 + ((z * 3) % 7) * 0.03;
        if (isInsideSignboardExclusion(wx, z)) {
          // Shift west pruned tree clear of TOKYODO (東京堂, b_id 1314, z=119.37..128.17)
          // north to the open gap at z=105.5 (13.87m north of sign edge, 4.5m clear of lamp at z=110)
          const shiftZ = 105.5;
          const shiftWx = ekimaeCenterX(shiftZ) - 8.15;
          if (!isInsideSignboardExclusion(shiftWx, shiftZ)) {
            prunedTrees.push([shiftWx, shiftZ, treeScaleW]);
          }
          camelliaPlanters.push([wx, z, Math.PI * 0.5, false]);
        } else {
          prunedTrees.push([wx, z, treeScaleW]);
          camelliaPlanters.push([wx, z, Math.PI * 0.5, true]);
        }
        prunedTrees.push([ex, z, 0.92 + ((z * 5) % 6) * 0.03]);
        camelliaPlanters.push([ex, z, Math.PI * 0.5, true]);
      }

      // Interleaved low dark-stone カンツバキ shrub planters + occasional slim lollipop evergreen tree (t05701, t05703)
      const midZ = z + 9.5;
      if (midZ < 252 && isClearEkimae(midZ, 9.5)) {
        camelliaPlanters.push([wx, midZ, Math.PI * 0.5, false]);
        camelliaPlanters.push([ex, midZ, Math.PI * 0.5, false]);
        if ((z - 39) % 38 === 0) {
          if (isInsideSignboardExclusion(wx, midZ)) {
            // Shift obstructing lollipop tree dead-center in front of TOKYODO (z=124.5)
            // south to the open camellia planter slot at z=143.5 (15.33m south of sign edge)
            const shiftLoliZ = 143.5;
            const shiftLoliWx = ekimaeCenterX(shiftLoliZ) - 8.15;
            if (!isInsideSignboardExclusion(shiftLoliWx, shiftLoliZ)) {
              lollipopTrees.push([shiftLoliWx, shiftLoliZ]);
            }
          } else {
            lollipopTrees.push([wx, midZ]);
          }
          lollipopTrees.push([ex, midZ]);
        }
      }
    }

    // 駅前通り dark olive-bronze Victorian downward-bell saucer-hood streetlamps (t05716.jpg)
    for (let z = 44; z <= 258; z += 22) {
      if (!isClearEkimae(z, 7.2)) continue;
      const cx = ekimaeCenterX(z);
      ekimaeLamps.push([cx - 7.75, z, 0]); // +X arm reaches over roadway
      ekimaeLamps.push([cx + 7.75, z, Math.PI]); // +X rotated PI -> -X reaches over roadway
    }

    // 市役所前 / 岬広場 slim pruned upright trees matching t05801.jpg (never block Sano City Hall!)
    for (const [px, pz, sc] of [
      [-26.5, 255.0, 1.04],
      [-28.2, 267.0, 0.98],
      [-31.0, 279.0, 1.02],
      [-35.0, 289.5, 0.95],
      [-45.0, 252.0, 0.96],
      [-55.5, 250.0, 0.94],
    ]) {
      prunedTrees.push([px, pz, sc]);
    }

    // 2. 例幣使街道 / 高砂町中央通り / あいさつ通り / 本町 / 大町 district lamps & outer trees
    // 2a. 高砂町中央通り (east of Sanoeki Iriguchi, t05813.jpg)
    for (let x = 2; x <= 260; x += 28) {
      const cz = 311.0 + (x + 20) * 0.05;
      takasagoLamps.push([x, cz - 6.0, -Math.PI * 0.5]);
      takasagoLamps.push([x + 14, cz + 6.0, Math.PI * 0.5]);
    }
    // 2b. あいさつ通り / 万町 (t05902.jpg)
    for (let x = -234; x <= -62; x += 26) {
      const cz = 309.8 + (x + 41.6) * 0.05;
      aisatsuLamps.push([x, cz - 5.9, -Math.PI * 0.5]);
      aisatsuLamps.push([x + 13, cz + 6.0, Math.PI * 0.5]);
      if (Math.abs(x + 148) > 18) {
        shrubCoords.push([x + 6, cz - 6.1, 0]);
      }
    }
    // 2c. ギオン小路 (t051002..1004.jpg)
    for (let z = 204; z <= 284; z += 16) {
      const t = (z - 204) / 80;
      const gx = THREE.MathUtils.lerp(-164.2, -170.0, t);
      const side = ((z - 204) / 16) % 2 === 0 ? -1 : 1;
      gionLamps.push([gx + side * 3.1, z, side < 0 ? 0 : Math.PI]);
    }
    // 2d. 三日月通り alternating mint/ochre tiered jellyfish pendant lamps (t05906.jpg)
    for (let z = 316; z <= 416; z += 12) {
      const t = (z - 316) / 100;
      const mx = THREE.MathUtils.lerp(-188.5, -184.4, t);
      const idx = Math.round((z - 316) / 12);
      const side = idx % 2 === 0 ? -1 : 1;
      mikazukiLamps.push([
        mx + side * 2.55,
        z,
        side < 0 ? 0 : Math.PI,
        idx % 2 === 0 ? '#88b5a6' : '#cbb364',
      ]);
    }
    // 2e. 本町（日光例幣使街道）retro curved-neck poles w/ round pale-green ribbed shades + さのまる banners (t051101.jpg)
    for (let x = -498; x <= -248; x += 24) {
      const cz = 298.9 + (x + 282) * 0.056;
      const side = Math.abs(Math.round(x / 24)) % 2 === 0 ? -1 : 1;
      honchoLamps.push([x, cz + side * 4.25, side < 0 ? -Math.PI * 0.5 : Math.PI * 0.5]);
    }
    // 2f. 大町 mint-green tiered UFO/bell lamps (t051202.jpg)
    for (let x = -748; x <= -514; x += 26) {
      const cz = 286.0 + (x + 505) * 0.038;
      const side = Math.abs(Math.round(x / 26)) % 2 === 0 ? -1 : 1;
      omachiLamps.push([x, cz + side * 6.1, side < 0 ? -Math.PI * 0.5 : Math.PI * 0.5]);
    }
    // 2g. 大正通り white gooseneck cube-box lanterns (t05603.jpg)
    for (let x = 76; x <= 224; x += 14.5) {
      const idx = Math.round((x - 76) / 14.5);
      const side = idx % 2 === 0 ? -1 : 1;
      taishoLamps.push([x, 23.0 + side * 2.65, side < 0 ? -Math.PI * 0.5 : Math.PI * 0.5]);
    }
    // 2h. 江戸街道 / 大祝町通り twin-globe frosted ball lamps (t05210, t05107)
    for (let z = 428; z <= 786; z += 24) {
      const t = (z - 428) / (786 - 428);
      const ex = THREE.MathUtils.lerp(-358.8, -378.5, t);
      const side = Math.round((z - 428) / 24) % 2 === 0 ? -1 : 1;
      const poleHex = z < 530 ? '#3f635d' : '#7f483a';
      edoLamps.push([ex + side * 5.2, z, 0, poleHex]);
    }

    // Outer 例幣使街道 canopy trees (strictly clear of Ekimae-dori & storefronts!)
    for (let x = -350; x <= 110; x += 38) {
      if (Math.abs(x - -40) < 36) continue;
      const cz = 309.8 + (x + 41.6) * 0.05;
      const rSlot = resolveTreeAlongAxis(x, cz - 7.1, 1, 0);
      if (rSlot && !isUndergroundCabledBoulevard(rSlot[0], rSlot[1])) {
        zelkovaTrees.push([rSlot[0], rSlot[1], 0.8 + (Math.abs(x) % 5) * 0.04]);
        planterCoords.push([rSlot[0], rSlot[1]]);
      }
    }

    // 3. Yakuyoke Daishi sanctuary approach (mix of Zelkova, Sakura, and Pine/Cedar conifers) + 金井通り twin-globe lamps
    for (let i = 0; i < 14; i++) {
      const t = i / 13;
      const ax = THREE.MathUtils.lerp(-520, -630, t);
      const az = THREE.MathUtils.lerp(470, 558, t);
      if (i % 3 === 0) coniferTrees.push([ax - 9.5, az + 6.5, 1.05]);
      else if (i % 3 === 1) sakuraTrees.push([ax - 9.5, az + 6.5, 0.96]);
      else zelkovaTrees.push([ax - 9.5, az + 6.5, 1.0]);
      coniferTrees.push([ax + 9.5, az - 6.5, 0.98 + (i % 2) * 0.1]);
      if (i % 2 === 0) bronzeLampCoords.push([ax - 7.0, az + 4.8, 0.65]);
    }
    for (let x = -740; x <= -384; x += 32) {
      const cz = 513.0 + (x + 780) * 0.039;
      bronzeLampCoords.push([x, cz - 5.2, Math.PI * 0.5]);
    }

    // 4. Shiroyama Park (佐野城跡) lush hill grove (mixed Zelkova / Sakura / Cedar-Pine)
    for (let i = 0; i < 78; i++) {
      const ang = i * 2.39996;
      const rad = 12 + Math.sqrt(i / 78) * 80;
      const tx = -4 + Math.cos(ang) * rad * 0.95;
      const tz = -275 + Math.sin(ang) * rad * 0.85;
      if (Math.hypot(tx - -2, tz - -275) < 11) continue;
      const sc = 0.88 + (i % 6) * 0.11;
      if (i % 4 === 0) coniferTrees.push([tx, tz, sc * 1.06]);
      else if (i % 4 === 1) sakuraTrees.push([tx, tz, sc * 0.95]);
      else zelkovaTrees.push([tx, tz, sc]);
    }

    // 5. Real OSM local parks (`孫太郎公園`, `駅南公園`)
    const osmParks = [
      { cx: -163.1, cz: 96.3, r: 14, count: 8 },
      { cx: 182.4, cz: 205.5, r: 15, count: 8 },
    ];
    for (const pk of osmParks) {
      for (let i = 0; i < pk.count; i++) {
        const a = (i / pk.count) * Math.PI * 2 + 0.3;
        const px = pk.cx + Math.cos(a) * pk.r * 0.72;
        const pz = pk.cz + Math.sin(a) * pk.r * 0.72;
        if (i % 2 === 0) sakuraTrees.push([px, pz, 0.92]);
        else zelkovaTrees.push([px, pz, 0.95]);
      }
    }

    const filterClearTrees = (list) => list.filter(([tx, tz]) => !isInsideSignboardExclusion(tx, tz));
    const safeZelkova = filterClearTrees(zelkovaTrees);
    const safeSakura = filterClearTrees(sakuraTrees);
    const safeConifer = filterClearTrees(coniferTrees);
    const safePruned = filterClearTrees(prunedTrees);
    const allTrees = [...safeZelkova, ...safeSakura, ...safeConifer];
    zelkovaTrees.length = 0;
    zelkovaTrees.push(...safeZelkova);
    sakuraTrees.length = 0;
    sakuraTrees.push(...safeSakura);
    coniferTrees.length = 0;
    coniferTrees.push(...safeConifer);

    // Load real MapSynth bark textures (relative URLs for portability)
    const texLoader = new THREE.TextureLoader();
    const sharedTex = this.materials?.mapsynthTextures;
    const barkDiff = sharedTex?.barkDiff
      ? sharedTex.barkDiff
      : texLoader.load('textures/mapsynth/bark_diff.webp', (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(2, 3);
        });
    if (!sharedTex?.barkDiff) {
      barkDiff.colorSpace = THREE.SRGBColorSpace;
      barkDiff.wrapS = THREE.RepeatWrapping;
      barkDiff.wrapT = THREE.RepeatWrapping;
      barkDiff.repeat.set(2, 3);
    }
    const barkNor = sharedTex?.barkNor
      ? sharedTex.barkNor
      : texLoader.load('textures/mapsynth/bark_nor.webp', (t) => {
          t.colorSpace = THREE.NoColorSpace;
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(2, 3);
        });
    if (!sharedTex?.barkNor) {
      barkNor.colorSpace = THREE.NoColorSpace;
      barkNor.wrapS = THREE.RepeatWrapping;
      barkNor.wrapT = THREE.RepeatWrapping;
      barkNor.repeat.set(2, 3);
    }

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#cbb9a4',
      map: barkDiff,
      normalMap: barkNor,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughness: 0.92,
      metalness: 0.02,
    });
    const dummy = new THREE.Object3D();

    // 5a. Hero Botanicals via sanoBotanicals.js (exact 2 draw calls: 1 bark + 1 foliage alpha-card mesh)
    //     Replaces primitive pruned Ekimae-dori / City Hall zelkova + adds sculpted Daishi niwaki black pines.
    let heroBotanicalsBuilt = false;
    if (safePruned.length > 0 && typeof buildSanoBotanicalsBatch === 'function') {
      try {
        const heroPlacements = [];
        safePruned.forEach(([tx, tz, sc], i) => {
          const ty = this.terrain.getHeightAt(tx, tz);
          const sx = Math.max(0.1, sc * (0.92 + (i % 3) * 0.05));
          const sy = Math.max(0.1, sc * (0.9 + (i % 4) * 0.06));
          heroPlacements.push({
            species: SANO_SPECIES_IDS.BOULEVARD_PRUNED_ZELKOVA,
            x: tx,
            y: ty + 0.16,
            z: tz,
            yaw: (i * 2.39996) % (Math.PI * 2),
            scaleX: sx,
            scaleY: sy,
            scaleZ: sx,
            seed: 101 + (i % 3) * 17,
          });
        });

        // Sculpted black pines (仕立松) framing the Yakuyoke Daishi sanctuary approach (Soshu-ji_Temple.JPG)
        const daishiPines = [
          [-528.0, 478.0, 1.04, 202],
          [-512.0, 464.0, 0.98, 219],
          [-618.0, 550.0, 1.08, 236],
          [-602.0, 536.0, 0.96, 253],
        ];
        daishiPines.forEach(([px, pz, sc, seed], i) => {
          if (isInsideSignboardExclusion(px, pz)) return;
          const py = this.terrain.getHeightAt(px, pz);
          heroPlacements.push({
            species: SANO_SPECIES_IDS.NIWAKI_BLACK_PINE,
            x: px,
            y: py - 0.04,
            z: pz,
            yaw: (i * 1.9 + 0.4) % (Math.PI * 2),
            scale: sc,
            seed,
          });
        });

        this._botanicalsBatch = buildSanoBotanicalsBatch(heroPlacements, {
          name: 'SanoHeroBotanicals',
          castShadow: true,
          receiveShadow: true,
        });
        this.group.add(this._botanicalsBatch.group);
        heroBotanicalsBuilt = true;
      } catch (err) {
        console.warn('sanoBotanicals batch failed, falling back to primitive pruned trees:', err);
        this._botanicalsBatch = null;
      }
    }

    if (!heroBotanicalsBuilt && safePruned.length > 0) {
      // Fallback: slim pruned upright zelkova boulevard trees
      const prunedBarkMat = new THREE.MeshStandardMaterial({
        color: '#88919a',
        map: barkDiff,
        normalMap: barkNor,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughness: 0.94,
        metalness: 0.01,
      });
      const prunedGeom = buildPrunedBoulevardTreeGeometry();
      const prunedInst = new THREE.InstancedMesh(prunedGeom, prunedBarkMat, safePruned.length);
      prunedInst.castShadow = true;
      prunedInst.receiveShadow = true;

      const sprigTex = createLightSpringZelkovaSprigTexture(733);
      const sprigGeom = buildPrunedBoulevardCrownGeometry(739);
      const sprigMat = new THREE.MeshStandardMaterial({
        map: sprigTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.0,
      });
      this._injectWindSwayShader(sprigMat, 0.048);
      const prunedCrownInst = new THREE.InstancedMesh(sprigGeom, sprigMat, safePruned.length);
      prunedCrownInst.castShadow = true;
      prunedCrownInst.receiveShadow = true;
      prunedCrownInst.userData.skipGtao = true;
      prunedCrownInst.customDepthMaterial = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: sprigTex,
        alphaTest: 0.42,
      });

      const spCol = new THREE.Color();
      safePruned.forEach(([tx, tz, sc], i) => {
        const ty = this.terrain.getHeightAt(tx, tz);
        dummy.position.set(tx, ty + 0.16, tz);
        dummy.rotation.set(0, (i * 2.39996) % (Math.PI * 2), 0);
        const sx = sc * (0.92 + (i % 3) * 0.05);
        const sy = sc * (0.9 + (i % 4) * 0.06);
        dummy.scale.set(sx, sy, sx);
        dummy.updateMatrix();
        prunedInst.setMatrixAt(i, dummy.matrix);
        prunedCrownInst.setMatrixAt(i, dummy.matrix);

        spCol.setHSL(0.24 + (i % 4) * 0.008, 0.16 + (i % 3) * 0.03, 0.9 + (i % 3) * 0.04);
        prunedCrownInst.setColorAt(i, spCol);
      });
      prunedInst.instanceMatrix.needsUpdate = true;
      prunedCrownInst.instanceMatrix.needsUpdate = true;
      if (prunedCrownInst.instanceColor) prunedCrownInst.instanceColor.needsUpdate = true;
      this.group.add(prunedInst);
      this.group.add(prunedCrownInst);
    }

    // 5b. Full lush tree trunks (parks, temples, residential avenues)
    if (allTrees.length > 0) {
      const trunkParts = [];
      const mainTrunk = new THREE.CylinderGeometry(0.135, 0.28, 3.15, 8, 3, true);
      const mtPos = mainTrunk.attributes.position;
      for (let v = 0; v < mtPos.count; v++) {
        let x = mtPos.getX(v);
        const y = mtPos.getY(v);
        let z = mtPos.getZ(v);
        const ny = (y + 1.575) / 3.15;
        if (ny < 0.22) {
          const flare = 1.0 + Math.pow(1.0 - ny / 0.22, 2) * 0.42;
          const lobe = 1.0 + 0.14 * Math.cos(Math.atan2(z, x) * 5.0);
          x *= flare * lobe;
          z *= flare * lobe;
        }
        x += Math.sin(ny * 1.9) * 0.08;
        z += Math.cos(ny * 1.5) * 0.04;
        mtPos.setXYZ(v, x, y, z);
      }
      mainTrunk.computeVertexNormals();
      mainTrunk.translate(0, 1.575, 0);
      trunkParts.push(prepForMerge(mainTrunk, { withUV: true }));
      mainTrunk.dispose();

      const limbSpecs = [
        { p0: [0.05, 2.55, 0.02], p1: [0.85, 3.95, 0.42], r0: 0.105, r1: 0.046 },
        { p0: [-0.04, 2.68, 0.04], p1: [-0.88, 4.1, 0.48], r0: 0.098, r1: 0.044 },
        { p0: [0.02, 2.74, -0.05], p1: [0.18, 4.18, -0.92], r0: 0.096, r1: 0.042 },
        { p0: [-0.02, 2.86, -0.02], p1: [-0.52, 4.65, -0.58], r0: 0.078, r1: 0.036 },
        { p0: [0.04, 2.92, 0.03], p1: [0.46, 4.82, 0.24], r0: 0.074, r1: 0.034 },
      ];
      for (const lb of limbSpecs) {
        _tmpVecA.set(...lb.p0);
        _tmpVecB.set(...lb.p1);
        const dir = _tmpVecB.clone().sub(_tmpVecA);
        const len = dir.length();
        const cyl = new THREE.CylinderGeometry(lb.r1, lb.r0, len, 6, 1, true);
        _tmpQuat.setFromUnitVectors(_tmpUp, dir.clone().normalize());
        cyl.applyQuaternion(_tmpQuat);
        const mid = _tmpVecA.addScaledVector(dir, 0.5);
        cyl.translate(mid.x, mid.y, mid.z);
        trunkParts.push(prepForMerge(cyl, { withUV: true }));
        cyl.dispose();
      }
      const trunkInst = new THREE.InstancedMesh(
        mergeGeometries(trunkParts, false),
        trunkMat,
        allTrees.length,
      );
      trunkParts.forEach((g) => g.dispose());
      trunkInst.castShadow = true;
      trunkInst.receiveShadow = true;
      allTrees.forEach(([tx, tz, sc], i) => {
        const ty = this.terrain.getHeightAt(tx, tz);
        dummy.position.set(tx, ty - 0.06, tz);
        dummy.rotation.set(0, (i * 1.73) % (Math.PI * 2), 0);
        dummy.scale.set(sc, sc * (0.94 + (i % 4) * 0.065), sc);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
      });
      trunkInst.instanceMatrix.needsUpdate = true;
      this.group.add(trunkInst);
    }

    // Botanical alpha-card crowns for park/temple/residential trees
    const buildSpeciesCrowns = (list, species, seed, spreadScale, idxOffset, hueBase, hueStep) => {
      if (list.length === 0) return;
      const leafTex = createBotanicalLeafTexture(species, seed);
      const crownGeom = buildBotanicalCrownGeometry(12, seed + 33, 4.6, spreadScale);
      const crownMat = new THREE.MeshStandardMaterial({
        map: leafTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.0,
      });
      this._injectWindSwayShader(crownMat, 0.065);

      const crownInst = new THREE.InstancedMesh(crownGeom, crownMat, list.length);
      crownInst.castShadow = true;
      crownInst.receiveShadow = true;
      crownInst.userData.skipGtao = true;
      crownInst.customDepthMaterial = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: leafTex,
        alphaTest: 0.42,
      });

      const cCol = new THREE.Color();
      list.forEach(([tx, tz, sc], i) => {
        const gi = idxOffset + i;
        const ty = this.terrain.getHeightAt(tx, tz);
        dummy.position.set(tx, ty - 0.06, tz);
        dummy.rotation.set(0, (gi * 1.73) % (Math.PI * 2), 0);
        dummy.scale.set(sc, sc * (0.94 + (gi % 4) * 0.065), sc);
        dummy.updateMatrix();
        crownInst.setMatrixAt(i, dummy.matrix);

        const h = hueBase + (i % 5) * hueStep;
        const s = 0.14 + (i % 3) * 0.04;
        const l = 0.84 + (i % 4) * 0.05;
        cCol.setHSL(h, s, l);
        crownInst.setColorAt(i, cCol);
      });
      crownInst.instanceMatrix.needsUpdate = true;
      if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
      this.group.add(crownInst);
    };

    buildSpeciesCrowns(zelkovaTrees, 'zelkova', 409, 1.0, 0, 0.24, 0.012);
    buildSpeciesCrowns(sakuraTrees, 'sakura', 517, 0.96, zelkovaTrees.length, 0.23, 0.015);
    buildSpeciesCrowns(
      coniferTrees,
      'conifer',
      631,
      0.92,
      zelkovaTrees.length + sakuraTrees.length,
      0.28,
      0.01,
    );

    // Outer sidewalk cast-iron tree grates (街路樹グレーチング)
    if (planterCoords.length > 0) {
      const curbParts = [];
      const railH = 0.034;
      const railT = 0.12;
      const railL = 1.5;
      const nRail = new THREE.BoxGeometry(railL, railH, railT);
      nRail.translate(0, railH * 0.5, -0.69);
      const sRail = new THREE.BoxGeometry(railL, railH, railT);
      sRail.translate(0, railH * 0.5, 0.69);
      const wRail = new THREE.BoxGeometry(railT, railH, railL - railT * 2);
      wRail.translate(-0.69, railH * 0.5, 0);
      const eRail = new THREE.BoxGeometry(railT, railH, railL - railT * 2);
      eRail.translate(0.69, railH * 0.5, 0);
      curbParts.push(
        createColoredGeomClone(nRail, '#9c9a94'),
        createColoredGeomClone(sRail, '#9c9a94'),
        createColoredGeomClone(wRail, '#9c9a94'),
        createColoredGeomClone(eRail, '#9c9a94'),
      );
      nRail.dispose();
      sRail.dispose();
      wRail.dispose();
      eRail.dispose();
      const curbTemplate = mergeGeometries(curbParts, false);
      curbParts.forEach((g) => g.dispose());
      const soilGeom = new THREE.PlaneGeometry(1.26, 1.26);
      soilGeom.rotateX(-Math.PI / 2);
      const grateTex = createTreeGrateTexture();
      const grateGeom = new THREE.PlaneGeometry(1.26, 1.26);
      grateGeom.rotateX(-Math.PI / 2);
      const grateInst = new THREE.InstancedMesh(
        grateGeom,
        new THREE.MeshStandardMaterial({ map: grateTex, alphaTest: 0.35, roughness: 0.62, metalness: 0.64 }),
        planterCoords.length,
      );
      grateInst.receiveShadow = true;
      grateInst.userData.skipGtao = true;

      planterCoords.forEach(([px, pz], i) => {
        const py = this.terrain.getHeightAt(px, pz);
        const swY = py + 0.1905;
        dummy.position.set(px, swY - 0.02, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this._staticMatteGeoms.push(createColoredGeomClone(curbTemplate, '#ffffff', dummy.matrix));
        dummy.position.y = swY + 0.004;
        dummy.updateMatrix();
        this._staticMatteGeoms.push(createColoredGeomClone(soilGeom, '#33291f', dummy.matrix));
        dummy.position.y = swY + 0.012;
        dummy.updateMatrix();
        grateInst.setMatrixAt(i, dummy.matrix);
      });
      curbTemplate.dispose();
      soilGeom.dispose();
      grateInst.instanceMatrix.needsUpdate = true;
      this.group.add(grateInst);
    }

    // Shared alpha-cutout shrub foliage InstancedMesh for BOTH カンツバキ hedges, lollipop camellias, & outer shrub beds (1 draw call!)
    const totalShrubInstances =
      shrubCoords.length * 2 + camelliaPlanters.length * 2 + lollipopTrees.length * 2;
    if (totalShrubInstances > 0) {
      const shTex = createBotanicalLeafTexture('zelkova', 881);
      const shMat = new THREE.MeshStandardMaterial({
        map: shTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        color: '#8f9e7f',
        roughness: 0.86,
      });
      const shFoliageInst = new THREE.InstancedMesh(buildShrubClusterGeometry(), shMat, totalShrubInstances);
      shFoliageInst.castShadow = true;
      shFoliageInst.receiveShadow = true;
      shFoliageInst.userData.skipGtao = true;
      shFoliageInst.customDepthMaterial = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: shTex,
        alphaTest: 0.42,
      });
      const shCol = new THREE.Color();
      let fi = 0;

      // Low 0.55m tall × 2.4m long dark-stone/brick カンツバキ shrub planters on 駅前通り (t05701.jpg, t05801.jpg)
      const camBoxParts = [];
      const cpBody = new THREE.BoxGeometry(2.4, 0.5, 0.84);
      cpBody.translate(0, 0.25, 0);
      const cpRim = new THREE.BoxGeometry(2.5, 0.06, 0.92);
      cpRim.translate(0, 0.52, 0);
      const cpSoil = new THREE.BoxGeometry(2.2, 0.04, 0.68);
      cpSoil.translate(0, 0.54, 0);
      camBoxParts.push(
        createColoredGeomClone(cpBody, '#4a4540'),
        createColoredGeomClone(cpRim, '#6d6962'),
        createColoredGeomClone(cpSoil, '#2e251d'),
      );
      cpBody.dispose();
      cpRim.dispose();
      cpSoil.dispose();
      const camBoxTpl = mergeGeometries(camBoxParts, false);
      camBoxParts.forEach((g) => g.dispose());
      const blossomGeo = new THREE.SphereGeometry(0.045, 4, 3);
      const loliTrunkGeo = new THREE.CylinderGeometry(0.052, 0.07, 1.32, 6);
      loliTrunkGeo.translate(0, 0.66, 0);

      camelliaPlanters.forEach(([sx, sz, yaw, hasTree], idx) => {
        const sy = this.terrain.getHeightAt(sx, sz);
        const swY = sy + 0.203;
        dummy.position.set(sx, swY - 0.02, sz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this._staticMatteGeoms.push(createColoredGeomClone(camBoxTpl, '#ffffff', dummy.matrix));

        // Clipped evergreen hedge mound (leaves storefronts 100% open!)
        const offsets = hasTree ? [-0.72, 0.72] : [-0.58, 0.58];
        for (const off of offsets) {
          dummy.position.set(sx + Math.cos(yaw) * off, swY + 0.48, sz - Math.sin(yaw) * off);
          dummy.rotation.set(0, yaw + (idx % 3) * 0.15, 0);
          dummy.scale.set(0.95, 0.85, 0.86);
          dummy.updateMatrix();
          shCol.set(idx % 2 === 0 ? '#5b7243' : '#4e653a');
          shFoliageInst.setMatrixAt(fi, dummy.matrix);
          shFoliageInst.setColorAt(fi, shCol);
          fi++;
        }
        // Subtle pink/crimson カンツバキ blossoms dotted atop hedge
        for (let bi = 0; bi < 4; bi++) {
          const boff = -0.82 + bi * 0.54 + ((idx + bi) % 2) * 0.12;
          const bx = sx + Math.cos(yaw) * boff + ((bi % 2) * 0.18 - 0.09);
          const bz = sz - Math.sin(yaw) * boff + ((idx % 2) * 0.16 - 0.08);
          dummy.position.set(bx, swY + 0.78 + (bi % 2) * 0.06, bz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this._staticMatteGeoms.push(
            createColoredGeomClone(blossomGeo, bi % 2 === 0 ? '#c93a5b' : '#df6280', dummy.matrix),
          );
        }
      });
      camBoxTpl.dispose();
      blossomGeo.dispose();

      // Slim lollipop-trimmed evergreen camellia accent trees (t05701 right, t05703 left)
      lollipopTrees.forEach(([lx, lz], idx) => {
        const ly = this.terrain.getHeightAt(lx, lz);
        const swY = ly + 0.203;
        dummy.position.set(lx, swY + 0.44, lz);
        dummy.rotation.set(0, idx * 0.7, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this._staticMatteGeoms.push(createColoredGeomClone(loliTrunkGeo, '#4d4137', dummy.matrix));
        for (const dy of [0, 0.28]) {
          dummy.position.set(lx, swY + 1.56 + dy, lz);
          dummy.rotation.set(0, idx * 1.1 + dy * 3.0, 0);
          dummy.scale.set(0.86, 1.05, 0.86);
          dummy.updateMatrix();
          shCol.set('#3d522c');
          shFoliageInst.setMatrixAt(fi, dummy.matrix);
          shFoliageInst.setColorAt(fi, shCol);
          fi++;
        }
      });
      loliTrunkGeo.dispose();

      // Outer corridor low shrub planters
      const boxParts = [];
      const edgeL = new THREE.BoxGeometry(2.6, 0.24, 0.1);
      edgeL.translate(0, 0.12, -0.44);
      const edgeR = edgeL.clone();
      edgeR.translate(0, 0, 0.88);
      const edgeW = new THREE.BoxGeometry(0.1, 0.24, 0.78);
      edgeW.translate(-1.25, 0.12, 0);
      const edgeE = edgeW.clone();
      edgeE.translate(2.5, 0, 0);
      const bed = new THREE.BoxGeometry(2.4, 0.16, 0.78);
      bed.translate(0, 0.08, 0);
      boxParts.push(
        createColoredGeomClone(edgeL, '#77736b'),
        createColoredGeomClone(edgeR, '#77736b'),
        createColoredGeomClone(edgeW, '#77736b'),
        createColoredGeomClone(edgeE, '#77736b'),
        createColoredGeomClone(bed, '#3c3125'),
      );
      edgeL.dispose();
      edgeR.dispose();
      edgeW.dispose();
      edgeE.dispose();
      bed.dispose();
      const boxTemplate = mergeGeometries(boxParts, false);
      boxParts.forEach((g) => g.dispose());

      shrubCoords.forEach(([sx, sz, yaw]) => {
        const sy = this.terrain.getHeightAt(sx, sz);
        const swY = sy + 0.19;
        dummy.position.set(sx, swY - 0.02, sz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this._staticMatteGeoms.push(createColoredGeomClone(boxTemplate, '#ffffff', dummy.matrix));
        for (const off of [-0.62, 0.62]) {
          dummy.position.set(sx + Math.cos(yaw) * off, swY + 0.1, sz - Math.sin(yaw) * off);
          dummy.rotation.set(0, yaw + off * 0.4, 0);
          dummy.scale.set(1.0, 0.92, 0.92);
          dummy.updateMatrix();
          shCol.set('#64794b');
          shFoliageInst.setMatrixAt(fi, dummy.matrix);
          shFoliageInst.setColorAt(fi, shCol);
          fi++;
        }
      });
      boxTemplate.dispose();

      shFoliageInst.count = fi;
      shFoliageInst.instanceMatrix.needsUpdate = true;
      if (shFoliageInst.instanceColor) shFoliageInst.instanceColor.needsUpdate = true;
      this.group.add(shFoliageInst);
    }

    // ------------------------------------------------------------------------
    // District-Specific Streetlamp Templates (ALL batched into static buckets!)
    // ------------------------------------------------------------------------

    // A. Build reusable Victorian downward-bell saucer-hood lantern template (t05716.jpg)
    const buildVictorianBellLamp = (coords, poleHex, plaqueTile, hasSanomaruBanner, asymmetric = true) => {
      if (coords.length === 0) return;
      const mParts = [];
      const base = new THREE.CylinderGeometry(0.16, 0.24, 0.72, 8);
      base.translate(0, 0.36, 0);
      const shaft = new THREE.CylinderGeometry(0.062, 0.112, 5.25, 8);
      shaft.translate(0, 3.0, 0);
      const collar = new THREE.TorusGeometry(0.115, 0.026, 5, 10);
      collar.rotateX(Math.PI * 0.5);
      collar.translate(0, 4.42, 0);
      const finial = new THREE.ConeGeometry(0.062, 0.24, 6);
      finial.translate(0, 5.96, 0);
      mParts.push(
        createColoredGeomClone(base, poleHex),
        createColoredGeomClone(shaft, poleHex),
        createColoredGeomClone(collar, poleHex),
        createColoredGeomClone(finial, poleHex),
      );
      base.dispose();
      shaft.dispose();
      collar.dispose();
      finial.dispose();

      const bellPts = [];
      const armList = asymmetric
        ? [
            { x: 0.88, y: 5.58 },
            { x: -0.76, y: 4.68 },
          ]
        : [
            { x: 0.74, y: 5.26 },
            { x: -0.74, y: 5.26 },
          ];

      for (const a of armList) {
        const dir = a.x > 0 ? 1 : -1;
        const armBar = new THREE.BoxGeometry(Math.abs(a.x), 0.048, 0.048);
        armBar.translate(a.x * 0.5, a.y, 0);
        const scroll = new THREE.TorusGeometry(0.19, 0.02, 4, 9, Math.PI * 1.15);
        scroll.rotateZ(dir > 0 ? Math.PI * 0.45 : -Math.PI * 0.45);
        scroll.translate(dir * 0.32, a.y - 0.19, 0);
        // Saucer hood cap
        const saucer = new THREE.ConeGeometry(0.29, 0.14, 10);
        saucer.translate(a.x, a.y - 0.16, 0);
        const neck = new THREE.CylinderGeometry(0.045, 0.085, 0.14, 8);
        neck.translate(a.x, a.y - 0.06, 0);
        mParts.push(
          createColoredGeomClone(armBar, poleHex),
          createColoredGeomClone(scroll, poleHex),
          createColoredGeomClone(saucer, poleHex),
          createColoredGeomClone(neck, poleHex),
        );
        armBar.dispose();
        scroll.dispose();
        saucer.dispose();
        neck.dispose();
        bellPts.push([a.x, a.y - 0.3]);
      }
      const mTpl = mergeGeometries(mParts, false);
      mParts.forEach((g) => g.dispose());

      const bParts = [];
      for (const [bx, by] of bellPts) {
        const globe = new THREE.SphereGeometry(0.135, 7, 5);
        globe.scale(1.0, 1.25, 1.0);
        globe.translate(bx, by, 0);
        bParts.push(prepForMerge(globe, { withUV: false }));
        globe.dispose();
      }
      const bTpl = mergeGeometries(bParts, false);
      bParts.forEach((g) => g.dispose());

      const bannerArmGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.62, 5);
      bannerArmGeo.rotateZ(Math.PI * 0.5);

      coords.forEach(([lx, lz, lyaw], i) => {
        const ly = this.terrain.getHeightAt(lx, lz);
        dummy.position.set(lx, ly + 0.18, lz);
        dummy.rotation.set(0, lyaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const m4 = dummy.matrix.clone();
        this._staticMetalGeoms.push(createColoredGeomClone(mTpl, '#ffffff', m4));
        const bg = prepForMerge(bTpl, { withUV: false });
        bg.applyMatrix4(m4);
        this._lampBulbGeoms.push(bg);

        if (plaqueTile === 0) {
          // Gold-on-green 駅前通り oval plaque (t05716.jpg) facing road/pedestrians
          this._addSignQuad(0, 0.92, 0.44, m4, 0.5, 4.92, 0.04);
          this._addSignQuad(0, 0.92, 0.44, m4, 0.5, 4.92, -0.04, Math.PI);
        } else if (plaqueTile === 2 || plaqueTile === 3) {
          // Vertical street plaque hanging under arm
          this._addSignQuad(plaqueTile, 0.3, 0.88, m4, 0.42, 4.35, 0.04);
          this._addSignQuad(plaqueTile, 0.3, 0.88, m4, 0.42, 4.35, -0.04, Math.PI);
        }
        if (hasSanomaruBanner && i % 2 === 0) {
          // Short banner support rod + vertical さのまる banner
          for (const by of [4.25, 3.3]) {
            const ba = createColoredGeomClone(bannerArmGeo, poleHex);
            ba.translate(-0.36, by, 0);
            ba.applyMatrix4(m4);
            this._staticMetalGeoms.push(ba);
          }
          this._addSignQuad(1, 0.52, 0.96, m4, -0.36, 3.78, 0.02);
          this._addSignQuad(1, 0.52, 0.96, m4, -0.36, 3.78, -0.02, Math.PI);
        }
      });
      bannerArmGeo.dispose();
      mTpl.dispose();
      bTpl.dispose();
    };

    // 1. 駅前通り (t05716.jpg)
    buildVictorianBellLamp(ekimaeLamps, '#383a34', 0, true, true);
    // 2. 高砂町中央通り (t05813.jpg)
    buildVictorianBellLamp(takasagoLamps, '#3c423d', 2, false, false);
    // 3. あいさつ通り (t05902.jpg)
    buildVictorianBellLamp(aisatsuLamps, '#6f755a', -1, true, true);
    // 4. ギオン小路 (t051003.jpg)
    buildVictorianBellLamp(gionLamps, '#1d5e43', 3, false, false);

    // B. 三日月通り alternating mint-green / warm-ochre tiered jellyfish pendant lamps (t05906.jpg)
    if (mikazukiLamps.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.052, 0.075, 4.35, 7);
      poleGeo.translate(0, 2.175, 0);
      const armCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 4.15, 0),
        new THREE.Vector3(0.35, 4.82, 0),
        new THREE.Vector3(0.95, 4.78, 0),
      );
      const armGeo = new THREE.TubeGeometry(armCurve, 8, 0.03, 6, false);
      const tier1 = new THREE.CylinderGeometry(0.28, 0.34, 0.12, 10);
      tier1.translate(0.95, 4.58, 0);
      const tier2 = new THREE.CylinderGeometry(0.2, 0.25, 0.14, 10);
      tier2.translate(0.95, 4.42, 0);
      const bulbGeo = new THREE.CylinderGeometry(0.11, 0.15, 0.18, 8);
      bulbGeo.translate(0.95, 4.32, 0);

      mikazukiLamps.forEach(([lx, lz, lyaw, shadeHex]) => {
        const ly = this.terrain.getHeightAt(lx, lz);
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, lyaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const m4 = dummy.matrix.clone();
        this._staticMetalGeoms.push(createColoredGeomClone(poleGeo, '#8c9298', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(armGeo, '#8c9298', m4));
        this._staticDoubleMatteGeoms.push(createColoredGeomClone(tier1, shadeHex, m4));
        this._staticDoubleMatteGeoms.push(createColoredGeomClone(tier2, shadeHex, m4));
        const bg = prepForMerge(bulbGeo, { withUV: false });
        bg.applyMatrix4(m4);
        this._lampBulbGeoms.push(bg);
        this._addSignQuad(4, 0.26, 0.72, m4, 0.22, 3.88, 0.03);
      });
      poleGeo.dispose();
      armGeo.dispose();
      tier1.dispose();
      tier2.dispose();
      bulbGeo.dispose();
    }

    // C. 本町（日光例幣使街道, t051101.jpg）retro curved-neck poles (h≈5.1m) w/ pale-mint ribbed saucer/bell shades (#9ec7b5) + vertical さのまる banners
    if (honchoLamps.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.062, 0.098, 5.1, 8);
      poleGeo.translate(0, 2.55, 0);
      const armCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 4.92, 0),
        new THREE.Vector3(0.48, 5.76, 0),
        new THREE.Vector3(1.22, 5.48, 0),
      );
      const armGeo = new THREE.TubeGeometry(armCurve, 10, 0.036, 6, false);
      const capGeo = new THREE.CylinderGeometry(0.38, 0.43, 0.16, 12);
      capGeo.translate(1.22, 5.36, 0);
      const capRimGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.05, 12);
      capRimGeo.translate(1.22, 5.3, 0);
      const ribGeo = new THREE.CylinderGeometry(0.28, 0.21, 0.26, 12);
      ribGeo.translate(1.22, 5.16, 0);
      const ribCollarGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.04, 12);
      ribCollarGeo.translate(1.22, 5.2, 0);
      const ctrlBoxGeo = new THREE.BoxGeometry(0.16, 0.48, 0.18);
      ctrlBoxGeo.translate(0.14, 4.42, 0);
      const bannerRodGeo = new THREE.BoxGeometry(0.6, 0.032, 0.032);
      bannerRodGeo.translate(0.32, 4.3, 0);
      const bannerRodBotGeo = new THREE.BoxGeometry(0.6, 0.032, 0.032);
      bannerRodBotGeo.translate(0.32, 3.22, 0);

      honchoLamps.forEach(([lx, lz, lyaw]) => {
        const ly = this.terrain.getHeightAt(lx, lz);
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, lyaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const m4 = dummy.matrix.clone();
        this._staticMetalGeoms.push(createColoredGeomClone(poleGeo, '#5c625e', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(armGeo, '#5c625e', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(ctrlBoxGeo, '#cfd5d8', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(bannerRodGeo, '#5c625e', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(bannerRodBotGeo, '#5c625e', m4));
        this._staticDoubleMatteGeoms.push(createColoredGeomClone(capGeo, '#9ec7b5', m4));
        this._staticDoubleMatteGeoms.push(createColoredGeomClone(capRimGeo, '#8eb9a6', m4));
        this._staticDoubleMatteGeoms.push(createColoredGeomClone(ribCollarGeo, '#9ec7b5', m4));
        const bg = prepForMerge(ribGeo, { withUV: false });
        bg.applyMatrix4(m4);
        this._lampBulbGeoms.push(bg);
        this._addSignQuad(1, 0.54, 1.04, m4, 0.34, 3.76, 0.032);
        this._addSignQuad(1, 0.54, 1.04, m4, 0.34, 3.76, -0.032, Math.PI);
      });
      poleGeo.dispose();
      armGeo.dispose();
      capGeo.dispose();
      capRimGeo.dispose();
      ribGeo.dispose();
      ribCollarGeo.dispose();
      ctrlBoxGeo.dispose();
      bannerRodGeo.dispose();
      bannerRodBotGeo.dispose();
    }

    // D. 大町 (t051202.jpg) mint-green tiered UFO/bell lamps w/ red top finial & white ribbed diffuser
    if (omachiLamps.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.056, 0.088, 4.75, 7);
      poleGeo.translate(0, 2.375, 0);
      const armBar = new THREE.BoxGeometry(1.15, 0.055, 0.055);
      armBar.translate(0.55, 4.72, 0);
      const saucer = new THREE.CylinderGeometry(0.38, 0.42, 0.14, 12);
      saucer.translate(1.12, 4.62, 0);
      const finial = new THREE.ConeGeometry(0.08, 0.16, 8);
      finial.translate(1.12, 4.76, 0);
      const diff = new THREE.CylinderGeometry(0.25, 0.18, 0.24, 10);
      diff.translate(1.12, 4.44, 0);

      omachiLamps.forEach(([lx, lz, lyaw], i) => {
        const ly = this.terrain.getHeightAt(lx, lz);
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, lyaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const m4 = dummy.matrix.clone();
        this._staticMetalGeoms.push(createColoredGeomClone(poleGeo, '#7f8488', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(armBar, '#7f8488', m4));
        this._staticDoubleMatteGeoms.push(createColoredGeomClone(saucer, '#7ea89a', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(finial, '#c8462c', m4));
        const bg = prepForMerge(diff, { withUV: false });
        bg.applyMatrix4(m4);
        this._lampBulbGeoms.push(bg);
        if (i % 2 === 0) {
          this._addSignQuad(5, 0.3, 0.86, m4, 0.34, 3.85, 0.03);
          this._addSignQuad(5, 0.3, 0.86, m4, 0.34, 3.85, -0.03, Math.PI);
        }
      });
      poleGeo.dispose();
      armBar.dispose();
      saucer.dispose();
      finial.dispose();
      diff.dispose();
    }

    // E. 大正通り (t05603.jpg) white curved gooseneck poles w/ hanging translucent cube-box lanterns
    if (taishoLamps.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.052, 0.075, 4.45, 7);
      poleGeo.translate(0, 2.225, 0);
      const armCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 4.25, 0),
        new THREE.Vector3(0.45, 5.05, 0),
        new THREE.Vector3(0.95, 4.65, 0),
      );
      const armGeo = new THREE.TubeGeometry(armCurve, 8, 0.028, 6, false);
      const cubeCap = new THREE.BoxGeometry(0.46, 0.06, 0.46);
      cubeCap.translate(0.95, 4.58, 0);
      const cubeBot = new THREE.BoxGeometry(0.46, 0.05, 0.46);
      cubeBot.translate(0.95, 4.16, 0);
      const cubeBulb = new THREE.BoxGeometry(0.4, 0.38, 0.4);
      cubeBulb.translate(0.95, 4.37, 0);

      taishoLamps.forEach(([lx, lz, lyaw]) => {
        const ly = this.terrain.getHeightAt(lx, lz);
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, lyaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const m4 = dummy.matrix.clone();
        this._staticMetalGeoms.push(createColoredGeomClone(poleGeo, '#dfe2e4', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(armGeo, '#dfe2e4', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(cubeCap, '#5c6268', m4));
        this._staticMetalGeoms.push(createColoredGeomClone(cubeBot, '#5c6268', m4));
        const bg = prepForMerge(cubeBulb, { withUV: false });
        bg.applyMatrix4(m4);
        this._lampBulbGeoms.push(bg);
      });
      poleGeo.dispose();
      armGeo.dispose();
      cubeCap.dispose();
      cubeBot.dispose();
      cubeBulb.dispose();
    }

    // F. Twin-globe frosted ball lamps for 江戸街道 / 大祝町通り & 金井通り
    const buildTwinGlobeLamp = (coords, defaultHex) => {
      if (coords.length === 0) return;
      const bBase = new THREE.CylinderGeometry(0.15, 0.22, 0.62, 8);
      bBase.translate(0, 0.31, 0);
      const bShaft = new THREE.CylinderGeometry(0.06, 0.11, 4.95, 8);
      bShaft.translate(0, 2.85, 0);
      const archCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-0.72, 5.25, 0),
        new THREE.Vector3(0, 5.95, 0),
        new THREE.Vector3(0.72, 5.25, 0),
      );
      const bArch = new THREE.TubeGeometry(archCurve, 9, 0.03, 6, false);
      const gParts = [];
      const gL = new THREE.SphereGeometry(0.2, 7, 5);
      gL.translate(-0.72, 5.15, 0);
      const gR = new THREE.SphereGeometry(0.2, 7, 5);
      gR.translate(0.72, 5.15, 0);
      gParts.push(prepForMerge(gL, { withUV: false }), prepForMerge(gR, { withUV: false }));
      gL.dispose();
      gR.dispose();
      const globeTpl = mergeGeometries(gParts, false);
      gParts.forEach((g) => g.dispose());

      coords.forEach(([lx, lz, lyaw, customHex]) => {
        const hex = customHex || defaultHex;
        const ly = this.terrain.getHeightAt(lx, lz);
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, lyaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const m4 = dummy.matrix.clone();
        this._staticMetalGeoms.push(createColoredGeomClone(bBase, hex, m4));
        this._staticMetalGeoms.push(createColoredGeomClone(bShaft, hex, m4));
        this._staticMetalGeoms.push(createColoredGeomClone(bArch, hex, m4));
        const gg = prepForMerge(globeTpl, { withUV: false });
        gg.applyMatrix4(m4);
        this._lampBulbGeoms.push(gg);
      });
      bBase.dispose();
      bShaft.dispose();
      bArch.dispose();
      globeTpl.dispose();
    };

    buildTwinGlobeLamp(edoLamps, '#7f483a');
    buildTwinGlobeLamp(bronzeLampCoords, '#35423d');
  }

  // --------------------------------------------------------------------------
  // 6. Realistic Multi-Part Japanese Vehicles (Moving + Static Parking Lots)
  // --------------------------------------------------------------------------
  _createSharedCarAssets() {
    const beamGeom = new THREE.PlaneGeometry(2.1, 8.8);
    beamGeom.rotateX(-Math.PI * 0.5);

    const shadowGeom = new THREE.PlaneGeometry(2.15, 4.65);
    shadowGeom.rotateX(-Math.PI * 0.5);

    const detailAtlas = createVehicleDetailAtlas();

    const movingDetailMat = new THREE.MeshStandardMaterial({
      map: detailAtlas.map,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: detailAtlas.emissiveMap,
      emissiveIntensity: 0.55,
      roughness: 0.22,
      metalness: 0.08,
    });

    const parkedDetailMat = new THREE.MeshStandardMaterial({
      map: detailAtlas.map,
      roughness: 0.34,
      metalness: 0.12,
    });

    const beamMat = new THREE.MeshBasicMaterial({
      map: createHeadlightBeamTexture(),
      color: '#ffe8b8',
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    return {
      wheelGeom: new THREE.CylinderGeometry(0.3, 0.3, 0.21, 10),
      hubGeom: new THREE.CylinderGeometry(0.18, 0.18, 0.035, 8),
      wellGeom: new THREE.CylinderGeometry(0.36, 0.36, 0.24, 8, 1, false, 0, Math.PI),
      hlGeom: new THREE.BoxGeometry(0.3, 0.13, 0.06),
      tlGeom: new THREE.BoxGeometry(0.32, 0.12, 0.06),
      plateGeom: new THREE.BoxGeometry(0.34, 0.16, 0.025),
      carGlossMat: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.2,
        metalness: 0.44,
        envMapIntensity: 1.15,
      }),
      carMatteMat: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.8,
        metalness: 0.12,
      }),
      glassMat: new THREE.MeshStandardMaterial({
        color: '#172330',
        roughness: 0.08,
        metalness: 0.78,
        envMapIntensity: 1.35,
      }),
      detailAtlas,
      movingDetailMat,
      parkedDetailMat,
      headlightMat: movingDetailMat,
      taillightMat: movingDetailMat,
      beamMat,
      beamGeom,
      shadowMat: new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(),
        transparent: true,
        depthWrite: false,
      }),
      shadowGeom,
    };
  }

  _collectVehicleParts(sp, shared, { separateGlass = false } = {}) {
    const kind = sp.kind || 'hatchback';
    const isTaxi = Boolean(sp.taxi) || kind === 'taxi';
    const bodyCol = sp.color || '#f0f2f5';
    const chromeCol = '#d0d7de';
    const glassCol = '#14202d';
    const trimCol = '#24282e';
    const wheelCol = '#181a1e';
    const wellCol = '#0d0e11';
    const bedCol = '#393f46';

    const glossyParts = [];
    const matteParts = [];
    const glassParts = [];
    const detailParts = [];

    const pushGloss = (
      g,
      colHex,
      x = 0,
      y = 0,
      z = 0,
      rx = 0,
      ry = 0,
      rz = 0,
      sx = 1,
      sy = 1,
      sz = 1,
      disposeSrc = true,
    ) => {
      const c = createColoredGeomClone(g, colHex);
      if (rx || ry || rz) {
        _tmpEuler.set(rx, ry, rz, 'XYZ');
        c.applyMatrix4(
          new THREE.Matrix4().compose(
            new THREE.Vector3(x, y, z),
            new THREE.Quaternion().setFromEuler(_tmpEuler),
            new THREE.Vector3(sx, sy, sz),
          ),
        );
      } else if (sx !== 1 || sy !== 1 || sz !== 1 || x || y || z) {
        c.scale(sx, sy, sz);
        c.translate(x, y, z);
      }
      glossyParts.push(c);
      if (disposeSrc) g.dispose();
    };

    const pushMatte = (
      g,
      colHex,
      x = 0,
      y = 0,
      z = 0,
      rx = 0,
      ry = 0,
      rz = 0,
      sx = 1,
      sy = 1,
      sz = 1,
      disposeSrc = true,
    ) => {
      const c = createColoredGeomClone(g, colHex);
      if (rx || ry || rz) {
        _tmpEuler.set(rx, ry, rz, 'XYZ');
        c.applyMatrix4(
          new THREE.Matrix4().compose(
            new THREE.Vector3(x, y, z),
            new THREE.Quaternion().setFromEuler(_tmpEuler),
            new THREE.Vector3(sx, sy, sz),
          ),
        );
      } else if (sx !== 1 || sy !== 1 || sz !== 1 || x || y || z) {
        c.scale(sx, sy, sz);
        c.translate(x, y, z);
      }
      matteParts.push(c);
      if (disposeSrc) g.dispose();
    };

    const pushGlass = (g, x = 0, y = 0, z = 0, rx = 0) => {
      if (separateGlass) {
        const c = prepForMerge(g, { withUV: false });
        if (rx) c.rotateX(rx);
        if (x || y || z) c.translate(x, y, z);
        glassParts.push(c);
        g.dispose();
      } else {
        pushGloss(g, glassCol, x, y, z, rx, 0, 0, 1, 1, 1, true);
      }
    };

    const pushDetail = (g, uvRect, x = 0, y = 0, z = 0, disposeSrc = true) => {
      const c = prepForMerge(g, { withUV: true });
      remapGeometryUV(c, ...uvRect);
      if (x || y || z) c.translate(x, y, z);
      detailParts.push(c);
      if (disposeSrc) g.dispose();
    };

    const addWheels = (wx, wOffZ, scale = 1.0) => {
      for (const x of [-wx, wx]) {
        for (const z of [-wOffZ, wOffZ]) {
          pushMatte(
            shared.wellGeom,
            wellCol,
            x * 0.94,
            0.3 * scale,
            z,
            -Math.PI * 0.5,
            0,
            Math.PI * 0.5,
            scale,
            scale,
            scale,
            false,
          );
          pushMatte(
            shared.wheelGeom,
            wheelCol,
            x,
            0.29 * scale,
            z,
            0,
            0,
            Math.PI * 0.5,
            scale,
            scale,
            scale,
            false,
          );
          pushGloss(
            shared.hubGeom,
            chromeCol,
            x + (x > 0 ? 0.1 * scale : -0.1 * scale),
            0.29 * scale,
            z,
            0,
            0,
            Math.PI * 0.5,
            scale,
            scale,
            scale,
            false,
          );
        }
      }
    };

    const addLightsAndPlates = (halfL, halfW, hlY, tlY, plateKind) => {
      const uv = shared.detailAtlas.uv;
      const plateUv =
        plateKind === 'yellow' ? uv.yellowPlate : plateKind === 'green' ? uv.greenPlate : uv.whitePlate;
      pushDetail(shared.plateGeom, plateUv, 0, 0.42, halfL + 0.072, false);
      pushDetail(shared.plateGeom, plateUv, 0, 0.42, -halfL - 0.072, false);
      for (const sx of [-1, 1]) {
        pushDetail(shared.hlGeom, uv.headlight, sx * (halfW * 0.66), hlY, halfL + 0.055, false);
        pushDetail(shared.tlGeom, uv.taillight, sx * (halfW * 0.66), tlY, -halfL - 0.055, false);
      }
    };

    let beamBaseZ = 2.1;
    let shadowScale = [1.0, 1.0];

    if (kind === 'kei_wagon') {
      pushGloss(
        buildExtrudedCarBody(
          [
            [-1.64, 0.26],
            [1.66, 0.26],
            [1.68, 0.72],
            [1.56, 0.9],
            [1.2, 0.98],
            [0.96, 1.72],
            [-1.42, 1.74],
            [-1.62, 1.62],
          ],
          1.48,
          0.07,
        ),
        bodyCol,
      );
      pushGlass(new THREE.BoxGeometry(1.42, 0.56, 2.3), 0, 1.33, -0.18);
      pushGlass(new THREE.BoxGeometry(1.36, 0.58, 0.14), 0, 1.32, 1.04, -0.3);
      pushGlass(new THREE.BoxGeometry(1.32, 0.52, 0.08), 0, 1.34, -1.56);
      pushMatte(new THREE.BoxGeometry(1.45, 0.58, 0.1), trimCol, 0, 1.33, 0.04);
      pushGloss(new THREE.BoxGeometry(1.45, 0.58, 0.12), bodyCol, 0, 1.33, -0.82);
      pushGloss(new THREE.BoxGeometry(0.14, 0.1, 0.09), bodyCol, -0.78, 1.02, 0.82);
      pushGloss(new THREE.BoxGeometry(0.14, 0.1, 0.09), bodyCol, 0.78, 1.02, 0.82);
      addWheels(0.7, 1.08, 0.86);
      addLightsAndPlates(1.68, 0.74, 0.68, 0.84, 'yellow');
      shadowScale = [0.84, 0.8];
      beamBaseZ = 1.7;
    } else if (kind === 'kei_truck') {
      pushGloss(
        buildExtrudedCarBody(
          [
            [-0.08, 0.28],
            [1.62, 0.28],
            [1.65, 0.78],
            [1.48, 0.96],
            [1.18, 1.66],
            [-0.06, 1.68],
          ],
          1.48,
          0.06,
        ),
        bodyCol,
      );
      pushMatte(new THREE.BoxGeometry(1.48, 0.14, 1.88), bedCol, 0, 0.6, -0.96);
      pushGloss(new THREE.BoxGeometry(0.06, 0.34, 1.88), bodyCol, -0.71, 0.82, -0.96);
      pushGloss(new THREE.BoxGeometry(0.06, 0.34, 1.88), bodyCol, 0.71, 0.82, -0.96);
      pushGloss(new THREE.BoxGeometry(1.48, 0.34, 0.06), bodyCol, 0, 0.82, -1.87);
      pushGlass(new THREE.BoxGeometry(1.36, 0.56, 0.12), 0, 1.29, 1.32, -0.34);
      pushGlass(new THREE.BoxGeometry(1.42, 0.5, 0.72), 0, 1.3, 0.62);
      pushMatte(new THREE.BoxGeometry(1.52, 0.18, 0.12), trimCol, 0, 0.34, 1.62);
      pushMatte(new THREE.BoxGeometry(0.72, 0.42, 0.68), '#9c7850', -0.24, 0.88, -0.78);
      addWheels(0.7, 1.02, 0.84);
      addLightsAndPlates(1.66, 0.74, 0.62, 0.58, 'yellow');
      shadowScale = [0.84, 0.82];
      beamBaseZ = 1.68;
    } else if (kind === 'hatchback') {
      pushGloss(
        buildExtrudedCarBody(
          [
            [-1.92, 0.25],
            [1.96, 0.25],
            [1.98, 0.64],
            [1.74, 0.8],
            [0.98, 0.9],
            [0.35, 1.44],
            [-1.18, 1.44],
            [-1.82, 0.96],
            [-1.96, 0.64],
          ],
          1.7,
          0.09,
        ),
        bodyCol,
      );
      pushGlass(new THREE.BoxGeometry(1.56, 0.44, 1.78), 0, 1.15, -0.35);
      pushGlass(new THREE.BoxGeometry(1.48, 0.58, 0.1), 0, 1.14, 0.64, -0.82);
      pushGlass(new THREE.BoxGeometry(1.42, 0.54, 0.1), 0, 1.16, -1.46, 0.72);
      pushMatte(new THREE.BoxGeometry(1.6, 0.46, 0.09), trimCol, 0, 1.15, -0.22);
      pushGloss(new THREE.BoxGeometry(0.16, 0.09, 0.1), bodyCol, -0.88, 0.94, 0.52);
      pushGloss(new THREE.BoxGeometry(0.16, 0.09, 0.1), bodyCol, 0.88, 0.94, 0.52);
      addWheels(0.79, 1.24, 0.95);
      addLightsAndPlates(1.98, 0.84, 0.58, 0.78, 'white');
      shadowScale = [0.95, 0.88];
      beamBaseZ = 2.0;
    } else {
      pushGloss(
        buildExtrudedCarBody(
          [
            [-2.2, 0.26],
            [2.22, 0.26],
            [2.24, 0.64],
            [1.96, 0.84],
            [1.05, 0.92],
            [0.42, 1.44],
            [-0.95, 1.44],
            [-1.52, 0.92],
            [-2.12, 0.86],
            [-2.22, 0.62],
          ],
          1.74,
          0.09,
        ),
        bodyCol,
      );
      pushGlass(new THREE.BoxGeometry(1.6, 0.44, 1.88), 0, 1.16, -0.26);
      pushGlass(new THREE.BoxGeometry(1.52, 0.58, 0.1), 0, 1.14, 0.74, -0.82);
      pushGlass(new THREE.BoxGeometry(1.48, 0.56, 0.1), 0, 1.14, -1.24, 0.76);
      pushMatte(new THREE.BoxGeometry(1.63, 0.46, 0.09), trimCol, 0, 1.16, -0.2);
      pushGloss(new THREE.BoxGeometry(0.84, 0.2, 0.06), chromeCol, 0, 0.56, 2.23);
      pushGloss(new THREE.BoxGeometry(0.16, 0.09, 0.11), bodyCol, -0.9, 0.96, 0.58);
      pushGloss(new THREE.BoxGeometry(0.16, 0.09, 0.11), bodyCol, 0.9, 0.96, 0.58);

      if (isTaxi) {
        pushDetail(new THREE.BoxGeometry(0.46, 0.18, 0.22), shared.detailAtlas.uv.lantern, 0, 1.56, -0.1);
        pushGloss(new THREE.BoxGeometry(1.78, 0.065, 4.18), chromeCol, 0, 0.62, 0);
        pushDetail(
          new THREE.BoxGeometry(0.18, 0.08, 0.04),
          shared.detailAtlas.uv.taillight,
          0.38,
          1.01,
          0.95,
        );
      }

      addWheels(0.82, 1.38, 1.0);
      addLightsAndPlates(2.24, 0.87, 0.6, 0.72, isTaxi ? 'green' : 'white');
      shadowScale = [1.0, 1.0];
      beamBaseZ = 2.26;
    }

    return { glossyParts, matteParts, glassParts, detailParts, shadowScale, beamBaseZ };
  }

  _buildVehicleMesh(sp, shared, { includeBeams = true } = {}) {
    const car = new THREE.Group();
    const parts = this._collectVehicleParts(sp, shared, { separateGlass: false });

    const glossMesh = new THREE.Mesh(mergeGeometries(parts.glossyParts, false), shared.carGlossMat);
    parts.glossyParts.forEach((g) => g.dispose());
    glossMesh.castShadow = true;
    glossMesh.receiveShadow = true;
    car.add(glossMesh);

    const matteMesh = new THREE.Mesh(mergeGeometries(parts.matteParts, false), shared.carMatteMat);
    parts.matteParts.forEach((g) => g.dispose());
    matteMesh.castShadow = true;
    matteMesh.receiveShadow = true;
    car.add(matteMesh);

    const detailMesh = new THREE.Mesh(mergeGeometries(parts.detailParts, false), shared.movingDetailMat);
    parts.detailParts.forEach((g) => g.dispose());
    car.add(detailMesh);

    car.userData.shadowScale = parts.shadowScale;
    car.userData.beamBaseZ = parts.beamBaseZ;
    void includeBeams;
    return car;
  }

  /**
   * Dynamic API: spawn batched static parked Japanese vehicles inside chunk parking[] polygons.
   * Caps at 9 nicely spaced cars per lot and merges ALL parked cars in the chunk into 5 draw calls total.
   */
  registerChunkParking(chunkKey, parkingList) {
    if (!Array.isArray(parkingList) || parkingList.length === 0) return;
    if (this.parkedChunkGroups.has(chunkKey)) return;

    const rand = makeRng(Array.from(String(chunkKey)).reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17));
    const parkedPalette = [
      { kind: 'kei_wagon', color: '#f0f2f4' },
      { kind: 'kei_wagon', color: '#c4ccd4' },
      { kind: 'hatchback', color: '#e6eaee' },
      { kind: 'hatchback', color: '#2b3b4e' },
      { kind: 'hatchback', color: '#9c322c' },
      { kind: 'sedan', color: '#5c636c' },
      { kind: 'sedan', color: '#d8dad6' },
      { kind: 'kei_truck', color: '#f2f3f0' },
    ];

    const chunkGloss = [];
    const chunkMatte = [];
    const chunkGlass = [];
    const chunkDetail = [];
    const chunkShadows = [];
    const dummy = new THREE.Object3D();

    let totalPlaced = 0;
    let sumX = 0;
    let sumZ = 0;

    for (const lot of parkingList) {
      const pts = lot?.pts;
      if (!Array.isArray(pts) || pts.length < 3) continue;
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
      for (const [px, pz] of pts) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
      const lotYaw = lot.yaw || 0;
      const cosY = Math.cos(lotYaw);
      const sinY = Math.sin(lotYaw);
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const w = Math.min(maxX - minX, 34);
      const d = Math.min(maxZ - minZ, 34);

      const maxPerLot = 9;
      let lotPlaced = 0;

      for (let rx = -w * 0.36; rx <= w * 0.36 && lotPlaced < maxPerLot; rx += 3.3) {
        for (let rz = -d * 0.36; rz <= d * 0.36 && lotPlaced < maxPerLot; rz += 6.6) {
          if (rand() > 0.44) continue;
          const wx = cx + rx * cosY - rz * sinY;
          const wz = cz + rx * sinY + rz * cosY;
          if (!pointInPoly2D(wx, wz, pts)) continue;

          const spec = parkedPalette[Math.floor(rand() * parkedPalette.length)];
          const lotY = Number.isFinite(lot.y) ? lot.y : this.terrain.getHeightAt(wx, wz);
          dummy.position.set(wx, lotY + 0.03, wz);
          dummy.rotation.set(0, lotYaw + (rand() > 0.5 ? 0 : Math.PI), 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          const m4 = dummy.matrix;

          const parts = this._collectVehicleParts(spec, this._sharedCarAssets, { separateGlass: true });
          parts.glossyParts.forEach((g) => {
            g.applyMatrix4(m4);
            chunkGloss.push(g);
          });
          parts.matteParts.forEach((g) => {
            g.applyMatrix4(m4);
            chunkMatte.push(g);
          });
          parts.glassParts.forEach((g) => {
            g.applyMatrix4(m4);
            chunkGlass.push(g);
          });
          parts.detailParts.forEach((g) => {
            g.applyMatrix4(m4);
            chunkDetail.push(g);
          });

          const sq = prepForMerge(this._sharedCarAssets.shadowGeom, { withUV: true });
          sq.scale(parts.shadowScale[0], 1, parts.shadowScale[1]);
          sq.translate(0, 0.032, 0);
          sq.applyMatrix4(m4);
          chunkShadows.push(sq);

          sumX += wx;
          sumZ += wz;
          lotPlaced++;
          totalPlaced++;
        }
      }
    }

    if (totalPlaced === 0) return;

    const grp = new THREE.Group();
    grp.name = `ParkedChunk_${chunkKey}`;
    const shadowCasters = [];

    const addMerged = (geoms, mat, castShadow, receiveShadow, skipGtao = false) => {
      if (geoms.length === 0) return;
      const merged = mergeGeometries(geoms, false);
      geoms.forEach((g) => g.dispose());
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      if (skipGtao) mesh.userData.skipGtao = true;
      if (castShadow) shadowCasters.push(mesh);
      grp.add(mesh);
    };

    addMerged(chunkGloss, this._sharedCarAssets.carGlossMat, true, true);
    addMerged(chunkMatte, this._sharedCarAssets.carMatteMat, true, true);
    addMerged(chunkGlass, this._sharedCarAssets.glassMat, false, true);
    addMerged(chunkDetail, this._sharedCarAssets.parkedDetailMat, false, false);
    addMerged(chunkShadows, this._sharedCarAssets.shadowMat, false, false, true);

    grp.userData.centerX = sumX / totalPlaced;
    grp.userData.centerZ = sumZ / totalPlaced;
    grp.userData.shadowCasters = shadowCasters;

    this.parkedChunkGroups.set(chunkKey, grp);
    this.parkedGroup.add(grp);
  }

  unregisterChunkParking(chunkKey) {
    const grp = this.parkedChunkGroups.get(chunkKey);
    if (!grp) return;
    grp.traverse((obj) => {
      if (obj.isMesh && obj.geometry) {
        obj.geometry.dispose();
      }
    });
    this.parkedGroup.remove(grp);
    this.parkedChunkGroups.delete(chunkKey);
  }

  onChunkLoaded(chunkKey, chunkData) {
    this.registerChunkParking(chunkKey, chunkData?.parking);
    if (this.yukaCrowd && Array.isArray(chunkData?.buildings)) {
      this.yukaCrowd.addBuildingObstacles(chunkData.buildings);
    }
  }

  onChunkUnloaded(chunkKey) {
    this.unregisterChunkParking(chunkKey);
  }

  _buildAmbientLifePool() {
    // Rich mix of Japanese vehicles: dark-navy station taxi, yellow taxi, kei tall wagon, hatchback, sedan, kei truck
    const carSpecs = [
      {
        kind: 'taxi',
        color: '#1a2434',
        taxi: true,
        laneX: -11.4,
        zStart: 35,
        zEnd: 252,
        dir: 1,
        speed: 7.4,
        axis: 'z',
      },
      {
        kind: 'kei_wagon',
        color: '#f1f3f5',
        taxi: false,
        laneX: -6.0,
        zStart: 252,
        zEnd: 32,
        dir: -1,
        speed: 7.8,
        axis: 'z',
      },
      {
        kind: 'kei_truck',
        color: '#f0f1ed',
        taxi: false,
        laneZ: 307.6,
        xStart: -195,
        xEnd: 85,
        dir: 1,
        speed: 7.0,
        axis: 'x',
      },
      {
        kind: 'taxi',
        color: '#e6b822',
        taxi: true,
        laneX: -11.4,
        zStart: 135,
        zEnd: 258,
        dir: 1,
        speed: 7.2,
        axis: 'z',
      },
      {
        kind: 'hatchback',
        color: '#b9362b',
        taxi: false,
        laneZ: 311.8,
        xStart: 85,
        xEnd: -195,
        dir: -1,
        speed: 8.1,
        axis: 'x',
      },
      {
        kind: 'sedan',
        color: '#c4ccd6',
        taxi: false,
        laneX: -6.0,
        zStart: 220,
        zEnd: 34,
        dir: -1,
        speed: 8.4,
        axis: 'z',
      },
      {
        kind: 'kei_wagon',
        color: '#c8d0d8',
        taxi: false,
        laneZ: 307.6,
        xStart: -280,
        xEnd: -50,
        dir: 1,
        speed: 6.9,
        axis: 'x',
      },
    ];

    carSpecs.forEach((sp, i) => {
      const car = this._buildVehicleMesh(sp, this._sharedCarAssets, { includeBeams: true });
      this.lifeGroup.add(car);
      this.vehicles.push({
        mesh: car,
        active: true,
        ...sp,
        t: (i * 0.17 + 0.08) % 1.0,
      });
    });

    // Shared 1-draw-call InstancedMeshes for all moving vehicle contact shadows & headlight beams
    this._carShadowInst = new THREE.InstancedMesh(
      this._sharedCarAssets.shadowGeom,
      this._sharedCarAssets.shadowMat,
      this.vehicles.length,
    );
    this._carShadowInst.userData.skipGtao = true;
    this._carShadowInst.frustumCulled = false;
    this.lifeGroup.add(this._carShadowInst);

    this._carBeamInst = new THREE.InstancedMesh(
      this._sharedCarAssets.beamGeom,
      this._sharedCarAssets.beamMat,
      this.vehicles.length * 2,
    );
    this._carBeamInst.userData.skipGtao = true;
    this._carBeamInst.frustumCulled = false;
    this._carBeamInst.visible = false;
    this.headlightBeamMats.push(this._sharedCarAssets.beamMat);
    this.lifeGroup.add(this._carBeamInst);

    // Background pedestrians (1 merged vertex-colored fallback mesh swapped seamlessly once GNM GLB loads)
    const walkerSpecs = [
      {
        jacket: '#c4b8a3',
        tint: '#ffffff',
        pants: '#22252a',
        x0: -16.8,
        z0: 38,
        x1: -19.2,
        z1: 185,
        speed: 1.22,
        model: 'ped',
        swLift: 0.203,
      },
      {
        jacket: '#313d4f',
        tint: '#ccd8e6',
        pants: '#1f2126',
        x0: -2.4,
        z0: 190,
        x1: 0.4,
        z1: 38,
        speed: 1.31,
        model: 'pro',
        swLift: 0.203,
      },
      {
        jacket: '#594a3c',
        tint: '#aec0d4',
        pants: '#2b2d33',
        x0: -32,
        z0: 315.4,
        x1: -115,
        z1: 311.2,
        speed: 1.18,
        model: 'ped',
        swLift: 0.1905,
      },
      {
        jacket: '#8c4336',
        tint: '#d4a39a',
        pants: '#23262b',
        x0: -592,
        z0: 536,
        x1: -644,
        z1: 576,
        speed: 1.08,
        model: 'ped',
        swLift: 0.04,
      },
      {
        jacket: '#4d5c4e',
        tint: '#becab4',
        pants: '#25282e',
        x0: -6,
        z0: -268,
        x1: -12,
        z1: -298,
        speed: 1.05,
        model: 'pro',
        swLift: 0.04,
      },
      {
        jacket: '#d4cab8',
        tint: '#ede2d0',
        pants: '#20242c',
        x0: -20.6,
        z0: 210,
        x1: -22.2,
        z1: 256,
        speed: 1.26,
        model: 'ped',
        swLift: 0.203,
      },
      {
        jacket: '#38383d',
        tint: '#a4aeb8',
        pants: '#1b1d22',
        x0: -4.2,
        z0: 248,
        x1: -2.8,
        z1: 205,
        speed: 1.2,
        model: 'ped',
        swLift: 0.203,
      },
    ];

    // Single shared InstancedMesh for subtle pedestrian ground contact shadow ovals
    const pShadowCanvas = document.createElement('canvas');
    pShadowCanvas.width = 64;
    pShadowCanvas.height = 64;
    const psCtx = pShadowCanvas.getContext('2d');
    const psGrad = psCtx.createRadialGradient(32, 32, 3, 32, 32, 30);
    psGrad.addColorStop(0.0, 'rgba(12, 15, 20, 0.48)');
    psGrad.addColorStop(0.48, 'rgba(12, 15, 20, 0.24)');
    psGrad.addColorStop(1.0, 'rgba(12, 15, 20, 0.0)');
    psCtx.fillStyle = psGrad;
    psCtx.fillRect(0, 0, 64, 64);
    const pShadowTex = new THREE.CanvasTexture(pShadowCanvas);
    const pShadowGeom = new THREE.CircleGeometry(0.37, 16);
    pShadowGeom.rotateX(-Math.PI / 2);
    const pShadowMat = new THREE.MeshBasicMaterial({
      map: pShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this._pedShadowInst = new THREE.InstancedMesh(pShadowGeom, pShadowMat, walkerSpecs.length);
    this._pedShadowInst.renderOrder = 3;
    this._pedShadowInst.userData.skipGtao = true;
    this._pedShadowInst.frustumCulled = false;
    this.lifeGroup.add(this._pedShadowInst);

    const fallbackMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74 });
    const torsoBase = new THREE.CapsuleGeometry(0.21, 0.44, 3, 6);
    torsoBase.translate(0, 1.12, 0);
    const headBase = new THREE.SphereGeometry(0.135, 8, 6);
    headBase.translate(0, 1.56, 0);
    const hairBase = new THREE.SphereGeometry(0.142, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.6);
    hairBase.rotateX(-0.18);
    hairBase.translate(0, 1.58, -0.01);
    const legBase = new THREE.CapsuleGeometry(0.075, 0.56, 2, 5);
    const armBase = new THREE.CapsuleGeometry(0.062, 0.44, 2, 5);

    walkerSpecs.forEach((wp, idx) => {
      const container = new THREE.Group();
      const parts = [
        createColoredGeomClone(torsoBase, wp.jacket),
        createColoredGeomClone(headBase, '#e2b99b'),
        createColoredGeomClone(hairBase, '#1e1b1a'),
        createColoredGeomClone(legBase, wp.pants, new THREE.Matrix4().makeTranslation(-0.1, 0.56, 0)),
        createColoredGeomClone(legBase, wp.pants, new THREE.Matrix4().makeTranslation(0.1, 0.56, 0)),
        createColoredGeomClone(armBase, wp.jacket, new THREE.Matrix4().makeTranslation(-0.26, 1.12, 0)),
        createColoredGeomClone(armBase, wp.jacket, new THREE.Matrix4().makeTranslation(0.26, 1.12, 0)),
      ];
      const fallback = new THREE.Mesh(mergeGeometries(parts, false), fallbackMat);
      parts.forEach((g) => g.dispose());
      container.add(fallback);
      this.lifeGroup.add(container);

      this.npcWalkers.push({
        mesh: container,
        fallback,
        gnmRig: null,
        active: true,
        ...wp,
        phase: (idx * 0.29) % 1.0,
        dir: 1,
        strideTime: idx * 1.7,
      });
    });
    torsoBase.dispose();
    headBase.dispose();
    hairBase.dispose();
    legBase.dispose();
    armBase.dispose();
  }

  _extractGnmRig(model, tintHex) {
    model.updateMatrixWorld(true);
    const bones = {};
    const tint = new THREE.Color(tintHex || '#ffffff');
    const isNeutralTint =
      Math.abs(tint.r - 1) < 0.01 && Math.abs(tint.g - 1) < 0.01 && Math.abs(tint.b - 1) < 0.01;
    const worldQ = new THREE.Quaternion();
    const jacketBoneNames = new Set([
      'spine_1',
      'spine_2',
      'spine_3',
      'left_shoulder',
      'left_arm',
      'left_elbow',
      'right_shoulder',
      'right_arm',
      'right_elbow',
    ]);
    const skinGuardBoneNames = new Set(['head', 'neck', 'left_hand', 'right_hand']);

    model.traverse((obj) => {
      if (obj.isBone && obj.name) {
        obj.getWorldQuaternion(worldQ);
        bones[obj.name] = {
          bone: obj,
          restLocalQuat: obj.quaternion.clone(),
          restWorldQuat: worldQ.clone(),
          restWorldQuatInv: worldQ.clone().invert(),
          restPos: obj.position.clone(),
        };
      }
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.isSkinnedMesh) {
          obj.frustumCulled = false;
        }

        if (
          !isNeutralTint &&
          obj.isSkinnedMesh &&
          obj.geometry?.attributes?.color &&
          obj.geometry?.attributes?.skinIndex &&
          obj.geometry?.attributes?.skinWeight &&
          obj.skeleton?.bones
        ) {
          const g = obj.geometry.clone();
          const colAttr = g.attributes.color;
          const posAttr = g.attributes.position;
          const si = g.attributes.skinIndex;
          const sw = g.attributes.skinWeight;
          const boneList = obj.skeleton.bones;
          const coatIdx = new Set();
          const guardIdx = new Set();
          boneList.forEach((b, bi) => {
            if (jacketBoneNames.has(b.name)) coatIdx.add(bi);
            if (skinGuardBoneNames.has(b.name)) guardIdx.add(bi);
          });

          for (let i = 0; i < colAttr.count; i++) {
            let cw = 0;
            let gw = 0;
            const i0 = si.getX(i),
              i1 = si.getY(i),
              i2 = si.getZ(i),
              i3 = si.getW(i);
            const w0 = sw.getX(i),
              w1 = sw.getY(i),
              w2 = sw.getZ(i),
              w3 = sw.getW(i);
            if (coatIdx.has(i0)) cw += w0;
            if (coatIdx.has(i1)) cw += w1;
            if (coatIdx.has(i2)) cw += w2;
            if (coatIdx.has(i3)) cw += w3;
            if (guardIdx.has(i0)) gw += w0;
            if (guardIdx.has(i1)) gw += w1;
            if (guardIdx.has(i2)) gw += w2;
            if (guardIdx.has(i3)) gw += w3;
            const vy = posAttr.getY(i);
            const r = colAttr.getX(i),
              gr = colAttr.getY(i),
              bl = colAttr.getZ(i);
            const lum = r * 0.2126 + gr * 0.7152 + bl * 0.0722;
            if (cw > 0.65 && gw < 0.04 && vy > 0.78 && vy < 1.44 && lum > 0.08) {
              const mix = THREE.MathUtils.clamp((cw - 0.65) / 0.3, 0, 1);
              colAttr.setXYZ(
                i,
                r * THREE.MathUtils.lerp(1, tint.r, mix),
                gr * THREE.MathUtils.lerp(1, tint.g, mix),
                bl * THREE.MathUtils.lerp(1, tint.b, mix),
              );
            }
          }
          colAttr.needsUpdate = true;
          obj.geometry = g;
        }

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const cloned = mats.map((m) => {
          if (!m) return m;
          const cm = m.clone();
          if (obj.geometry?.attributes?.color) cm.vertexColors = true;
          cm.roughness = Math.max(cm.roughness ?? 0.68, 0.62);
          cm.envMapIntensity = 0.52;
          return cm;
        });
        obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
      }
    });

    return { model, bones };
  }

  _applyCharBoneRot(entry, rx, ry, rz) {
    if (!entry) return;
    _tmpEuler.set(rx, ry, rz, 'YXZ');
    _tmpDeltaQ.setFromEuler(_tmpEuler);
    entry.bone.quaternion
      .copy(entry.restLocalQuat)
      .multiply(entry.restWorldQuatInv)
      .multiply(_tmpDeltaQ)
      .multiply(entry.restWorldQuat);
  }

  _loadGnmPedestriansAsync() {
    const loader = new GLTFLoader();

    const attachModel = (gltf, targetKind) => {
      this.npcWalkers.forEach((ped) => {
        if (ped.gnmRig) return;
        if (targetKind !== 'any' && ped.model !== targetKind) return;
        const clone = SkeletonUtils.clone(gltf.scene);
        const rig = this._extractGnmRig(clone, ped.tint);
        const hScale = targetKind === 'pro' ? 0.98 : 0.97 + ped.phase * 0.08;
        clone.scale.setScalar(hScale);
        ped.mesh.add(clone);
        ped.fallback.visible = false;
        ped.gnmRig = rig;
      });
    };

    loader.load(
      'models/pedestrian_gnm.glb',
      (gltf) => {
        attachModel(gltf, 'ped');
        this._pedGltf = gltf;
      },
      undefined,
      () => {},
    );

    loader.load(
      'models/protagonist_gnm.glb',
      (gltf) => {
        attachModel(gltf, 'pro');
      },
      undefined,
      () => {
        if (this._pedGltf) attachModel(this._pedGltf, 'any');
      },
    );
  }

  setCrowdLevel(level) {
    this.crowdLevel = level;
    const carLimit = level === 'off' ? 0 : level === 'low' ? 4 : this.vehicles.length;
    const pedLimit = level === 'off' ? 0 : level === 'low' ? 4 : this.npcWalkers.length;

    if (this.yukaCrowd) {
      this.yukaCrowd.setCrowdLevel(level);
    }

    this.vehicles.forEach((v, i) => {
      v.active = i < carLimit;
      v.mesh.visible = v.active;
    });
    this.npcWalkers.forEach((p, i) => {
      p.active = i < pedLimit;
      p.mesh.visible = p.active;
    });
    if (this._carShadowInst) this._carShadowInst.visible = carLimit > 0;
    if (this._carBeamInst && carLimit === 0) this._carBeamInst.visible = false;
    if (this._pedShadowInst) this._pedShadowInst.visible = pedLimit > 0;
  }

  update(dt, nightMix, playerPos) {
    if (!this.materials?.sharedUniforms?.uTime) {
      this._windUniform.value += dt;
    }
    if (this._botanicalsBatch?.update) {
      this._botanicalsBatch.update(this._windUniform.value);
    }

    // 1. Streetlamp, vending display, moving car lights/taxi lanterns & headlight beams night glow
    this.lampBulbMat.emissiveIntensity = THREE.MathUtils.lerp(0.1, 2.45, nightMix);
    const vmGlow = THREE.MathUtils.lerp(0.32, 1.38, nightMix);
    for (const vm of this.vendingDisplayMats) {
      vm.emissiveIntensity = vmGlow;
    }
    const beamOpacity = THREE.MathUtils.lerp(0.0, 0.36, Math.max(0, (nightMix - 0.15) / 0.85));
    if (this._sharedCarAssets) {
      this._sharedCarAssets.movingDetailMat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 2.05, nightMix);
      this._sharedCarAssets.beamMat.opacity = beamOpacity;
    }
    if (this._carBeamInst) {
      this._carBeamInst.visible = this.crowdLevel !== 'off' && beamOpacity > 0.01;
    }

    // 2. Synchronized Japanese traffic signal LED cycle (24s period, unified 1-draw-call uniform array!)
    this.signalPhase = (this.signalPhase + dt) % 24.0;
    const p = this.signalPhase;
    this.nsIsGreen = p < 9.5;
    const nsYellow = p >= 9.5 && p < 11.5;
    const nsRed = p >= 11.5;

    this.ewIsGreen = p >= 12.0 && p < 21.5;
    const ewYellow = p >= 21.5 && p < 23.5;
    const ewRed = p < 12.0 || p >= 23.5;

    const hiEm = THREE.MathUtils.lerp(1.45, 2.35, nightMix);
    const loEm = 0.1;
    const blinkOn = Math.floor(p * 4) % 2 === 0;
    const pedNsGo = this.nsIsGreen || (nsYellow && blinkOn);
    const pedEwGo = this.ewIsGreen || (ewYellow && blinkOn);

    const em = this._sigEmUniform.value;
    em[0] = this.nsIsGreen ? hiEm : loEm;
    em[1] = nsYellow ? hiEm : loEm;
    em[2] = nsRed ? hiEm : loEm;
    em[3] = nsRed ? hiEm * 0.85 : loEm;
    em[4] = pedNsGo ? hiEm * 0.85 : loEm;
    em[5] = this.ewIsGreen ? hiEm : loEm;
    em[6] = ewYellow ? hiEm : loEm;
    em[7] = ewRed ? hiEm : loEm;
    em[8] = ewRed ? hiEm * 0.85 : loEm;
    em[9] = pedEwGo ? hiEm * 0.85 : loEm;

    this.sigGreenMat.emissiveIntensity = em[0];
    this.sigYellowMat.emissiveIntensity = em[1];
    this.sigRedMat.emissiveIntensity = em[2];
    this.sigGreenMatEW.emissiveIntensity = em[5];
    this.sigYellowMatEW.emissiveIntensity = em[6];
    this.sigRedMatEW.emissiveIntensity = em[7];

    // 2b. Subtle alternating red LED glow on all 12 railway level crossings (踏切)
    this._crossingTime = (this._crossingTime + dt) % 100.0;
    const cAlt = Math.sin(this._crossingTime * 5.2) > 0;
    const cHi = THREE.MathUtils.lerp(0.68, 1.95, nightMix);
    const cLo = THREE.MathUtils.lerp(0.06, 0.14, nightMix);
    if (this._crossingRedLMat && this._crossingRedRMat) {
      this._crossingRedLMat.emissiveIntensity = cAlt ? cHi : cLo;
      this._crossingRedRMat.emissiveIntensity = cAlt ? cLo : cHi;
    }

    // 3. Distance-cull parked chunk parking lots (and toggle shadows only near camera)
    if (playerPos && this.parkedChunkGroups.size > 0) {
      for (const grp of this.parkedChunkGroups.values()) {
        const d = Math.hypot(playerPos.x - grp.userData.centerX, playerPos.z - grp.userData.centerZ);
        grp.visible = d < 480;
        if (grp.userData.shadowCasters) {
          const cast = d < 140;
          for (const sm of grp.userData.shadowCasters) {
            sm.castShadow = cast;
          }
        }
      }
    }

    if (this.crowdLevel === 'off') return;

    // 4. Update active moving vehicles + instanced shadows & headlight beams
    const dummy = this._tmpDummy || (this._tmpDummy = new THREE.Object3D());
    const useYuka = Boolean(this.yukaCrowd);
    if (useYuka) {
      this.yukaCrowd.update(dt, playerPos, {
        nsIsGreen: this.nsIsGreen,
        ewIsGreen: this.ewIsGreen,
      });
    }
    const yukaVehStates = useYuka ? this.yukaCrowd.getVehicleStates() : null;
    const yukaPedStates = useYuka ? this.yukaCrowd.getPedestrianStates() : null;

    let shadowDirty = false;
    let beamDirty = false;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.active) {
        if (this._carShadowInst) {
          dummy.position.set(0, -100, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          this._carShadowInst.setMatrixAt(i, dummy.matrix);
          shadowDirty = true;
        }
        if (this._carBeamInst) {
          dummy.position.set(0, -100, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          this._carBeamInst.setMatrixAt(i * 2, dummy.matrix);
          this._carBeamInst.setMatrixAt(i * 2 + 1, dummy.matrix);
          beamDirty = true;
        }
        continue;
      }

      let cx = 0;
      let cy = 0;
      let cz = 0;
      let yaw = 0;

      if (yukaVehStates && yukaVehStates[i]) {
        const st = yukaVehStates[i];
        cx = st.x;
        cy = st.y;
        cz = st.z;
        yaw = st.yaw;
      } else {
        let span = 1;
        if (v.axis === 'z') {
          span = Math.abs(v.zEnd - v.zStart);
          cz = THREE.MathUtils.lerp(v.zStart, v.zEnd, v.t);
          cx = ekimaeCenterX(cz) + (v.dir > 0 ? 2.35 : -2.35);
        } else {
          span = Math.abs(v.xEnd - v.xStart);
          cx = THREE.MathUtils.lerp(v.xStart, v.xEnd, v.t);
          cz = 309.8 + (cx + 41.6) * 0.05 + (v.dir > 0 ? -2.0 : 2.0);
        }

        let canMove = true;
        if (playerPos && Math.hypot(playerPos.x - cx, playerPos.z - cz) < 8.5) {
          canMove = false;
        }
        if (v.axis === 'z' && !this.nsIsGreen && Math.abs(cz - 190) < 9.5) {
          canMove = false;
        }
        if (v.axis === 'x' && !this.ewIsGreen && Math.abs(cx - -42) < 10.5) {
          canMove = false;
        }

        if (canMove) {
          v.t = (v.t + (v.speed * dt) / span) % 1.0;
        }

        if (v.axis === 'z') {
          cz = THREE.MathUtils.lerp(v.zStart, v.zEnd, v.t);
          cx = ekimaeCenterX(cz) + (v.dir > 0 ? 2.35 : -2.35);
          yaw = v.dir > 0 ? 0 : Math.PI;
        } else {
          cx = THREE.MathUtils.lerp(v.xStart, v.xEnd, v.t);
          cz = 309.8 + (cx + 41.6) * 0.05 + (v.dir > 0 ? -2.0 : 2.0);
          yaw = v.dir > 0 ? Math.PI * 0.5 + 0.05 : -Math.PI * 0.5 + 0.05;
        }
        cy = this.terrain.getHeightAt(cx, cz) + 0.05;
        v.mesh.position.set(cx, cy, cz);
        v.mesh.rotation.y = yaw;
      }

      const inRange = !playerPos || Math.hypot(playerPos.x - cx, playerPos.z - cz) < 420;
      v.mesh.visible = inRange;

      if (this._carShadowInst) {
        if (inRange) {
          const [sx, sz] = v.mesh.userData.shadowScale || [1, 1];
          dummy.position.set(cx, cy + 0.032, cz);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(sx, 1, sz);
        } else {
          dummy.position.set(0, -100, 0);
          dummy.scale.set(0, 0, 0);
        }
        dummy.updateMatrix();
        this._carShadowInst.setMatrixAt(i, dummy.matrix);
        shadowDirty = true;
      }

      if (this._carBeamInst && this._carBeamInst.visible) {
        if (inRange) {
          const bz = (v.mesh.userData.beamBaseZ || 2.1) + 4.4;
          const sinY = Math.sin(yaw);
          const cosY = Math.cos(yaw);
          for (let bi = 0; bi < 2; bi++) {
            const bx = bi === 0 ? -0.54 : 0.54;
            dummy.position.set(cx + bx * cosY + bz * sinY, cy + 0.14, cz - bx * sinY + bz * cosY);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            this._carBeamInst.setMatrixAt(i * 2 + bi, dummy.matrix);
          }
        } else {
          dummy.position.set(0, -100, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          this._carBeamInst.setMatrixAt(i * 2, dummy.matrix);
          this._carBeamInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        }
        beamDirty = true;
      }
    }
    if (shadowDirty && this._carShadowInst) this._carShadowInst.instanceMatrix.needsUpdate = true;
    if (beamDirty && this._carBeamInst) this._carBeamInst.instanceMatrix.needsUpdate = true;

    // 5. Update active pedestrians (with distance culling at 220m, contact shadows & relaxed arms)
    let pedShadowDirty = false;
    for (let pi = 0; pi < this.npcWalkers.length; pi++) {
      const ped = this.npcWalkers[pi];
      if (!ped.active) {
        if (this._pedShadowInst) {
          dummy.position.set(0, -100, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          this._pedShadowInst.setMatrixAt(pi, dummy.matrix);
          pedShadowDirty = true;
        }
        continue;
      }

      let px = 0;
      let py = 0;
      let pz = 0;
      let pedYaw = 0;
      let moveSpeed = ped.speed;

      if (yukaPedStates && yukaPedStates[pi]) {
        const st = yukaPedStates[pi];
        px = st.x;
        py = st.y;
        pz = st.z;
        pedYaw = st.yaw;
        moveSpeed = st.speed ?? ped.speed;
      } else {
        const dist = Math.hypot(ped.x1 - ped.x0, ped.z1 - ped.z0) || 1;
        ped.phase += (ped.dir * ped.speed * dt) / dist;
        if (ped.phase >= 1.0) {
          ped.phase = 1.0;
          ped.dir = -1;
        } else if (ped.phase <= 0.0) {
          ped.phase = 0.0;
          ped.dir = 1;
        }
        px = THREE.MathUtils.lerp(ped.x0, ped.x1, ped.phase);
        pz = THREE.MathUtils.lerp(ped.z0, ped.z1, ped.phase);
        py = this.terrain.getHeightAt(px, pz) + (ped.swLift ?? 0.04);
        const dx = (ped.x1 - ped.x0) * ped.dir;
        const dz = (ped.z1 - ped.z0) * ped.dir;
        pedYaw = Math.atan2(dx, dz);
        ped.mesh.position.set(px, py, pz);
        ped.mesh.rotation.y = pedYaw;
      }

      const inRange = !playerPos || Math.hypot(playerPos.x - px, playerPos.z - pz) < 220;
      ped.mesh.visible = inRange;
      if (!inRange) {
        if (this._pedShadowInst) {
          dummy.position.set(0, -100, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          this._pedShadowInst.setMatrixAt(pi, dummy.matrix);
          pedShadowDirty = true;
        }
        continue;
      }

      if (this._pedShadowInst) {
        dummy.position.set(px, py + 0.016, pz);
        dummy.rotation.set(0, pedYaw, 0);
        dummy.scale.set(1.0, 1.0, 0.86);
        dummy.updateMatrix();
        this._pedShadowInst.setMatrixAt(pi, dummy.matrix);
        pedShadowDirty = true;
      }

      const strideScale = Math.min(1.3, Math.max(0.15, moveSpeed));
      ped.strideTime += dt * strideScale * 4.9;
      const s = Math.sin(ped.strideTime);
      const c = Math.cos(ped.strideTime);

      if (ped.gnmRig) {
        const b = ped.gnmRig.bones;
        if (b.hips) {
          b.hips.bone.position.y = b.hips.restPos.y + Math.abs(s) * 0.022;
        }
        this._applyCharBoneRot(b.hips, 0.02, s * 0.05, -s * 0.022);
        this._applyCharBoneRot(b.spine_1, 0.025, -s * 0.032, s * 0.01);
        this._applyCharBoneRot(b.spine_2, 0.015, -s * 0.03, 0);
        this._applyCharBoneRot(b.head, -0.02, s * 0.018, 0);
        this._applyCharBoneRot(b.left_leg, -s * 0.36, 0, 0);
        this._applyCharBoneRot(b.right_leg, s * 0.36, 0, 0);
        this._applyCharBoneRot(b.left_knee, Math.max(0, c) * 0.44 + 0.05, 0, 0);
        this._applyCharBoneRot(b.right_knee, Math.max(0, -c) * 0.44 + 0.05, 0, 0);
        this._applyCharBoneRot(
          b.left_foot,
          -Math.max(0, Math.sin(ped.strideTime + 0.45)) * 0.14 + Math.max(0, -s) * 0.12,
          0,
          0,
        );
        this._applyCharBoneRot(
          b.right_foot,
          -Math.max(0, Math.sin(ped.strideTime + Math.PI + 0.45)) * 0.14 + Math.max(0, s) * 0.12,
          0,
          0,
        );
        this._applyCharBoneRot(b.left_shoulder, 0, 0, -0.09);
        this._applyCharBoneRot(b.right_shoulder, 0, 0, 0.09);
        this._applyCharBoneRot(b.left_arm, s * 0.26 - 0.04, 0, -0.06 + Math.max(0, s) * 0.04);
        this._applyCharBoneRot(b.right_arm, -s * 0.26 - 0.04, 0, 0.06 - Math.max(0, -s) * 0.04);
        this._applyCharBoneRot(b.left_elbow, -0.26 - Math.max(0, -s) * 0.16, 0, 0);
        this._applyCharBoneRot(b.right_elbow, -0.26 - Math.max(0, s) * 0.16, 0, 0);
      } else if (ped.fallback) {
        ped.fallback.position.y = Math.abs(s) * 0.035;
        ped.fallback.rotation.z = s * 0.04;
      }
    }
    if (pedShadowDirty && this._pedShadowInst) this._pedShadowInst.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    if (this._botanicalsBatch?.dispose) {
      this._botanicalsBatch.dispose();
      this._botanicalsBatch = null;
    }
    if (this.group?.parent) {
      this.group.parent.remove(this.group);
    }
  }
}

export const PropsAndLifeManager = StreetPropsAndLife;
