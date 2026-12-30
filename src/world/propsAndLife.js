import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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

function prepForMerge(geom, { withUV = true, withColor = false, colorHex = null, withLensId = false, lensId = 0 } = {}) {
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
        drawTwig(bx, by, ang + spread, len * (0.50 + rand() * 0.18), width * 0.58, depth - 1);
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
      '#28361c', '#314222', '#3a4e28', '#44592f',
      '#4f6435', '#5a6f3a', '#657a40', '#384723', '#6e8047',
    ],
    sakura: [
      '#2c3c22', '#364829', '#415530', '#4c6036',
      '#586b3d', '#637544', '#465732', '#6f7f4b',
    ],
    conifer: [
      '#1c2918', '#24341e', '#2c3e24', '#344929',
      '#3c532e', '#465c34', '#273820', '#50643a',
    ],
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
      const rIn = wid * env * 0.80;
      ctx.lineTo(len * (t - 0.045), -rOut);
      ctx.lineTo(len * (t + 0.015), -rIn);
    }
    ctx.lineTo(len, 0);
    for (let i = teeth; i >= 1; i--) {
      const t = i / (teeth + 1);
      const env = Math.sin(t * Math.PI) * (1.0 - t * 0.16);
      const rOut = wid * env * 1.06;
      const rIn = wid * env * 0.80;
      ctx.lineTo(len * (t + 0.015), rIn);
      ctx.lineTo(len * (t - 0.045), rOut);
    }
    ctx.closePath();

    ctx.fillStyle = col;
    ctx.fill();

    // Soft longitudinal shading across blade (darker base/underside, slightly sunlit edge)
    const grad = ctx.createLinearGradient(0, -wid, len, wid);
    grad.addColorStop(0.0, 'rgba(18, 26, 12, 0.28)');
    grad.addColorStop(0.55, `rgba(185, 200, 125, ${0.06 + shadeMod * 0.10})`);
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
      const f = (i / (needles - 1)) - 0.5;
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
      Math.max(0, Math.floor(pass * (pal.length - 1) + (rand() - 0.35) * 2.2))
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
  ctx.fillText(theme === 'red' ? 'COLD / HOT' : theme === 'blue' ? 'DRINK 130円〜' : '天然水・お茶', w * 0.5, 344);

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
      yellowPlate: [0.25 + pu, 0.5 + pv, 0.50 - pu, 1.0 - pv],
      greenPlate: [0.50 + pu, 0.5 + pv, 0.75 - pu, 1.0 - pv],
      lantern: [0.75 + pu, 0.5 + pv, 1.0 - pu, 1.0 - pv],
      headlight: [0.0 + pu, 0.0 + pv, 0.50 - pu, 0.5 - pv],
      taillight: [0.50 + pu, 0.0 + pv, 1.0 - pu, 0.5 - pv],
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
      cardSize = (2.28 + rand() * 0.50) * spreadScale * sizeBoost;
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
      new THREE.Euler((rand() - 0.5) * 0.95, (rand() - 0.5) * 1.15, (rand() - 0.5) * 1.85)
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
    g.translate((rand() - 0.5) * 0.55, 0.30 + (rand() - 0.5) * 0.14, (rand() - 0.5) * 0.25);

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
      cols[v * 3 + 1] = ao * 1.00;
      cols[v * 3 + 2] = ao * 0.88;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(prepForMerge(g, { withUV: true, withColor: true }));
    g.dispose();
  }
  return mergeGeometries(parts, false);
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
 * Helper: keep Ekimae-dori underground-cabled boulevard & station rotary completely pole-free.
 */
function isUndergroundCabledBoulevard(x, z) {
  if (z > -25 && z < 35 && x > -56 && x < 28) return true; // Station south exit rotary
  if (z >= 28 && z <= 278) {
    const cx = ekimaeCenterX(z);
    if (Math.abs(x - cx) < 16.5) return true;
  }
  return false;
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
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi) {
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

    // Static batch geometry buckets (merged into 3–4 draw calls after builders complete)
    this._staticMetalGeoms = [];
    this._staticMatteGeoms = [];
    this._staticDoubleMatteGeoms = [];
    this._lampBulbGeoms = [];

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

    // Shared car resources so both moving traffic and dynamic parking lots reuse them cleanly
    this._sharedCarAssets = this._createSharedCarAssets();

    this._buildCrosswalksSignalsAndSigns();
    this._buildUtilityPolesAndPowerLines();
    this._buildRoadMarkingsManholesAndDrains();
    this._buildGuardrailsVendingPostboxesAndBikes();
    this._buildTreesShrubsAndBoulevardLamps();
    this._finalizeStaticBatches();
    this._buildAmbientLifePool();
    this._loadGnmPedestriansAsync();

    // Populate any top-level parking[] if meta already provides them
    if (Array.isArray(this.meta.parking) && this.meta.parking.length > 0) {
      this.registerChunkParking('meta', this.meta.parking);
    }

    this.setCrowdLevel('low');
  }

  init() {
    return this;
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
           varying float vLensId;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vLensId = aLensId;`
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
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float sigEmAmt = readSigEm(vLensId);
           vec3 baseSigCol = diffuseColor.rgb;
           diffuseColor.rgb *= mix(0.20, 1.0, clamp(sigEmAmt, 0.0, 1.0));`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           totalEmissiveRadiance += baseSigCol * sigEmAmt;`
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
      true
    );
    flush(
      this._staticMatteGeoms,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.08 }),
      true,
      true
    );
    flush(
      this._staticDoubleMatteGeoms,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.54,
        metalness: 0.28,
        side: THREE.DoubleSide,
      }),
      true,
      true
    );
    flush(this._lampBulbGeoms, this.lampBulbMat, false, false);
  }

  _injectWindSwayShader(mat, amp = 0.065) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this._windUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWindTime;`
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
           transformed.z += swayZ * windMask;`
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
        stopLineSpecs.push({ x: lx, z: lz, yaw: -ang + Math.PI * 0.5, w: cwW * 0.46 });

        // ◇ Pedestrian crosswalk advance diamond 11m ahead of major crosswalks
        if (it.width >= 12.0) {
          const diamDist = rOffset + cwD * 0.5 + 11.5;
          const dx = it.x + Math.cos(ang) * diamDist + Math.cos(ang - Math.PI * 0.5) * laneOff;
          const dz = it.z + Math.sin(ang) * diamDist + Math.sin(ang - Math.PI * 0.5) * laneOff;
          diamondSpecs.push({ x: dx, z: dz, yaw: -ang + Math.PI * 0.5 });
        }
      }

      const distStation = Math.hypot(it.x, it.z - 160);
      const distDaishi = Math.hypot(it.x - (-588), it.z - 532);
      const label = findIntersectionLabel(it.x, it.z);
      if (distStation < 560 || distDaishi < 170 || label) {
        for (let dir = 0; dir < 2; dir++) {
          const isEW = dir === 1;
          const ang = it.angle + (isEW ? Math.PI * 0.5 : 0);
          const px = it.x + Math.cos(ang) * (rOffset + 1.85) + Math.cos(ang + Math.PI * 0.5) * (cwW * 0.54);
          const pz = it.z + Math.sin(ang) * (rOffset + 1.85) + Math.sin(ang + Math.PI * 0.5) * (cwW * 0.54);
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
        new THREE.MeshBasicMaterial({ map: markTex, transparent: true, depthWrite: false })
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

      const cap = new THREE.SphereGeometry(0.10, 6, 4);
      cap.translate(0, 5.78, 0);
      poleParts.push(createColoredGeomClone(cap, '#78808a'));
      cap.dispose();

      const armCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 4.95, 0),
        new THREE.Vector3(-0.65, 5.38, 0),
        new THREE.Vector3(-2.65, 5.26, 0)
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

      const pushBoxGeom = new THREE.BoxGeometry(0.13, 0.24, 0.10);
      pushBoxGeom.translate(0.0, 1.15, 0.15);
      poleParts.push(createColoredGeomClone(pushBoxGeom, '#e6b822'));
      pushBoxGeom.dispose();

      const poleTemplate = mergeGeometries(poleParts, false);
      poleParts.forEach((g) => g.dispose());

      // Dark signal head housings + deep curved sun visors (庇)
      const hoodParts = [];
      const mainBox = new THREE.BoxGeometry(1.28, 0.40, 0.32);
      mainBox.translate(-1.95, 5.26, 0);
      hoodParts.push(createColoredGeomClone(mainBox, '#20242a'));
      mainBox.dispose();

      for (const lx of [-2.32, -1.95, -1.58]) {
        const visor = new THREE.CylinderGeometry(0.135, 0.135, 0.28, 6, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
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

      for (const ly of [3.20, 2.88]) {
        const pVisor = new THREE.BoxGeometry(0.26, 0.03, 0.20);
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
        const g = prepForMerge(tpl, { withUV: true, withColor: true, colorHex: colHex, withLensId: true, lensId });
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
        pushLens(pedStopBase, '#ff3b30', baseId + 3, 0.32, 3.20, 0.175, dummy.matrix);
        pushLens(pedGoBase, '#22f295', baseId + 4, 0.32, 2.88, 0.175, dummy.matrix);
      });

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
        x: -22.5, z: 174.5, yaw: 0.0,
        ahead: '佐野駅', left: '城山公園', right: '厄除け大師',
        shieldCenter: '215', shieldRight: '67',
      },
      {
        x: -31.0, z: 294.5, yaw: -0.22,
        ahead: '佐野駅', left: '厄除け大師', right: '国道50号',
        shieldCenter: '215', shieldLeft: '67', shieldRight: '50',
      },
      {
        x: -226.5, z: 291.5, yaw: -1.54,
        ahead: '足利', left: '佐野厄除け大師', right: '佐野駅',
        shieldLeft: '67', shieldRight: '215',
      },
      {
        x: -588.0, z: 527.5, yaw: -0.78,
        ahead: '佐野厄除け大師', left: '国道50号', right: '佐野駅',
        shieldLeft: '50', shieldRight: '67',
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
  }

  // --------------------------------------------------------------------------
  // 2. Concrete Utility Poles (電柱), Transformers & Catenary Power Lines (電線)
  // --------------------------------------------------------------------------
  _buildUtilityPolesAndPowerLines() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#9a9e9f', roughness: 0.88, metalness: 0.05 });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#565e66', metalness: 0.62, roughness: 0.42 });
    const transMat = new THREE.MeshStandardMaterial({ color: '#7e868d', roughness: 0.56, metalness: 0.45 });
    const guardTex = createHazardStripeTexture();
    const guardMat = new THREE.MeshStandardMaterial({ map: guardTex, roughness: 0.55, metalness: 0.12 });

    // Authentic Sano pole corridors (avoiding underground-cabled Ekimae-dori!)
    const lines = [
      // 例幣使街道 (Reiheishi Kaido — major historic E-W street!)
      {
        pts: [
          [-385, 294.2], [-354, 295.1], [-282, 298.9], [-238.6, 300.7],
          [-170.5, 303.1], [-137.8, 304.5], [-41.6, 309.8], [71.7, 315.8], [182, 321.8],
        ],
        side: -1,
        offset: 6.1,
        spacing: 29,
      },
      // 殿町通り (Tonomachi-dori)
      {
        pts: [[-230.4, -52], [-230.7, -21.5], [-231.6, 31.6], [-233.0, 82.3], [-237.7, 246.1], [-238.6, 294]],
        side: 1,
        offset: 5.9,
        spacing: 31,
      },
      // 大町・金井上町 / 万町 south axis
      {
        pts: [[-44.0, 322.6], [-50.2, 428.2], [-56.5, 544.3], [-61.5, 628]],
        side: 1,
        offset: 6.0,
        spacing: 30,
      },
      // 昭和通り (west parallel corridor)
      {
        pts: [[-339.4, -144], [-346, 80], [-352.7, 290], [-358.0, 413], [-363.9, 529]],
        side: -1,
        offset: 5.8,
        spacing: 34,
      },
      // Local side street approaching Yakuyoke Daishi (north-east side)
      {
        pts: [[-485, 430], [-530, 470], [-576, 498], [-625, 545]],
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
        for (const it of (this.meta.intersections || [])) {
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
    guardGeom.translate(-0.52, 1.10, 0);
    const guardInst = guardPoles.length > 0 ? new THREE.InstancedMesh(guardGeom, guardMat, guardPoles.length) : null;
    if (guardInst) guardInst.castShadow = true;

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

    // Overhead sagging catenary power lines (1 single draw call!)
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
    const isClearEkimaeJunction = (z) =>
      ekimaeSideJunctions.every((jz) => Math.abs(z - jz) >= 6.8);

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
      384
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
      sg.translate(0, 0.30, 0.355);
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
      fg.translate(0, 0.80, 0.175);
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

    // --- 4.4 Parked Japanese commuter bicycles (自転車駐輪場) -> merged into static metal/matte ---
    const bikeCoords = [];
    for (let i = 0; i < 10; i++) {
      const bz = 14.3 + i * 1.18;
      const bx = -16.6 + (i % 2 === 0 ? 0.0 : 0.08);
      bikeCoords.push({ x: bx, z: bz, yaw: 1.24 + ((i % 3) - 1) * 0.05 });
    }
    const rackBarGeo = new THREE.BoxGeometry(0.10, 0.08, 11.4);
    rackBarGeo.translate(-16.12, this.terrain.getHeightAt(-16.1, 19.6) + 0.06, 19.6);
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
    addTube([0, 0.34, -0.54], [0, 0.30, -0.10], 0.016);
    addTube([0, 0.30, -0.10], [0, 0.80, -0.20], 0.020);
    addTube([0, 0.32, -0.09], [0, 0.58, 0.36], 0.020);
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
    addTube([0, 0.82, 0.33], [0, 1.02, 0.30], 0.015, metalParts);
    addTube([-0.24, 1.03, 0.22], [0.24, 1.03, 0.22], 0.013, metalParts);
    const basket = new THREE.BoxGeometry(0.32, 0.22, 0.24);
    basket.translate(0, 0.83, 0.48);
    metalParts.push(prepForMerge(basket, { withUV: false }));
    basket.dispose();
    const rearRack = new THREE.BoxGeometry(0.18, 0.028, 0.36);
    rearRack.translate(0, 0.72, -0.54);
    metalParts.push(prepForMerge(rearRack, { withUV: false }));
    rearRack.dispose();
    addTube([-0.06, 0.30, -0.10], [-0.19, 0.02, -0.12], 0.010, metalParts);
    const metalTemplate = mergeGeometries(metalParts, false);
    metalParts.forEach((g) => g.dispose());

    const bikeColors = [
      '#24364a', '#cfd5db', '#7d2f2f', '#3c5442', '#d7ceb8',
      '#26292e', '#4c6580', '#b8b2a6', '#334d5c', '#8c5a3c',
    ];

    bikeCoords.forEach((b, i) => {
      const by = this.terrain.getHeightAt(b.x, b.z);
      dummy.position.set(b.x, by, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._staticMetalGeoms.push(createColoredGeomClone(frameTemplate, bikeColors[i % bikeColors.length], dummy.matrix));
      this._staticMatteGeoms.push(createColoredGeomClone(darkTemplate, '#212428', dummy.matrix));
      this._staticMetalGeoms.push(createColoredGeomClone(metalTemplate, '#adb6bf', dummy.matrix));
    });
    frameTemplate.dispose();
    darkTemplate.dispose();
    metalTemplate.dispose();
  }

  // --------------------------------------------------------------------------
  // 5. Botanical Alpha-Card Foliage Trees, Iron Tree Grates, Shrubs & Bronze Lamps
  // --------------------------------------------------------------------------
  _buildTreesShrubsAndBoulevardLamps() {
    const zelkovaTrees = [];
    const sakuraTrees = [];
    const coniferTrees = [];
    const planterCoords = [];
    const shrubCoords = [];
    const bronzeLampCoords = [];
    const steelLampCoords = [];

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

    // 1. Ekimae-dori Main Boulevard Zelkova Avenue + signature dark-bronze twin-globe lamps
    for (let z = 34; z <= 264; z += 19) {
      const cx = ekimaeCenterX(z);
      const wx = cx - 9.05;
      const ex = cx + 9.05;
      const wSlot = resolveTreeAlongAxis(wx, z, 0, 1);
      if (wSlot) {
        zelkovaTrees.push([wSlot[0], wSlot[1], 0.94 + (z % 7) * 0.05]);
        planterCoords.push([wSlot[0], wSlot[1]]);
      }
      const eSlot = resolveTreeAlongAxis(ex, z, 0, 1);
      if (eSlot) {
        zelkovaTrees.push([eSlot[0], eSlot[1], 0.92 + (z % 5) * 0.05]);
        planterCoords.push([eSlot[0], eSlot[1]]);
      }

      // Low trimmed evergreen azalea shrub planters between trees (skip crosswalk openings)
      if (z < 248 && Math.abs(z - 165) > 16 && Math.abs(z - 198) > 16 && Math.abs(z - 81) > 12) {
        shrubCoords.push([wx, z + 9.5, Math.PI * 0.5]);
        shrubCoords.push([ex, z + 9.5, Math.PI * 0.5]);
      }

      // Signature dark-bronze twin-globe arch boulevard streetlamps (pole-free Ekimae-dori!)
      if ((z - 34) % 38 === 0) {
        bronzeLampCoords.push([cx - 8.65, z + 9.0, Math.PI * 0.5]);
        bronzeLampCoords.push([cx + 8.65, z + 9.0, -Math.PI * 0.5]);
      }
    }

    // 2. Reiheishi Kaido & Tonomachi-dori trees & steel streetlamps
    for (let x = -350; x <= 90; x += 32) {
      const cz = 309.8 + (x + 41.6) * 0.05;
      const rSlot = resolveTreeAlongAxis(x, cz - 6.0, 1, 0);
      if (rSlot) {
        zelkovaTrees.push([rSlot[0], rSlot[1], 0.86 + (Math.abs(x) % 5) * 0.04]);
        planterCoords.push([rSlot[0], rSlot[1]]);
      }
      if (Math.abs(x) % 64 < 32) {
        steelLampCoords.push([x + 14, cz + 6.0, 0]);
      }
    }

    // 3. Yakuyoke Daishi sanctuary approach (mix of Zelkova, Sakura, and Pine/Cedar conifers)
    for (let i = 0; i < 14; i++) {
      const t = i / 13;
      const ax = THREE.MathUtils.lerp(-520, -630, t);
      const az = THREE.MathUtils.lerp(470, 558, t);
      if (i % 3 === 0) {
        coniferTrees.push([ax - 9.5, az + 6.5, 1.05]);
      } else if (i % 3 === 1) {
        sakuraTrees.push([ax - 9.5, az + 6.5, 0.96]);
      } else {
        zelkovaTrees.push([ax - 9.5, az + 6.5, 1.0]);
      }
      coniferTrees.push([ax + 9.5, az - 6.5, 0.98 + (i % 2) * 0.1]);
      if (i % 2 === 0) bronzeLampCoords.push([ax - 7.0, az + 4.8, 0.65]);
    }

    // 4. Shiroyama Park (佐野城跡) lush hill grove (mixed Zelkova / Sakura / Cedar-Pine)
    for (let i = 0; i < 78; i++) {
      const ang = i * 2.39996;
      const rad = 12 + Math.sqrt(i / 78) * 80;
      const tx = -4 + Math.cos(ang) * rad * 0.95;
      const tz = -275 + Math.sin(ang) * rad * 0.85;
      if (Math.hypot(tx - (-2), tz - (-275)) < 11) continue;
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

    const allTrees = [...zelkovaTrees, ...sakuraTrees, ...coniferTrees];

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

    // 8-sided flared root-buttressed trunk with 5 asymmetric structural limbs (lean open-ended tubes)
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
      { p0: [-0.04, 2.68, 0.04], p1: [-0.88, 4.10, 0.48], r0: 0.098, r1: 0.044 },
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

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#cbb9a4',
      map: barkDiff,
      normalMap: barkNor,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughness: 0.92,
      metalness: 0.02,
    });
    const trunkInst = new THREE.InstancedMesh(mergeGeometries(trunkParts, false), trunkMat, allTrees.length);
    trunkParts.forEach((g) => g.dispose());
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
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

    // Botanical alpha-card crowns: 12 larger (+18% scale) curved crossed cards per tree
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
    buildSpeciesCrowns(coniferTrees, 'conifer', 631, 0.92, zelkovaTrees.length + sakuraTrees.length, 0.28, 0.010);

    // Slotted Cast-Iron Sidewalk Tree Grates (街路樹グレーチング) + batched granite curbs & dark soil
    if (planterCoords.length > 0) {
      const curbParts = [];
      const railH = 0.034;
      const railT = 0.12;
      const railL = 1.50;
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
        createColoredGeomClone(eRail, '#9c9a94')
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
        new THREE.MeshStandardMaterial({
          map: grateTex,
          alphaTest: 0.35,
          roughness: 0.62,
          metalness: 0.64,
        }),
        planterCoords.length
      );
      grateInst.receiveShadow = true;
      grateInst.userData.skipGtao = true;

      planterCoords.forEach(([px, pz], i) => {
        const py = this.terrain.getHeightAt(px, pz);
        const swY = py + (pz < 275 ? 0.203 : 0.1905);
        dummy.position.set(px, swY - 0.020, pz);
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

    // Low trimmed evergreen Azalea sidewalk shrub planters (ツツジ低木植栽帯)
    if (shrubCoords.length > 0) {
      const boxParts = [];
      const edgeL = new THREE.BoxGeometry(2.6, 0.18, 0.10);
      edgeL.translate(0, 0.09, -0.44);
      const edgeR = edgeL.clone();
      edgeR.translate(0, 0, 0.88);
      const edgeW = new THREE.BoxGeometry(0.10, 0.18, 0.78);
      edgeW.translate(-1.25, 0.09, 0);
      const edgeE = edgeW.clone();
      edgeE.translate(2.50, 0, 0);
      const bed = new THREE.BoxGeometry(2.40, 0.12, 0.78);
      bed.translate(0, 0.06, 0);
      boxParts.push(
        createColoredGeomClone(edgeL, '#77736b'),
        createColoredGeomClone(edgeR, '#77736b'),
        createColoredGeomClone(edgeW, '#77736b'),
        createColoredGeomClone(edgeE, '#77736b'),
        createColoredGeomClone(bed, '#3c3125')
      );
      edgeL.dispose();
      edgeR.dispose();
      edgeW.dispose();
      edgeE.dispose();
      bed.dispose();
      const boxTemplate = mergeGeometries(boxParts, false);
      boxParts.forEach((g) => g.dispose());

      const shTex = createBotanicalLeafTexture('zelkova', 881);
      const shMat = new THREE.MeshStandardMaterial({
        map: shTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        color: '#8f9e7f',
        roughness: 0.86,
      });
      const shFoliageInst = new THREE.InstancedMesh(buildShrubClusterGeometry(), shMat, shrubCoords.length * 2);
      shFoliageInst.castShadow = true;
      shFoliageInst.receiveShadow = true;
      shFoliageInst.userData.skipGtao = true;
      shFoliageInst.customDepthMaterial = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: shTex,
        alphaTest: 0.42,
      });

      let fi = 0;
      shrubCoords.forEach(([sx, sz, yaw]) => {
        const sy = this.terrain.getHeightAt(sx, sz);
        const swY = sy + 0.203;
        dummy.position.set(sx, swY - 0.02, sz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this._staticMatteGeoms.push(createColoredGeomClone(boxTemplate, '#ffffff', dummy.matrix));

        for (const off of [-0.62, 0.62]) {
          dummy.position.set(sx + Math.cos(yaw) * off, swY + 0.06, sz - Math.sin(yaw) * off);
          dummy.rotation.set(0, yaw + off * 0.4, 0);
          dummy.scale.set(1.05, 1.0, 0.95);
          dummy.updateMatrix();
          shFoliageInst.setMatrixAt(fi++, dummy.matrix);
        }
      });
      boxTemplate.dispose();
      shFoliageInst.instanceMatrix.needsUpdate = true;
      this.group.add(shFoliageInst);
    }

    // Dark-bronze twin-globe / arch boulevard streetlamps (駅前通り) -> merged into static metal & bulb buckets
    if (bronzeLampCoords.length > 0) {
      const bParts = [];
      const bBase = new THREE.CylinderGeometry(0.18, 0.25, 0.68, 8);
      bBase.translate(0, 0.34, 0);
      const bShaft = new THREE.CylinderGeometry(0.068, 0.125, 5.15, 8);
      bShaft.translate(0, 2.95, 0);
      const bCollar = new THREE.TorusGeometry(0.14, 0.032, 5, 10);
      bCollar.rotateX(Math.PI * 0.5);
      bCollar.translate(0, 4.92, 0);
      const archCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-0.78, 5.55, 0),
        new THREE.Vector3(0, 6.28, 0),
        new THREE.Vector3(0.78, 5.55, 0)
      );
      const bArch = new THREE.TubeGeometry(archCurve, 9, 0.034, 6, false);
      const bFinial = new THREE.ConeGeometry(0.075, 0.26, 6);
      bFinial.translate(0, 6.08, 0);
      bParts.push(
        createColoredGeomClone(bBase, '#2b2520'),
        createColoredGeomClone(bShaft, '#2b2520'),
        createColoredGeomClone(bCollar, '#2b2520'),
        createColoredGeomClone(bArch, '#2b2520'),
        createColoredGeomClone(bFinial, '#2b2520')
      );
      bBase.dispose();
      bShaft.dispose();
      bCollar.dispose();
      bArch.dispose();
      bFinial.dispose();
      const bronzeTemplate = mergeGeometries(bParts, false);
      bParts.forEach((g) => g.dispose());

      const gParts = [];
      const gL = new THREE.SphereGeometry(0.21, 7, 5);
      gL.translate(-0.78, 5.42, 0);
      const gR = new THREE.SphereGeometry(0.21, 7, 5);
      gR.translate(0.78, 5.42, 0);
      gParts.push(prepForMerge(gL, { withUV: false }), prepForMerge(gR, { withUV: false }));
      gL.dispose();
      gR.dispose();
      const globeTemplate = mergeGeometries(gParts, false);
      gParts.forEach((g) => g.dispose());

      bronzeLampCoords.forEach(([lx, lz, lyaw]) => {
        const ly = this.terrain.getHeightAt(lx, lz);
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, lyaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this._staticMetalGeoms.push(createColoredGeomClone(bronzeTemplate, '#ffffff', dummy.matrix));
        const gg = prepForMerge(globeTemplate, { withUV: false });
        gg.applyMatrix4(dummy.matrix);
        this._lampBulbGeoms.push(gg);
      });
      bronzeTemplate.dispose();
      globeTemplate.dispose();
    }

    // Standard steel streetlamps along secondary avenues -> merged into static metal & bulb buckets
    if (steelLampCoords.length > 0) {
      const sPoleGeom = new THREE.CylinderGeometry(0.072, 0.115, 5.8, 7);
      sPoleGeom.translate(0, 2.9, 0);
      const sHeadGeom = new THREE.BoxGeometry(0.68, 0.14, 0.28);
      sHeadGeom.translate(0.28, 5.78, 0);

      steelLampCoords.forEach(([lx, lz, lyaw]) => {
        const ly = this.terrain.getHeightAt(lx, lz);
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, lyaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this._staticMetalGeoms.push(createColoredGeomClone(sPoleGeom, '#4c545e', dummy.matrix));
        const hg = prepForMerge(sHeadGeom, { withUV: false });
        hg.applyMatrix4(dummy.matrix);
        this._lampBulbGeoms.push(hg);
      });
      sPoleGeom.dispose();
      sHeadGeom.dispose();
    }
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
      wheelGeom: new THREE.CylinderGeometry(0.30, 0.30, 0.21, 10),
      hubGeom: new THREE.CylinderGeometry(0.18, 0.18, 0.035, 8),
      wellGeom: new THREE.CylinderGeometry(0.36, 0.36, 0.24, 8, 1, false, 0, Math.PI),
      hlGeom: new THREE.BoxGeometry(0.30, 0.13, 0.06),
      tlGeom: new THREE.BoxGeometry(0.32, 0.12, 0.06),
      plateGeom: new THREE.BoxGeometry(0.34, 0.16, 0.025),
      carGlossMat: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.20,
        metalness: 0.44,
        envMapIntensity: 1.15,
      }),
      carMatteMat: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.80,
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

    const pushGloss = (g, colHex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, disposeSrc = true) => {
      const c = createColoredGeomClone(g, colHex);
      if (rx || ry || rz) {
        _tmpEuler.set(rx, ry, rz, 'XYZ');
        c.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_tmpEuler), new THREE.Vector3(sx, sy, sz)));
      } else if (sx !== 1 || sy !== 1 || sz !== 1 || x || y || z) {
        c.scale(sx, sy, sz);
        c.translate(x, y, z);
      }
      glossyParts.push(c);
      if (disposeSrc) g.dispose();
    };

    const pushMatte = (g, colHex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, disposeSrc = true) => {
      const c = createColoredGeomClone(g, colHex);
      if (rx || ry || rz) {
        _tmpEuler.set(rx, ry, rz, 'XYZ');
        c.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_tmpEuler), new THREE.Vector3(sx, sy, sz)));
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
          pushMatte(shared.wellGeom, wellCol, x * 0.94, 0.30 * scale, z, -Math.PI * 0.5, 0, Math.PI * 0.5, scale, scale, scale, false);
          pushMatte(shared.wheelGeom, wheelCol, x, 0.29 * scale, z, 0, 0, Math.PI * 0.5, scale, scale, scale, false);
          pushGloss(shared.hubGeom, chromeCol, x + (x > 0 ? 0.10 * scale : -0.10 * scale), 0.29 * scale, z, 0, 0, Math.PI * 0.5, scale, scale, scale, false);
        }
      }
    };

    const addLightsAndPlates = (halfL, halfW, hlY, tlY, plateKind) => {
      const uv = shared.detailAtlas.uv;
      const plateUv = plateKind === 'yellow' ? uv.yellowPlate : plateKind === 'green' ? uv.greenPlate : uv.whitePlate;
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
          [[-1.64, 0.26], [1.66, 0.26], [1.68, 0.72], [1.56, 0.90], [1.20, 0.98], [0.96, 1.72], [-1.42, 1.74], [-1.62, 1.62]],
          1.48,
          0.07
        ),
        bodyCol
      );
      pushGlass(new THREE.BoxGeometry(1.42, 0.56, 2.30), 0, 1.33, -0.18);
      pushGlass(new THREE.BoxGeometry(1.36, 0.58, 0.14), 0, 1.32, 1.04, -0.30);
      pushGlass(new THREE.BoxGeometry(1.32, 0.52, 0.08), 0, 1.34, -1.56);
      pushMatte(new THREE.BoxGeometry(1.45, 0.58, 0.10), trimCol, 0, 1.33, 0.04);
      pushGloss(new THREE.BoxGeometry(1.45, 0.58, 0.12), bodyCol, 0, 1.33, -0.82);
      pushGloss(new THREE.BoxGeometry(0.14, 0.10, 0.09), bodyCol, -0.78, 1.02, 0.82);
      pushGloss(new THREE.BoxGeometry(0.14, 0.10, 0.09), bodyCol, 0.78, 1.02, 0.82);
      addWheels(0.70, 1.08, 0.86);
      addLightsAndPlates(1.68, 0.74, 0.68, 0.84, 'yellow');
      shadowScale = [0.84, 0.80];
      beamBaseZ = 1.70;
    } else if (kind === 'kei_truck') {
      pushGloss(
        buildExtrudedCarBody(
          [[-0.08, 0.28], [1.62, 0.28], [1.65, 0.78], [1.48, 0.96], [1.18, 1.66], [-0.06, 1.68]],
          1.48,
          0.06
        ),
        bodyCol
      );
      pushMatte(new THREE.BoxGeometry(1.48, 0.14, 1.88), bedCol, 0, 0.60, -0.96);
      pushGloss(new THREE.BoxGeometry(0.06, 0.34, 1.88), bodyCol, -0.71, 0.82, -0.96);
      pushGloss(new THREE.BoxGeometry(0.06, 0.34, 1.88), bodyCol, 0.71, 0.82, -0.96);
      pushGloss(new THREE.BoxGeometry(1.48, 0.34, 0.06), bodyCol, 0, 0.82, -1.87);
      pushGlass(new THREE.BoxGeometry(1.36, 0.56, 0.12), 0, 1.29, 1.32, -0.34);
      pushGlass(new THREE.BoxGeometry(1.42, 0.50, 0.72), 0, 1.30, 0.62);
      pushMatte(new THREE.BoxGeometry(1.52, 0.18, 0.12), trimCol, 0, 0.34, 1.62);
      pushMatte(new THREE.BoxGeometry(0.72, 0.42, 0.68), '#9c7850', -0.24, 0.88, -0.78);
      addWheels(0.70, 1.02, 0.84);
      addLightsAndPlates(1.66, 0.74, 0.62, 0.58, 'yellow');
      shadowScale = [0.84, 0.82];
      beamBaseZ = 1.68;
    } else if (kind === 'hatchback') {
      pushGloss(
        buildExtrudedCarBody(
          [[-1.92, 0.25], [1.96, 0.25], [1.98, 0.64], [1.74, 0.80], [0.98, 0.90], [0.35, 1.44], [-1.18, 1.44], [-1.82, 0.96], [-1.96, 0.64]],
          1.70,
          0.09
        ),
        bodyCol
      );
      pushGlass(new THREE.BoxGeometry(1.56, 0.44, 1.78), 0, 1.15, -0.35);
      pushGlass(new THREE.BoxGeometry(1.48, 0.58, 0.10), 0, 1.14, 0.64, -0.82);
      pushGlass(new THREE.BoxGeometry(1.42, 0.54, 0.10), 0, 1.16, -1.46, 0.72);
      pushMatte(new THREE.BoxGeometry(1.60, 0.46, 0.09), trimCol, 0, 1.15, -0.22);
      pushGloss(new THREE.BoxGeometry(0.16, 0.09, 0.10), bodyCol, -0.88, 0.94, 0.52);
      pushGloss(new THREE.BoxGeometry(0.16, 0.09, 0.10), bodyCol, 0.88, 0.94, 0.52);
      addWheels(0.79, 1.24, 0.95);
      addLightsAndPlates(1.98, 0.84, 0.58, 0.78, 'white');
      shadowScale = [0.95, 0.88];
      beamBaseZ = 2.00;
    } else {
      pushGloss(
        buildExtrudedCarBody(
          [[-2.20, 0.26], [2.22, 0.26], [2.24, 0.64], [1.96, 0.84], [1.05, 0.92], [0.42, 1.44], [-0.95, 1.44], [-1.52, 0.92], [-2.12, 0.86], [-2.22, 0.62]],
          1.74,
          0.09
        ),
        bodyCol
      );
      pushGlass(new THREE.BoxGeometry(1.60, 0.44, 1.88), 0, 1.16, -0.26);
      pushGlass(new THREE.BoxGeometry(1.52, 0.58, 0.10), 0, 1.14, 0.74, -0.82);
      pushGlass(new THREE.BoxGeometry(1.48, 0.56, 0.10), 0, 1.14, -1.24, 0.76);
      pushMatte(new THREE.BoxGeometry(1.63, 0.46, 0.09), trimCol, 0, 1.16, -0.20);
      pushGloss(new THREE.BoxGeometry(0.84, 0.20, 0.06), chromeCol, 0, 0.56, 2.23);
      pushGloss(new THREE.BoxGeometry(0.16, 0.09, 0.11), bodyCol, -0.90, 0.96, 0.58);
      pushGloss(new THREE.BoxGeometry(0.16, 0.09, 0.11), bodyCol, 0.90, 0.96, 0.58);

      if (isTaxi) {
        pushDetail(new THREE.BoxGeometry(0.46, 0.18, 0.22), shared.detailAtlas.uv.lantern, 0, 1.56, -0.10);
        pushGloss(new THREE.BoxGeometry(1.78, 0.065, 4.18), chromeCol, 0, 0.62, 0);
        pushDetail(new THREE.BoxGeometry(0.18, 0.08, 0.04), shared.detailAtlas.uv.taillight, 0.38, 1.01, 0.95);
      }

      addWheels(0.82, 1.38, 1.0);
      addLightsAndPlates(2.24, 0.87, 0.60, 0.72, isTaxi ? 'green' : 'white');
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

    const rand = makeRng(
      Array.from(String(chunkKey)).reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17)
    );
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
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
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
          parts.glossyParts.forEach((g) => { g.applyMatrix4(m4); chunkGloss.push(g); });
          parts.matteParts.forEach((g) => { g.applyMatrix4(m4); chunkMatte.push(g); });
          parts.glassParts.forEach((g) => { g.applyMatrix4(m4); chunkGlass.push(g); });
          parts.detailParts.forEach((g) => { g.applyMatrix4(m4); chunkDetail.push(g); });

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
  }

  onChunkUnloaded(chunkKey) {
    this.unregisterChunkParking(chunkKey);
  }

  _buildAmbientLifePool() {
    // Rich mix of Japanese vehicles: dark-navy station taxi, yellow taxi, kei tall wagon, hatchback, sedan, kei truck
    const carSpecs = [
      { kind: 'taxi', color: '#1a2434', taxi: true, laneX: -11.4, zStart: 35, zEnd: 252, dir: 1, speed: 7.4, axis: 'z' },
      { kind: 'kei_wagon', color: '#f1f3f5', taxi: false, laneX: -6.0, zStart: 252, zEnd: 32, dir: -1, speed: 7.8, axis: 'z' },
      { kind: 'kei_truck', color: '#f0f1ed', taxi: false, laneZ: 307.6, xStart: -195, xEnd: 85, dir: 1, speed: 7.0, axis: 'x' },
      { kind: 'taxi', color: '#e6b822', taxi: true, laneX: -11.4, zStart: 135, zEnd: 258, dir: 1, speed: 7.2, axis: 'z' },
      { kind: 'hatchback', color: '#b9362b', taxi: false, laneZ: 311.8, xStart: 85, xEnd: -195, dir: -1, speed: 8.1, axis: 'x' },
      { kind: 'sedan', color: '#c4ccd6', taxi: false, laneX: -6.0, zStart: 220, zEnd: 34, dir: -1, speed: 8.4, axis: 'z' },
      { kind: 'kei_wagon', color: '#c8d0d8', taxi: false, laneZ: 307.6, xStart: -280, xEnd: -50, dir: 1, speed: 6.9, axis: 'x' },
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
      this.vehicles.length
    );
    this._carShadowInst.userData.skipGtao = true;
    this._carShadowInst.frustumCulled = false;
    this.lifeGroup.add(this._carShadowInst);

    this._carBeamInst = new THREE.InstancedMesh(
      this._sharedCarAssets.beamGeom,
      this._sharedCarAssets.beamMat,
      this.vehicles.length * 2
    );
    this._carBeamInst.userData.skipGtao = true;
    this._carBeamInst.frustumCulled = false;
    this._carBeamInst.visible = false;
    this.headlightBeamMats.push(this._sharedCarAssets.beamMat);
    this.lifeGroup.add(this._carBeamInst);

    // Background pedestrians (1 merged vertex-colored fallback mesh swapped seamlessly once GNM GLB loads)
    const walkerSpecs = [
      { jacket: '#c4b8a3', tint: '#ffffff', pants: '#22252a', x0: -16.8, z0: 38, x1: -19.2, z1: 185, speed: 1.22, model: 'ped', swLift: 0.203 },
      { jacket: '#313d4f', tint: '#ccd8e6', pants: '#1f2126', x0: -2.4, z0: 190, x1: 0.4, z1: 38, speed: 1.31, model: 'pro', swLift: 0.203 },
      { jacket: '#594a3c', tint: '#aec0d4', pants: '#2b2d33', x0: -32, z0: 315.4, x1: -115, z1: 311.2, speed: 1.18, model: 'ped', swLift: 0.1905 },
      { jacket: '#8c4336', tint: '#d4a39a', pants: '#23262b', x0: -592, z0: 536, x1: -644, z1: 576, speed: 1.08, model: 'ped', swLift: 0.04 },
      { jacket: '#4d5c4e', tint: '#becab4', pants: '#25282e', x0: -6, z0: -268, x1: -12, z1: -298, speed: 1.05, model: 'pro', swLift: 0.04 },
      { jacket: '#d4cab8', tint: '#ede2d0', pants: '#20242c', x0: -20.6, z0: 210, x1: -22.2, z1: 256, speed: 1.26, model: 'ped', swLift: 0.203 },
      { jacket: '#38383d', tint: '#a4aeb8', pants: '#1b1d22', x0: -4.2, z0: 248, x1: -2.8, z1: 205, speed: 1.20, model: 'ped', swLift: 0.203 },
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
    const isNeutralTint = Math.abs(tint.r - 1) < 0.01 && Math.abs(tint.g - 1) < 0.01 && Math.abs(tint.b - 1) < 0.01;
    const worldQ = new THREE.Quaternion();
    const jacketBoneNames = new Set([
      'spine_1', 'spine_2', 'spine_3',
      'left_shoulder', 'left_arm', 'left_elbow',
      'right_shoulder', 'right_arm', 'right_elbow',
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
            const i0 = si.getX(i), i1 = si.getY(i), i2 = si.getZ(i), i3 = si.getW(i);
            const w0 = sw.getX(i), w1 = sw.getY(i), w2 = sw.getZ(i), w3 = sw.getW(i);
            if (coatIdx.has(i0)) cw += w0;
            if (coatIdx.has(i1)) cw += w1;
            if (coatIdx.has(i2)) cw += w2;
            if (coatIdx.has(i3)) cw += w3;
            if (guardIdx.has(i0)) gw += w0;
            if (guardIdx.has(i1)) gw += w1;
            if (guardIdx.has(i2)) gw += w2;
            if (guardIdx.has(i3)) gw += w3;
            const vy = posAttr.getY(i);
            const r = colAttr.getX(i), gr = colAttr.getY(i), bl = colAttr.getZ(i);
            const lum = r * 0.2126 + gr * 0.7152 + bl * 0.0722;
            if (cw > 0.65 && gw < 0.04 && vy > 0.78 && vy < 1.44 && lum > 0.08) {
              const mix = THREE.MathUtils.clamp((cw - 0.65) / 0.3, 0, 1);
              colAttr.setXYZ(
                i,
                r * THREE.MathUtils.lerp(1, tint.r, mix),
                gr * THREE.MathUtils.lerp(1, tint.g, mix),
                bl * THREE.MathUtils.lerp(1, tint.b, mix)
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
      () => {}
    );

    loader.load(
      'models/protagonist_gnm.glb',
      (gltf) => {
        attachModel(gltf, 'pro');
      },
      undefined,
      () => {
        if (this._pedGltf) attachModel(this._pedGltf, 'any');
      }
    );
  }

  setCrowdLevel(level) {
    this.crowdLevel = level;
    const carLimit = level === 'off' ? 0 : level === 'low' ? 4 : this.vehicles.length;
    const pedLimit = level === 'off' ? 0 : level === 'low' ? 4 : this.npcWalkers.length;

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

    // 1. Streetlamp, vending display, moving car lights/taxi lanterns & headlight beams night glow
    this.lampBulbMat.emissiveIntensity = THREE.MathUtils.lerp(0.10, 2.45, nightMix);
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
    const loEm = 0.02;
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
      let cz = 0;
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
      if (v.axis === 'x' && !this.ewIsGreen && Math.abs(cx - (-42)) < 10.5) {
        canMove = false;
      }

      if (canMove) {
        v.t = (v.t + (v.speed * dt) / span) % 1.0;
      }

      let yaw = 0;
      if (v.axis === 'z') {
        cz = THREE.MathUtils.lerp(v.zStart, v.zEnd, v.t);
        cx = ekimaeCenterX(cz) + (v.dir > 0 ? 2.35 : -2.35);
        yaw = v.dir > 0 ? 0 : Math.PI;
      } else {
        cx = THREE.MathUtils.lerp(v.xStart, v.xEnd, v.t);
        cz = 309.8 + (cx + 41.6) * 0.05 + (v.dir > 0 ? -2.0 : 2.0);
        yaw = v.dir > 0 ? Math.PI * 0.5 + 0.05 : -Math.PI * 0.5 + 0.05;
      }

      const inRange = !playerPos || Math.hypot(playerPos.x - cx, playerPos.z - cz) < 420;
      v.mesh.visible = inRange;
      const cy = this.terrain.getHeightAt(cx, cz) + 0.05;
      v.mesh.position.set(cx, cy, cz);
      v.mesh.rotation.y = yaw;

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
      const dist = Math.hypot(ped.x1 - ped.x0, ped.z1 - ped.z0) || 1;
      ped.phase += (ped.dir * ped.speed * dt) / dist;
      if (ped.phase >= 1.0) {
        ped.phase = 1.0;
        ped.dir = -1;
      } else if (ped.phase <= 0.0) {
        ped.phase = 0.0;
        ped.dir = 1;
      }
      const px = THREE.MathUtils.lerp(ped.x0, ped.x1, ped.phase);
      const pz = THREE.MathUtils.lerp(ped.z0, ped.z1, ped.phase);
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

      const py = this.terrain.getHeightAt(px, pz) + (ped.swLift ?? 0.04);
      ped.mesh.position.set(px, py, pz);

      const dx = (ped.x1 - ped.x0) * ped.dir;
      const dz = (ped.z1 - ped.z0) * ped.dir;
      const pedYaw = Math.atan2(dx, dz);
      ped.mesh.rotation.y = pedYaw;

      if (this._pedShadowInst) {
        dummy.position.set(px, py + 0.016, pz);
        dummy.rotation.set(0, pedYaw, 0);
        dummy.scale.set(1.0, 1.0, 0.86);
        dummy.updateMatrix();
        this._pedShadowInst.setMatrixAt(pi, dummy.matrix);
        pedShadowDirty = true;
      }

      ped.strideTime += dt * ped.speed * 4.9;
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
        this._applyCharBoneRot(b.left_foot, -Math.max(0, Math.sin(ped.strideTime + 0.45)) * 0.14 + Math.max(0, -s) * 0.12, 0, 0);
        this._applyCharBoneRot(b.right_foot, -Math.max(0, Math.sin(ped.strideTime + Math.PI + 0.45)) * 0.14 + Math.max(0, s) * 0.12, 0, 0);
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
}

export const PropsAndLifeManager = StreetPropsAndLife;
