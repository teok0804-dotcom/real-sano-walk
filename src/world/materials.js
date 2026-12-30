import * as THREE from 'three';

/**
 * MapSynth-powered PBR materials & procedural GLSL shaders for Real Sano Walk.
 * Combines real synthesized Rust MapSynth .webp maps (relative URLs for base: './')
 * with GTA IV-grade architectural facade shading, pitched kawara tile normal relief,
 * parallax interiors, PMREM glass reflections, procedural multi-lane Japanese road
 * markings, tactile yellow braille blocks, and dynamic real-shop POI signboards.
 */

function makeFallbackCanvas(hexColor) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 4;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hexColor;
  ctx.fillRect(0, 0, 4, 4);
  return c;
}

const FALLBACK_DIFF_CANVAS = () => makeFallbackCanvas('#686c72');
const FALLBACK_PAVER_CANVAS = () => makeFallbackCanvas('#9d9fa2');
const FALLBACK_GRASS_CANVAS = () => makeFallbackCanvas('#4c613f');
const FALLBACK_BARK_CANVAS = () => makeFallbackCanvas('#726455');
const FALLBACK_NORMAL_CANVAS = () => makeFallbackCanvas('#8080ff');
const FALLBACK_ROUGH_CANVAS = () => makeFallbackCanvas('#cfcfcf');

const sharedImageLoader = new THREE.ImageLoader();

/**
 * Creates a repeat-wrapped Texture initialized with a safe neutral fallback
 * so Frame 0 never renders black or invalid normals while the .webp loads.
 */
function loadMapSynthTexture(relativeUrl, { srgb = false, fallbackFactory = FALLBACK_DIFF_CANVAS, anisotropy = 4 } = {}) {
  const tex = new THREE.Texture(fallbackFactory());
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;

  sharedImageLoader.load(
    relativeUrl,
    (img) => {
      tex.image = img;
      tex.needsUpdate = true;
    },
    undefined,
    () => {
      // Retain neutral fallback silently if asset fails to load
    }
  );
  return tex;
}

function createCrosswalkTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Crisp Japanese crosswalk stripes (横断歩道) with subtle rounded edges & tire wear
  const stripes = 7;
  const step = w / stripes;
  for (let i = 0; i < stripes; i++) {
    const sx = i * step + 10;
    const sw = step * 0.56;
    const sy = 16;
    const sh = h - 32;

    const pGrad = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
    pGrad.addColorStop(0.0, 'rgba(238, 240, 244, 0.90)');
    pGrad.addColorStop(0.5, 'rgba(226, 229, 234, 0.84)');
    pGrad.addColorStop(1.0, 'rgba(236, 238, 242, 0.88)');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.roundRect(sx, sy, sw, sh, 4);
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'destination-out';
  let seed = 4201;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (const ty of [74, 182]) {
    const tGrad = ctx.createLinearGradient(0, ty - 26, 0, ty + 26);
    tGrad.addColorStop(0.0, 'rgba(0,0,0,0.0)');
    tGrad.addColorStop(0.5, 'rgba(0,0,0,0.22)');
    tGrad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = tGrad;
    ctx.fillRect(0, ty - 26, w, 52);
  }

  for (let i = 0; i < 2400; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.fillStyle = `rgba(0,0,0,${0.12 + rand() * 0.42})`;
    ctx.fillRect(x, y, 1.2 + rand() * 2.4, 1.2 + rand() * 2.0);
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates procedural Japanese Tactile Yellow Braille Guidance Blocks (点字ブロック / 誘導ブロック)
 * diffuse + normal relief textures so the raised bars gleam subtly in afternoon light.
 */
function createTactileTextures() {
  const size = 256;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d');

  const nCanvas = document.createElement('canvas');
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext('2d');

  // Authentic vivid ochre-yellow JIS tactile paving (#ebb814)
  dCtx.fillStyle = '#ebb814';
  dCtx.fillRect(0, 0, size, size);

  nCtx.fillStyle = '#8080ff';
  nCtx.fillRect(0, 0, size, size);

  // Subtle tile border groove (38cm square guidance tile)
  dCtx.strokeStyle = 'rgba(72, 52, 8, 0.58)';
  dCtx.lineWidth = 4;
  dCtx.strokeRect(2, 2, size - 4, size - 4);
  nCtx.strokeStyle = '#6060e0';
  nCtx.lineWidth = 4;
  nCtx.strokeRect(2, 2, size - 4, size - 4);

  // 4 raised directional linear bars (誘導ブロック) running along V
  const barCount = 4;
  const margin = 28;
  const span = size - margin * 2;
  const barW = 22;
  for (let i = 0; i < barCount; i++) {
    const cx = margin + (i / (barCount - 1)) * span;
    // Crisp top highlight + side shadow on diffuse
    const grad = dCtx.createLinearGradient(cx - barW * 0.5, 0, cx + barW * 0.5, 0);
    grad.addColorStop(0.0, '#c08e08');
    grad.addColorStop(0.28, '#ffd43b');
    grad.addColorStop(0.72, '#f5c41d');
    grad.addColorStop(1.0, '#b58406');
    dCtx.fillStyle = grad;
    dCtx.beginPath();
    dCtx.roundRect(cx - barW * 0.5, 16, barW, size - 32, 7);
    dCtx.fill();

    // Tangent-space normal slopes for raised bevel bar
    const nGrad = nCtx.createLinearGradient(cx - barW * 0.5, 0, cx + barW * 0.5, 0);
    nGrad.addColorStop(0.0, '#3080ff');
    nGrad.addColorStop(0.25, '#8080ff');
    nGrad.addColorStop(0.75, '#8080ff');
    nGrad.addColorStop(1.0, '#d080ff');
    nCtx.fillStyle = nGrad;
    nCtx.beginPath();
    nCtx.roundRect(cx - barW * 0.5, 16, barW, size - 32, 7);
    nCtx.fill();
  }

  // Subtle street grime / scuffing grain
  let seed = 9001;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    dCtx.fillStyle = rand() > 0.5 ? 'rgba(65,50,18,0.12)' : 'rgba(255,245,200,0.08)';
    dCtx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 3);
  }

  const diff = new THREE.CanvasTexture(dCanvas);
  diff.wrapS = THREE.ClampToEdgeWrapping;
  diff.wrapT = THREE.RepeatWrapping;
  diff.colorSpace = THREE.SRGBColorSpace;
  diff.anisotropy = 4;

  const nor = new THREE.CanvasTexture(nCanvas);
  nor.wrapS = THREE.ClampToEdgeWrapping;
  nor.wrapT = THREE.RepeatWrapping;
  nor.colorSpace = THREE.NoColorSpace;
  nor.anisotropy = 4;

  return { diff, nor };
}

/**
 * Generates crisp Japanese coin/visitor parking lot tariff signboard texture (P コインパーキング / 駐車場).
 */
function createParkingSignTexture() {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Outer anodized dark metal frame
  ctx.fillStyle = '#1e242b';
  ctx.fillRect(0, 0, w, h);

  // White panel body
  ctx.fillStyle = '#f4f6f9';
  ctx.fillRect(10, 10, w - 20, h - 20);

  // Blue Japanese Parking "P" header
  ctx.fillStyle = '#0f56a3';
  ctx.fillRect(10, 10, w - 20, 178);

  // White circular ring around bold P
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(w * 0.5, 92, 62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 94px "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('P', w * 0.5, 96);

  // Subtitle stripe
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(10, 188, w - 20, 44);
  ctx.fillStyle = '#18212b';
  ctx.font = '900 24px "Noto Sans JP", sans-serif';
  ctx.fillText('駐車場・時間貸', w * 0.5, 211);

  // Rate schedule rows
  ctx.fillStyle = '#1c2836';
  ctx.font = 'bold 21px "Noto Sans JP", sans-serif';
  ctx.fillText('8:00 〜 20:00', w * 0.5, 270);
  ctx.fillStyle = '#b91c1c';
  ctx.font = '900 38px "Noto Sans JP", sans-serif';
  ctx.fillText('60分 100円', w * 0.5, 316);

  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(28, 352, w - 56, 3);

  ctx.fillStyle = '#1c2836';
  ctx.font = 'bold 21px "Noto Sans JP", sans-serif';
  ctx.fillText('20:00 〜 8:00', w * 0.5, 386);
  ctx.fillStyle = '#0f56a3';
  ctx.font = '900 30px "Noto Sans JP", sans-serif';
  ctx.fillText('最大 300円', w * 0.5, 426);

  // Footer
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 18px "Noto Sans JP", sans-serif';
  ctx.fillText('空車 / IN', w * 0.5, 472);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates a crisp Japanese ground-floor glass storefront entrance & display window texture
 * placed recessed beneath real Sano POI fascia signs (warm interior depth, ceiling LED strips,
 * counter/shelf silhouettes, aluminum double-door framing, and diagonal sky glass reflection).
 */
function createShopfrontTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Warm illuminated Japanese shop interior gradient
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, '#3a342c');
  bg.addColorStop(0.14, '#8d7350');
  bg.addColorStop(0.45, '#6e583f');
  bg.addColorStop(0.75, '#463829');
  bg.addColorStop(1.0, '#2a241d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Overhead recessed ceiling fluorescent / LED light strips
  ctx.fillStyle = '#fff5d8';
  ctx.fillRect(36, 22, 165, 13);
  ctx.fillRect(310, 22, 165, 13);
  ctx.fillStyle = 'rgba(255, 238, 195, 0.34)';
  ctx.fillRect(20, 14, 195, 36);
  ctx.fillRect(294, 14, 195, 36);

  // Subtle warm hanging pendant lights inside left/right bays
  for (const px of [90, 152, 362, 424]) {
    const rad = ctx.createRadialGradient(px, 68, 2, px, 68, 42);
    rad.addColorStop(0.0, 'rgba(255, 232, 175, 0.85)');
    rad.addColorStop(0.4, 'rgba(255, 200, 120, 0.28)');
    rad.addColorStop(1.0, 'rgba(255, 190, 110, 0.0)');
    ctx.fillStyle = rad;
    ctx.fillRect(px - 42, 26, 84, 84);
    ctx.fillStyle = '#26211c';
    ctx.fillRect(px - 1, 0, 2, 58);
    ctx.fillStyle = '#fff1c8';
    ctx.beginPath();
    ctx.arc(px, 64, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Interior shelves, menu boards & display counter silhouettes
  ctx.fillStyle = 'rgba(34, 26, 20, 0.72)';
  ctx.fillRect(24, 118, 148, 108);
  ctx.fillRect(340, 124, 148, 102);
  // Warm lit shelf strips inside display windows
  ctx.fillStyle = 'rgba(245, 208, 140, 0.36)';
  ctx.fillRect(34, 132, 128, 7);
  ctx.fillRect(34, 162, 128, 7);
  ctx.fillRect(350, 138, 128, 7);
  ctx.fillRect(350, 168, 128, 7);

  // Subtle counter inside center doorway
  ctx.fillStyle = 'rgba(42, 32, 24, 0.58)';
  ctx.fillRect(194, 152, 124, 86);
  ctx.fillStyle = 'rgba(255, 224, 168, 0.28)';
  ctx.fillRect(198, 148, 116, 5);

  // Soft sky-horizon reflection band + crisp diagonal glass sheen
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.56);
  skyGrad.addColorStop(0.0, 'rgba(210, 225, 242, 0.32)');
  skyGrad.addColorStop(0.65, 'rgba(180, 198, 218, 0.14)');
  skyGrad.addColorStop(1.0, 'rgba(100, 118, 138, 0.0)');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h * 0.56);

  ctx.save();
  ctx.fillStyle = 'rgba(232, 242, 252, 0.18)';
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(132, 0);
  ctx.lineTo(52, h);
  ctx.lineTo(-10, h);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(318, 0);
  ctx.lineTo(356, 0);
  ctx.lineTo(278, h);
  ctx.lineTo(240, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Dark anodized aluminum storefront mullions, transom & double sliding entrance doors
  ctx.fillStyle = '#1b1f25';
  ctx.fillRect(0, 0, w, 12);         // Top header
  ctx.fillRect(0, h - 18, w, 18);    // Kickplate
  ctx.fillRect(0, 0, 12, h);         // Left jamb
  ctx.fillRect(w - 12, 0, 12, h);    // Right jamb
  ctx.fillRect(178, 0, 10, h);       // Door left stile
  ctx.fillRect(324, 0, 10, h);       // Door right stile
  ctx.fillRect(253, 52, 6, h - 52);  // Center double-door seam
  ctx.fillRect(0, 50, w, 8);         // Horizontal transom bar

  // Subtle stainless steel vertical door push handles
  ctx.fillStyle = '#cfd6df';
  ctx.fillRect(241, 132, 4, 46);
  ctx.fillRect(267, 132, 4, 46);

  // Subtle horizontal safety stripe decal across glass doors
  ctx.fillStyle = 'rgba(245, 248, 252, 0.42)';
  ctx.fillRect(188, 128, 65, 3);
  ctx.fillRect(259, 128, 65, 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates a crisp 4x4 fallback atlas of Sano City storefronts
 * for generic chunk signs[] without a real POI override.
 */
function createSanoSignageAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  const cellW = 256;
  const cellH = 256;

  const signs = [
    { bg: '#9e1f1c', fg: '#fff8e8', accent: '#f0b942', sub: '青竹手打ち', main: '佐野らーめん', shop: '城 山 亭', badge: '名物', style: 'ramen' },
    { bg: '#c95b16', fg: '#fffdf7', accent: '#ffe066', sub: '揚げたて秘伝ソース', main: '名物いもフライ', shop: '蔵 町 屋', badge: '佐野', style: 'snack' },
    { bg: '#1d3257', fg: '#f7f4ec', accent: '#e5b84b', sub: '創業昭和三十二年', main: '手打ち中華そば', shop: '大町万里軒', badge: '自家製麺', style: 'ramen' },
    { bg: '#7b2323', fg: '#fcf5e3', accent: '#f4c762', sub: '参拝みやげ・甘味', main: '厄除けだんご', shop: '惣宗茶屋', badge: '名代', style: 'trad' },

    { bg: '#f5efe2', fg: '#231c18', accent: '#b82925', sub: '青竹麺・手作り餃子', main: '佐野名物食堂', shop: '駅前本店', badge: '営業中', style: 'light' },
    { bg: '#262423', fg: '#fef9ee', accent: '#e88b25', sub: '佐野黒からあげ', main: 'いもフライ本舗', shop: '殿町商店', badge: 'お持帰り', style: 'snack' },
    { bg: '#8a2c17', fg: '#fff8ec', accent: '#f3cf7a', sub: '春日岡銘菓', main: '厄除けまんじゅう', shop: '大 師 庵', badge: '謹製', style: 'trad' },
    { bg: '#234a3c', fg: '#f6f8f4', accent: '#d8b45c', sub: '自家焙煎珈琲・甘味', main: '例幣使茶房', shop: 'SANO CAFE', badge: 'OPEN', style: 'cafe' },

    { bg: '#163d73', fg: '#ffffff', accent: '#4cc3ff', sub: 'STATION HOTEL', main: 'ホテル佐野プラザ', shop: 'SANO PLAZA', badge: 'P有', style: 'corp' },
    { bg: '#0f6a4b', fg: '#ffffff', accent: '#ffde59', sub: '処方せん・くすり', main: '佐野駅前薬局', shop: 'DRUG & CARE', badge: '調剤', style: 'corp' },
    { bg: '#4e2e1e', fg: '#fbf3e4', accent: '#d99b38', sub: '栃木地酒・特産品', main: '蔵の街物産館', shop: 'おみやげ処', badge: '名産', style: 'trad' },
    { bg: '#b3241e', fg: '#ffffff', accent: '#ffd859', sub: 'あっさり黄金スープ', main: '佐野らーめん', shop: '絹 川 屋', badge: '手打ち', style: 'ramen' },

    { bg: '#1b4a82', fg: '#ffffff', accent: '#ffd23f', sub: '小・中・高 個別指導', main: '佐野駅前ゼミ', shop: '進学教室', badge: '受付中', style: 'corp' },
    { bg: '#2b1d19', fg: '#f8eedb', accent: '#e0533c', sub: '炭火焼鳥・地酒', main: '居酒屋 城山', shop: 'SHIROYAMA', badge: '個室', style: 'trad' },
    { bg: '#1f5e5b', fg: '#ffffff', accent: '#97e5d7', sub: '賃貸・売買・管理', main: '佐野ハウジング', shop: '駅前不動産', badge: '相談無料', style: 'corp' },
    { bg: '#b81d24', fg: '#ffffff', accent: '#ffe169', sub: '佐野駅前通り', main: '歳末大売出し', shop: 'WINTER SALE', badge: '開催中', style: 'sale' },
  ];

  signs.forEach((s, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x0 = col * cellW;
    const y0 = row * cellH;

    const frameGrad = ctx.createLinearGradient(x0, y0, x0 + cellW, y0 + cellH);
    frameGrad.addColorStop(0.0, '#2a2d33');
    frameGrad.addColorStop(0.5, '#191b1f');
    frameGrad.addColorStop(1.0, '#101215');
    ctx.fillStyle = frameGrad;
    ctx.fillRect(x0, y0, cellW, cellH);

    ctx.fillStyle = s.bg;
    ctx.fillRect(x0 + 8, y0 + 8, cellW - 16, cellH - 16);
    const faceGrad = ctx.createLinearGradient(x0, y0 + 8, x0, y0 + cellH - 8);
    faceGrad.addColorStop(0.0, 'rgba(255,255,255,0.14)');
    faceGrad.addColorStop(0.45, 'rgba(255,255,255,0.02)');
    faceGrad.addColorStop(1.0, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = faceGrad;
    ctx.fillRect(x0 + 8, y0 + 8, cellW - 16, cellH - 16);

    ctx.strokeStyle = s.accent;
    ctx.lineWidth = s.style === 'sale' ? 5 : 3.5;
    ctx.strokeRect(x0 + 16, y0 + 16, cellW - 32, cellH - 32);

    if (s.style === 'ramen' || s.style === 'trad') {
      ctx.strokeStyle = s.accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 21, y0 + 21, cellW - 42, cellH - 42);
    }

    ctx.fillStyle = s.accent;
    ctx.beginPath();
    ctx.roundRect(x0 + 24, y0 + 26, 86, 30, 5);
    ctx.fill();
    ctx.fillStyle = '#1b1714';
    ctx.font = 'bold 16px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.badge, x0 + 67, y0 + 41, 78);

    ctx.fillStyle = s.fg;
    ctx.globalAlpha = 0.90;
    ctx.font = '600 16px "Noto Sans JP", sans-serif';
    ctx.fillText(s.sub, x0 + cellW * 0.50, y0 + 82, 200);
    ctx.globalAlpha = 1.0;

    ctx.save();
    if (s.style !== 'light') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 2;
    }
    ctx.fillStyle = s.fg;
    ctx.font = '900 31px "Noto Sans JP", sans-serif';
    ctx.fillText(s.main, x0 + cellW * 0.5, y0 + 128, 210);
    ctx.restore();

    ctx.fillStyle = s.accent;
    ctx.fillRect(x0 + 34, y0 + 160, cellW - 68, 3);

    ctx.fillStyle = s.fg;
    ctx.font = 'bold 24px "Noto Sans JP", serif';
    ctx.fillText(s.shop, x0 + cellW * 0.5, y0 + 200, 205);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function isLightColor(hex) {
  if (!hex || typeof hex !== 'string') return false;
  const c = hex.replace('#', '');
  if (c.length !== 6) return false;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return (r * 0.299 + g * 0.587 + b * 0.114) > 165;
}

function cleanSignText(str, fallback = '') {
  if (!str) return fallback;
  return String(str).replace(/（[^）]*ストライプ[^）]*）/g, '').replace(/\s+/g, ' ').trim() || fallback;
}

function inferPoiSub(poi) {
  if (poi.sign_sub) return String(poi.sign_sub).trim();
  const cat = String(poi.category || '').toLowerCase();
  if (cat.includes('ramen')) return '青竹手打ち 佐野らーめん';
  if (cat.includes('imofry') || cat.includes('imofurai') || cat.includes('street_food')) return '佐野名物 いもフライ';
  if (cat.includes('wagashi') || cat.includes('sweets')) return '佐野銘菓・おみやげ';
  if (cat.includes('bakery')) return '焼きたてパン・老舗';
  if (cat.includes('izakaya')) return '地酒・お食事処';
  if (cat.includes('cafe')) return '珈琲・甘味';
  if (cat.includes('bank')) return 'ATM・金融サービス';
  if (cat.includes('convenience')) return '24時間営業・ATM';
  if (cat.includes('drug')) return '医薬品・日用品';
  if (cat.includes('post')) return '郵便・ATM';
  if (cat.includes('hotel')) return 'ご宿泊・フロント';
  if (cat.includes('tourism') || cat.includes('tourist')) return '観光・特産おみやげ';
  if (cat.includes('temple') || cat.includes('shrine') || cat.includes('heritage')) return '歴史・文化財';
  if (cat.includes('clinic') || cat.includes('medical')) return '地域医療・診療所';
  if (cat.includes('civic') || cat.includes('public')) return '佐野市 公共施設';
  return poi.district ? `佐野市${poi.district}` : '佐野市街地';
}

function pickHighContrastFg(bg, requestedFg) {
  if (!bg || typeof bg !== 'string') return requestedFg || '#ffffff';
  const c = bg.replace('#', '');
  if (c.length !== 6) return requestedFg || '#ffffff';
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  const bgLum = r * 0.299 + g * 0.587 + b * 0.114;
  if (requestedFg && typeof requestedFg === 'string' && /^#[0-9a-fA-F]{6}$/.test(requestedFg)) {
    const fc = requestedFg.replace('#', '');
    const fr = parseInt(fc.slice(0, 2), 16);
    const fg = parseInt(fc.slice(2, 4), 16);
    const fb = parseInt(fc.slice(4, 6), 16);
    const fgLum = fr * 0.299 + fg * 0.587 + fb * 0.114;
    if (Math.abs(bgLum - fgLum) >= 85) return requestedFg;
  }
  return bgLum > 155 ? '#12151a' : '#ffffff';
}

function drawSevenElevenBrand(ctx, x0, y0, w, h, title) {
  // Authentic Japanese 7-Eleven crisp white panel with orange, green, red horizontal stripe band
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x0, y0, w, h);

  const stripeH = Math.max(8, Math.round(h * 0.14));
  // Top triple stripe
  ctx.fillStyle = '#f37021';
  ctx.fillRect(x0, y0, w, stripeH);
  ctx.fillStyle = '#007a3d';
  ctx.fillRect(x0, y0 + stripeH, w, stripeH);
  ctx.fillStyle = '#ed1c24';
  ctx.fillRect(x0, y0 + stripeH * 2, w, stripeH);

  // Bottom green accent trim
  ctx.fillStyle = '#007a3d';
  ctx.fillRect(x0, y0 + h - stripeH * 0.75, w, stripeH * 0.75);

  const fSize = Math.round(h * 0.34);
  ctx.font = `900 ${Math.max(16, fSize)}px "Noto Sans JP", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(2, Math.round(fSize * 0.10));
  ctx.fillStyle = '#005e2e';
  const cleanTitle = title.includes('7') || title.includes('セブン') ? title : 'セブン-イレブン';
  const display = cleanTitle.replace(/7-ELEVEN/i, 'セブン-イレブン');
  ctx.strokeText(display, x0 + w * 0.5, y0 + h * 0.64, w - 16);
  ctx.fillText(display, x0 + w * 0.5, y0 + h * 0.64, w - 16);
}

function drawFasciaCell(ctx, x0, y0, cw, ch, poi) {
  const name = cleanSignText(poi.sign_text || poi.name, '佐野商店');
  const sub = inferPoiSub(poi);
  const bg = poi.sign_bg_hex || '#1d3257';
  const fg = pickHighContrastFg(bg, poi.sign_fg_hex || poi.sign_text_hex);
  const accent = poi.accent_hex || (isLightColor(bg) ? '#b82925' : '#f2c95c');
  const is711 = /セブン|7-ELEVEN|7eleven/i.test(name + ' ' + (poi.name || ''));

  // Outer dark anodized frame
  ctx.fillStyle = '#15181d';
  ctx.fillRect(x0, y0, cw, ch);
  const pad = 3;
  const ix = x0 + pad;
  const iy = y0 + pad;
  const iw = cw - pad * 2;
  const ih = ch - pad * 2;

  if (is711) {
    drawSevenElevenBrand(ctx, ix, iy, iw, ih, name);
    return;
  }

  // Background fill with subtle lighting sheen
  ctx.fillStyle = bg;
  ctx.fillRect(ix, iy, iw, ih);

  const grad = ctx.createLinearGradient(ix, iy, ix, iy + ih);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.12)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1.0, 'rgba(0,0,0,0.20)');
  ctx.fillStyle = grad;
  ctx.fillRect(ix, iy, iw, ih);

  const cat = String(poi.category || '').toLowerCase();
  const isBank = cat.includes('bank') || /銀行|信用金庫/.test(name);
  const isHeritage = cat.includes('heritage') || cat.includes('temple') || cat.includes('shrine') || poi.sign_style === 'wood_carved';
  const isRamen = cat.includes('ramen') || /ラーメン|らーめん|中華そば|精養軒|かまだや|藤谷|優華|大師庵|満州園/.test(name);

  if (isBank) {
    // Clean corporate bank sign with thick white/accent bar on left
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ix, iy, Math.round(iw * 0.05), ih);
    ctx.fillStyle = accent;
    ctx.fillRect(ix, iy + ih - 5, iw, 5);
  } else if (isHeritage) {
    // Carved wood-grain subtle inner double border
    ctx.strokeStyle = 'rgba(232, 200, 130, 0.85)';
    ctx.lineWidth = 2;
    ctx.strokeRect(ix + 4, iy + 4, iw - 8, ih - 8);
    ctx.strokeRect(ix + 7, iy + 7, iw - 14, ih - 14);
  } else if (isRamen) {
    // Bold traditional ramen board frame
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(ix + 3, iy + 3, iw - 6, ih - 6);
  } else {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(ix + 2.5, iy + 2.5, iw - 5, ih - 5);
  }

  // Subtitle on top band (high contrast)
  ctx.fillStyle = fg;
  ctx.globalAlpha = 0.96;
  ctx.font = `800 ${Math.max(13, Math.round(ih * 0.23))}px "Noto Sans JP", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(sub, ix + iw * 0.5, iy + ih * 0.24, iw - 16);
  ctx.globalAlpha = 1.0;

  // Main real shop name (extra high-contrast bold Japanese kanji with crisp outline)
  ctx.save();
  const darkBg = !isLightColor(bg);
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  if (darkBg) {
    ctx.shadowColor = 'rgba(0,0,0,0.68)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1.5;
  }
  const fontFam = isHeritage ? '"Noto Serif JP", "Noto Sans JP", serif' : '"Noto Sans JP", sans-serif';
  const mainSize = Math.round(ih * (name.length > 10 ? 0.43 : 0.52));
  ctx.font = `900 ${Math.max(19, mainSize)}px ${fontFam}`;
  ctx.strokeStyle = darkBg ? 'rgba(0,0,0,0.62)' : 'rgba(255,255,255,0.65)';
  ctx.lineWidth = Math.max(2, Math.round(mainSize * 0.11));
  ctx.strokeText(name, ix + iw * 0.5, iy + ih * 0.65, iw - 12);
  ctx.fillStyle = fg;
  ctx.fillText(name, ix + iw * 0.5, iy + ih * 0.65, iw - 12);
  ctx.restore();
}

/**
 * Draws a crisp vertical Japanese signboard (縦書き 袖看板 or のぼり旗)
 */
function drawVerticalSignCell(ctx, x0, y0, cw, ch, text, bg, fg, accent, isNobori = false) {
  ctx.fillStyle = isNobori ? bg : '#15181d';
  ctx.fillRect(x0, y0, cw, ch);

  const pad = isNobori ? 0 : 2;
  const ix = x0 + pad;
  const iy = y0 + pad;
  const iw = cw - pad * 2;
  const ih = ch - pad * 2;

  const crispFg = pickHighContrastFg(bg, fg);
  ctx.fillStyle = bg;
  ctx.fillRect(ix, iy, iw, ih);

  if (isNobori) {
    // Festive side border stripe for roadside のぼり旗
    ctx.fillStyle = accent;
    ctx.fillRect(ix, iy, 6, ih);
    ctx.fillRect(ix + iw - 4, iy, 4, ih);
    ctx.fillRect(ix, iy + ih - 10, iw, 10);
  } else {
    // Acrylic sheen + bold high-visibility inner frame for 袖看板
    const g = ctx.createLinearGradient(ix, iy, ix + iw, iy);
    g.addColorStop(0.0, 'rgba(255,255,255,0.14)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.02)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = g;
    ctx.fillRect(ix, iy, iw, ih);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(ix + 2.5, iy + 2.5, iw - 5, ih - 5);
  }

  // Strip punctuation/parentheses for crisp vertical stack
  const clean = cleanSignText(text)
    .replace(/セブン-イレブン|7-ELEVEN/i, 'セブン')
    .replace(/（.*?）/g, '')
    .replace(/\s+/g, '')
    .slice(0, 9);

  const chars = Array.from(clean.length ? clean : '佐野名物');
  const usableH = ih - 22;
  const stepY = usableH / Math.max(chars.length, 1);
  const fSize = Math.min(Math.round(iw * 0.72), Math.round(stepY * 0.90));
  const darkBg = !isLightColor(bg);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  if (darkBg) {
    ctx.shadowColor = 'rgba(0,0,0,0.58)';
    ctx.shadowBlur = 3;
  }
  ctx.font = `900 ${Math.max(13, fSize)}px "Noto Sans JP", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = darkBg ? 'rgba(0,0,0,0.68)' : 'rgba(255,255,255,0.72)';
  ctx.lineWidth = Math.max(2, Math.round(fSize * 0.14));
  ctx.fillStyle = crispFg;

  chars.forEach((chStr, idx) => {
    // Rotate horizontal dash for vertical Japanese typography
    const cy = iy + 11 + stepY * (idx + 0.5);
    if (chStr === 'ー' || chStr === '-' || chStr === '−') {
      ctx.save();
      ctx.translate(ix + iw * 0.5, cy);
      ctx.rotate(Math.PI * 0.5);
      ctx.strokeText(chStr, 0, 0);
      ctx.fillText(chStr, 0, 0);
      ctx.restore();
    } else {
      ctx.strokeText(chStr, ix + iw * 0.5, cy);
      ctx.fillText(chStr, ix + iw * 0.5, cy);
    }
  });
  ctx.restore();
}

/**
 * Dynamically renders a crisp 2048x2048 High-DPI signboard atlas for ALL verified real Sano POIs!
 * Layout inside 2048x2048:
 *   Top band (y: 0..1536): Horizontal fascia signboards (8 cols x dynamic rows -> up to 160 shops)
 *   Bottom band (y: 1536..2048): Vertical 縦書き sleeve signs (袖看板) & roadside のぼり旗 (32 cols x 2 rows = 64 slots)
 * Returns { texture, material, fasciaGrid, sleeveGrid, fasciaMap, sleeveMap, noboriMap }
 */
export function createPoiSignAtlas(pois, sharedUniforms) {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1b1d22';
  ctx.fillRect(0, 0, size, size);

  const list = (Array.isArray(pois) ? pois : []).filter((p) => p && p.status !== 'closed');

  // Top 1280px reserved for horizontal fascia signs (2.8:1 aspect -> crisp bold kanji)
  const fasciaZoneH = 1280;
  const fasciaCols = 8;
  const fasciaRows = Math.max(12, Math.min(18, Math.ceil(Math.max(1, list.length) / fasciaCols)));
  const fasciaCW = Math.floor(size / fasciaCols);
  const fasciaCH = Math.floor(fasciaZoneH / fasciaRows);

  const fasciaMap = new Map();
  list.forEach((poi, idx) => {
    const slot = idx % (fasciaCols * fasciaRows);
    const col = slot % fasciaCols;
    const row = Math.floor(slot / fasciaCols);
    if (idx < fasciaCols * fasciaRows) {
      drawFasciaCell(ctx, col * fasciaCW, row * fasciaCH, fasciaCW, fasciaCH, poi);
    }
    fasciaMap.set(poi.id, slot);
  });

  // Bottom 768px reserved for vertical 袖看板 & のぼり旗 (64x256 px -> 32 cols x 3 rows = 96 vertical slots)
  const sleeveZoneY = 1280;
  const sleeveCols = 32;
  const sleeveRows = 3;
  const sleeveCW = 64;
  const sleeveCH = 256;

  // Reserve first 6 vertical slots for iconic Sano City Promotion のぼり旗
  const presetNobori = [
    { key: 'ramen', text: '佐野らーめん', bg: '#b81d24', fg: '#fff8e8', accent: '#ffd23f' },
    { key: 'imofry', text: 'いもフライ', bg: '#d96b1f', fg: '#fffdf7', accent: '#ffe066' },
    { key: 'meibutsu', text: '佐野名物', bg: '#1d4f91', fg: '#ffffff', accent: '#ffd23f' },
    { key: 'yakuyoke', text: '厄除け大師', bg: '#c62828', fg: '#fff8eb', accent: '#f0b942' },
    { key: 'miyage', text: 'おみやげ処', bg: '#215a3a', fg: '#fffaf0', accent: '#e5b84b' },
    { key: 'wagashi', text: '佐野銘菓', bg: '#5a3220', fg: '#fff5e0', accent: '#e5b84b' },
  ];

  const noboriMap = new Map();
  presetNobori.forEach((n, idx) => {
    const col = idx % sleeveCols;
    const row = Math.floor(idx / sleeveCols);
    drawVerticalSignCell(ctx, col * sleeveCW, sleeveZoneY + row * sleeveCH, sleeveCW, sleeveCH, n.text, n.bg, n.fg, n.accent, true);
    noboriMap.set(n.key, idx);
  });

  // Remaining 90 vertical slots for real shop 袖看板 (covers ALL 2F+ and commercial 1F POIs)
  const sleeveMap = new Map();
  const maxSleeveSlots = sleeveCols * sleeveRows;
  let nextSlot = presetNobori.length;

  for (const poi of list) {
    if (nextSlot >= maxSleeveSlots) break;
    const name = cleanSignText(poi.sign_text || poi.name, '');
    const cat = String(poi.category || '').toLowerCase();
    const wantsSleeve = !!(
      (poi.attach && poi.attach.sleeve) ||
      (poi.levels || 1) >= 2 ||
      /ramen|imofry|bank|hotel|izakaya|convenience|drug|retail|clinic|telecom|cafe|wagashi|sweets|bakery|post|civic/.test(cat)
    );
    if (!wantsSleeve) continue;
    const bg = poi.sign_bg_hex || '#1d3257';
    const fg = poi.sign_fg_hex || poi.sign_text_hex || (isLightColor(bg) ? '#1f1c18' : '#fffaf0');
    const accent = poi.accent_hex || (isLightColor(bg) ? '#b82925' : '#e6be58');
    const col = nextSlot % sleeveCols;
    const row = Math.floor(nextSlot / sleeveCols);
    drawVerticalSignCell(ctx, col * sleeveCW, sleeveZoneY + row * sleeveCH, sleeveCW, sleeveCH, name, bg, fg, accent, false);
    sleeveMap.set(poi.id, nextSlot);
    nextSlot++;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  // Dynamic dusk/night backlight synced automatically via sharedUniforms.uNightMix
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    emissiveMap: texture,
    emissive: new THREE.Color('#fff9ef'),
    emissiveIntensity: 1.0,
    roughness: 0.34,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNightMix = sharedUniforms.uNightMix;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uNightMix;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Crisp sunlit vibrancy by day, glowing backlit storefront signs at dusk/night
        totalEmissiveRadiance *= mix(0.26, 0.92, uNightMix);`
      );
  };

  return {
    texture,
    material,
    size,
    fascia: { cols: fasciaCols, rows: fasciaRows, cw: fasciaCW, ch: fasciaCH },
    sleeve: { cols: sleeveCols, rows: sleeveRows, cw: sleeveCW, ch: sleeveCH, y0: sleeveZoneY },
    fasciaMap,
    sleeveMap,
    noboriMap,
    dispose: () => {
      texture.dispose();
      material.dispose();
    },
  };
}

export function createWorldMaterials() {
  const sharedUniforms = {
    uNightMix: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  // Load real Rust MapSynth PBR maps via relative URLs (works on GitHub Pages subpaths with base: './')
  const mapsynthTextures = {
    asphaltDiff: loadMapSynthTexture('textures/mapsynth/asphalt_diff.webp', { srgb: true, fallbackFactory: FALLBACK_DIFF_CANVAS }),
    asphaltNor: loadMapSynthTexture('textures/mapsynth/asphalt_nor.webp', { srgb: false, fallbackFactory: FALLBACK_NORMAL_CANVAS }),
    asphaltRough: loadMapSynthTexture('textures/mapsynth/asphalt_rough.webp', { srgb: false, fallbackFactory: FALLBACK_ROUGH_CANVAS }),
    paverDiff: loadMapSynthTexture('textures/mapsynth/paver_diff.webp', { srgb: true, fallbackFactory: FALLBACK_PAVER_CANVAS }),
    paverNor: loadMapSynthTexture('textures/mapsynth/paver_nor.webp', { srgb: false, fallbackFactory: FALLBACK_NORMAL_CANVAS }),
    paverRough: loadMapSynthTexture('textures/mapsynth/paver_rough.webp', { srgb: false, fallbackFactory: FALLBACK_ROUGH_CANVAS }),
    facadeDiff: loadMapSynthTexture('textures/mapsynth/facade_diff.webp', { srgb: true, fallbackFactory: FALLBACK_DIFF_CANVAS }),
    facadeNor: loadMapSynthTexture('textures/mapsynth/facade_nor.webp', { srgb: false, fallbackFactory: FALLBACK_NORMAL_CANVAS }),
    facadeRough: loadMapSynthTexture('textures/mapsynth/facade_rough.webp', { srgb: false, fallbackFactory: FALLBACK_ROUGH_CANVAS }),
    grassDiff: loadMapSynthTexture('textures/mapsynth/grass_diff.webp', { srgb: true, fallbackFactory: FALLBACK_GRASS_CANVAS }),
    grassNor: loadMapSynthTexture('textures/mapsynth/grass_nor.webp', { srgb: false, fallbackFactory: FALLBACK_NORMAL_CANVAS }),
    barkDiff: loadMapSynthTexture('textures/mapsynth/bark_diff.webp', { srgb: true, fallbackFactory: FALLBACK_BARK_CANVAS }),
    barkNor: loadMapSynthTexture('textures/mapsynth/bark_nor.webp', { srgb: false, fallbackFactory: FALLBACK_NORMAL_CANVAS }),
    twillNor: loadMapSynthTexture('textures/mapsynth/twill_nor.webp', { srgb: false, fallbackFactory: FALLBACK_NORMAL_CANVAS }),
  };

  const crosswalkTex = createCrosswalkTexture();
  const tactileTex = createTactileTextures();
  const parkingSignTex = createParkingSignTexture();
  const shopfrontTex = createShopfrontTexture();
  const signageAtlas = createSanoSignageAtlas();

  // 1. Ground DEM Material
  const groundMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });

  groundMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassDiff = { value: mapsynthTextures.grassDiff };
    shader.uniforms.uGrassNor = { value: mapsynthTextures.grassNor };
    shader.uniforms.uAsphaltDiff = { value: mapsynthTextures.asphaltDiff };
    shader.uniforms.uAsphaltNor = { value: mapsynthTextures.asphaltNor };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vGroundWorldPos;
        varying float vGroundGrassWeight;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGroundWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #ifdef USE_COLOR
          vGroundGrassWeight = smoothstep(0.015, 0.075, color.g - color.r);
        #else
          vGroundGrassWeight = 0.0;
        #endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uGrassDiff;
        uniform sampler2D uGrassNor;
        uniform sampler2D uAsphaltDiff;
        uniform sampler2D uAsphaltNor;
        varying vec3 vGroundWorldPos;
        varying float vGroundGrassWeight;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 gUv = vGroundWorldPos.xz * 0.14;
        vec2 aUv = vGroundWorldPos.xz * 0.24;
        vec3 grassTex = texture2D(uGrassDiff, gUv).rgb;
        vec3 cityTex = texture2D(uAsphaltDiff, aUv).rgb;
        float cityGrain = clamp(0.76 + dot(cityTex, vec3(0.333)) * 4.2, 0.78, 1.22);
        vec3 cityCol = diffuseColor.rgb * cityGrain;
        vec3 grassCol = mix(diffuseColor.rgb, grassTex * 0.90, 0.48);
        diffuseColor.rgb = mix(cityCol, grassCol, vGroundGrassWeight);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 gNorUv = vGroundWorldPos.xz * 0.14;
        vec2 aNorUv = vGroundWorldPos.xz * 0.24;
        vec3 gN = texture2D(uGrassNor, gNorUv).rgb * 2.0 - 1.0;
        vec3 aN = texture2D(uAsphaltNor, aNorUv).rgb * 2.0 - 1.0;
        vec2 gDelta = mix(aN.xy * 0.22, gN.xy * 0.34, vGroundGrassWeight);
        normal = normalize(normal + mat3(viewMatrix) * vec3(gDelta.x, 0.0, -gDelta.y));`
      );
  };

  // 2. Procedural Multi-Lane Japanese Road Material
  // Uses vertex attribute aRoadMeta = vec4(lanes, centerType, roadWidth, hasSidewalk * 2.0 + lineMask)
  //   centerType: 0=none (<5.8m), 1=dashed white (5m/5m), 2=single solid orange-yellow (#f2a316), 3=arterial single solid orange-yellow (+ white dashed lane dividers on lanes>=4)
  // uv.x = [0..1] across carriageway, uv.y = distAlong in meters
  const roadMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#363b43'),
    roughness: 0.90,
    metalness: 0.04,
    envMapIntensity: 0.16,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  roadMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphaltDiff = { value: mapsynthTextures.asphaltDiff };
    shader.uniforms.uAsphaltNor = { value: mapsynthTextures.asphaltNor };
    shader.uniforms.uAsphaltRough = { value: mapsynthTextures.asphaltRough };
    shader.uniforms.uNightMix = sharedUniforms.uNightMix;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aRoadMeta;
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadStripUv;
        varying vec4 vRoadMeta;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vRoadStripUv = uv;
        vRoadMeta = aRoadMeta;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uAsphaltDiff;
        uniform sampler2D uAsphaltNor;
        uniform sampler2D uAsphaltRough;
        uniform float uNightMix;
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadStripUv;
        varying vec4 vRoadMeta;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float u = vRoadStripUv.x;
        float distAlong = vRoadStripUv.y;
        float lanes = vRoadMeta.x;
        float centerType = vRoadMeta.y;
        float roadW = max(2.2, vRoadMeta.z);
        float hasSw = step(1.5, vRoadMeta.w);
        float lineMask = clamp(vRoadMeta.w - hasSw * 2.0, 0.0, 1.0);
        float lineEnable = smoothstep(0.15, 0.85, lineMask);

        vec2 rWorldUv = vRoadWorldPos.xz * 0.28;
        vec3 rGrain = texture2D(uAsphaltDiff, rWorldUv).rgb;
        float grainLin = dot(rGrain, vec3(0.333));
        float grainVal = pow(max(grainLin, 0.0001), 0.4545); // decode sRGB grain (~0.21..0.30)
        float gFactor = clamp(0.80 + (grainVal - 0.26) * 2.2, 0.62, 1.04);

        // Weathered Japanese stone-mastic asphalt
        vec3 asphaltCol = diffuseColor.rgb * gFactor;

        // Subtle tire-wear longitudinal tracks & oil/dust darkening
        float tireTrack = 0.0;
        if (lanes < 1.5) {
          // 1-lane narrow alley
          tireTrack = exp(-pow((u - 0.34) / 0.11, 2.0)) + exp(-pow((u - 0.66) / 0.11, 2.0));
        } else if (lanes < 3.5) {
          // 2-lane standard street
          tireTrack = exp(-pow((u - 0.18) / 0.08, 2.0)) + exp(-pow((u - 0.33) / 0.08, 2.0))
                    + exp(-pow((u - 0.67) / 0.08, 2.0)) + exp(-pow((u - 0.82) / 0.08, 2.0));
        } else {
          // Wide boulevard (>= 11.5m) multi-lane tracks
          tireTrack = exp(-pow((u - 0.13) / 0.06, 2.0)) + exp(-pow((u - 0.37) / 0.06, 2.0))
                    + exp(-pow((u - 0.63) / 0.06, 2.0)) + exp(-pow((u - 0.87) / 0.06, 2.0));
        }
        tireTrack = clamp(tireTrack, 0.0, 1.0);
        asphaltCol *= mix(1.0, 0.76, tireTrack);

        // Crisp dark gutter-curb contact crease where road meets L-gutter / curb
        float edgeDist = min(u, 1.0 - u) * roadW;
        float gutterAo = mix(0.46, 1.0, smoothstep(0.0, mix(0.36, 0.72, hasSw), edgeDist));
        asphaltCol *= gutterAo;

        // Metric road markings with fwidth() anti-aliased minimum pixel width (sharp up to 160m+)
        float paintChip = smoothstep(0.18, 0.30, grainVal);
        float distCenter = abs(u - 0.5) * roadW;
        float laneCoord = abs(abs(u - 0.5) - 0.25) * roadW;
        float fwCenter = max(0.035, fwidth(distCenter) * 1.25);
        float fwEdge = max(0.035, fwidth(edgeDist) * 1.25);
        float fwLane = max(0.035, fwidth(laneCoord) * 1.25);
        float fwAlong = max(0.10, fwidth(distAlong) * 0.8);

        // Outer white shoulder lines (車道外側線, 0.18m wide for >=2 lanes)
        float outerInset = lanes < 1.5 ? 0.20 : 0.36;
        float outerHalfW = lanes < 1.5 ? 0.065 : 0.09;
        float dOuter = abs(edgeDist - outerInset);
        float outerLine = 1.0 - smoothstep(max(0.0, outerHalfW - fwEdge * 0.30), outerHalfW + fwEdge * 0.90, dOuter);

        float centerWhite = 0.0;
        float centerYellow = 0.0;
        float dashPhase = mod(distAlong, 10.0);
        float dashEdge = clamp(fwAlong, 0.14, 0.85);
        float dashMask = smoothstep(0.0, dashEdge, dashPhase) * (1.0 - smoothstep(5.0 - dashEdge, 5.0, dashPhase));
        // Prevent distant dashed lines from aliasing completely away
        dashMask = mix(dashMask, 0.65, smoothstep(1.6, 3.8, fwAlong));

        if (centerType > 0.5 && centerType < 1.5) {
          // Standard white dashed centerline (0.16m wide, 5m paint / 5m gap)
          centerWhite = (1.0 - smoothstep(max(0.0, 0.08 - fwCenter * 0.30), 0.08 + fwCenter * 0.90, distCenter)) * dashMask;
        } else if (centerType >= 1.5 && centerType < 2.5) {
          // Solid orange-yellow centerline (#f2a316, 0.18m wide)
          centerYellow = 1.0 - smoothstep(max(0.0, 0.09 - fwCenter * 0.30), 0.09 + fwCenter * 0.90, distCenter);
        } else if (centerType >= 2.5) {
          // Authentic Japanese arterial road (道路交通法): single solid orange-yellow centerline (#f2a316, 0.18m wide)
          // plus 0.15m white dashed lane dividers on lanes >= 4 wide roads (no US-style double-yellow!)
          centerYellow = 1.0 - smoothstep(max(0.0, 0.09 - fwCenter * 0.30), 0.09 + fwCenter * 0.90, distCenter);
          if (lanes >= 3.5) {
            centerWhite = (1.0 - smoothstep(max(0.0, 0.075 - fwLane * 0.30), 0.075 + fwLane * 0.90, laneCoord)) * dashMask;
          }
        }

        // Stop longitudinal lines cleanly behind crosswalks, stop lines (停止線), and intersection boxes
        outerLine *= lineEnable;
        centerWhite *= lineEnable;
        centerYellow *= lineEnable;

        float whitePaint = clamp(max(outerLine, centerWhite), 0.0, 1.0) * (0.86 + 0.14 * paintChip);
        float yellowPaint = clamp(centerYellow, 0.0, 1.0) * (0.88 + 0.12 * paintChip);

        // True linear-space colors: crisp white (#eef0f2) & vivid Japanese #f2a316 orange-yellow
        vec3 whiteCol = vec3(0.85, 0.86, 0.88);
        vec3 yellowCol = vec3(0.888, 0.366, 0.008);
        vec3 painted = mix(asphaltCol, whiteCol, whitePaint * 0.96);
        painted = mix(painted, yellowCol, yellowPaint * 0.97);
        diffuseColor.rgb = painted;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec2 rrUv = vRoadWorldPos.xz * 0.28;
        float rMap = texture2D(uAsphaltRough, rrUv).g;
        float rU = vRoadStripUv.x;
        float rLanes = vRoadMeta.x;
        float rTire = rLanes < 1.5
          ? exp(-pow((rU - 0.34) / 0.11, 2.0)) + exp(-pow((rU - 0.66) / 0.11, 2.0))
          : exp(-pow((rU - 0.18) / 0.08, 2.0)) + exp(-pow((rU - 0.33) / 0.08, 2.0))
            + exp(-pow((rU - 0.67) / 0.08, 2.0)) + exp(-pow((rU - 0.82) / 0.08, 2.0));
        float rGrainRough = mix(0.84, 0.96, rMap);
        float bareRough = mix(rGrainRough, 0.74, clamp(rTire, 0.0, 1.0));
        bareRough = mix(bareRough, bareRough * 0.68, uNightMix * 0.65);
        roughnessFactor = clamp(bareRough, 0.50, 0.96);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 rnUv = vRoadWorldPos.xz * 0.28;
        vec3 rnTex = texture2D(uAsphaltNor, rnUv).rgb * 2.0 - 1.0;
        vec3 worldRoadN = normalize(vec3(rnTex.x * 0.60, 1.0, -rnTex.y * 0.60));
        normal = normalize(mat3(viewMatrix) * worldRoadN);`
      );
  };

  // 3. Sidewalk / Plaza Paver Material (Vertex-colored warm Ekimae granite vs cool concrete!)
  const sidewalkMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 1.0,
    metalness: 0.03,
    envMapIntensity: 0.52,
  });

  sidewalkMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uPaverDiff = { value: mapsynthTextures.paverDiff };
    shader.uniforms.uPaverNor = { value: mapsynthTextures.paverNor };
    shader.uniforms.uPaverRough = { value: mapsynthTextures.paverRough };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSwWorldPos;
        varying vec2 vSwRibbonUv;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSwWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vSwRibbonUv = uv;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uPaverDiff;
        uniform sampler2D uPaverNor;
        uniform sampler2D uPaverRough;
        varying vec3 vSwWorldPos;
        varying vec2 vSwRibbonUv;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // ~2.9m per tile -> authentic interlocking Japanese granite sidewalk pavers
        vec2 pUv = vSwWorldPos.xz * 0.34;
        vec3 pCol = texture2D(uPaverDiff, pUv).rgb;
        float pLum = dot(pCol, vec3(0.299, 0.587, 0.114));
        vec3 granCol = mix(vec3(pLum), pCol, 0.36) * 1.18;
        // Subtle crevice shading at both sidewalk ribbon seams (curb seam + building seam carried in vertex color)
        float edgeSeam = smoothstep(0.0, 0.10, min(vSwRibbonUv.x, 1.0 - vSwRibbonUv.x));
        diffuseColor.rgb *= granCol * mix(0.86, 1.0, edgeSeam);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec2 prUv = vSwWorldPos.xz * 0.34;
        float pRough = texture2D(uPaverRough, prUv).g;
        roughnessFactor = clamp(mix(0.64, 0.94, pRough), 0.62, 0.94);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 pnUv = vSwWorldPos.xz * 0.34;
        vec3 pnTex = texture2D(uPaverNor, pnUv).rgb * 2.0 - 1.0;
        vec3 worldSwN = normalize(vec3(pnTex.x * 0.68, 1.0, -pnTex.y * 0.68));
        normal = normalize(mat3(viewMatrix) * worldSwN);`
      );
  };

  // 4. Granite Curbstone & Concrete L-Gutter Material (vertexColors + shader carry gutter contact AO!)
  const curbMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  curbMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphaltDiff = { value: mapsynthTextures.asphaltDiff };
    shader.uniforms.uAsphaltNor = { value: mapsynthTextures.asphaltNor };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vCurbWorldPos;
        varying vec2 vCurbUv;
        varying float vCurbNormalY;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCurbWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCurbUv = uv;
        vCurbNormalY = abs(objectNormal.y);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uAsphaltDiff;
        uniform sampler2D uAsphaltNor;
        varying vec3 vCurbWorldPos;
        varying vec2 vCurbUv;
        varying float vCurbNormalY;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 cUv = (vCurbWorldPos.xz + vCurbWorldPos.y * 0.5) * 0.65;
        float cGrain = dot(texture2D(uAsphaltDiff, cUv).rgb, vec3(0.333));
        // Concrete slab joint lines every ~2.0m along the curb
        float jX = smoothstep(0.0, 0.022, abs(fract(vCurbWorldPos.x * 0.5) - 0.0));
        float jZ = smoothstep(0.0, 0.022, abs(fract(vCurbWorldPos.z * 0.5) - 0.0));
        // Sharp gutter-curb contact AO crease at bottom of vertical 14cm granite curb face
        float faceCrease = vCurbNormalY < 0.5 ? mix(0.46, 1.0, smoothstep(0.0, 0.085, vCurbUv.y)) : 1.0;
        diffuseColor.rgb *= clamp(0.84 + cGrain * 2.4, 0.80, 1.14) * mix(0.76, 1.0, min(jX, jZ)) * faceCrease;`
      );
  };

  // 5. Tactile Yellow Braille Guidance Blocks (点字ブロック)
  const tactileMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    map: tactileTex.diff,
    normalMap: tactileTex.nor,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughness: 0.85,
    metalness: 0.01,
    envMapIntensity: 0.15,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  // 6. Parking Lot Asphalt, Stall Lines, & Wheel Stops Material
  const parkingMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.03,
    envMapIntensity: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });

  parkingMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphaltDiff = { value: mapsynthTextures.asphaltDiff };
    shader.uniforms.uAsphaltNor = { value: mapsynthTextures.asphaltNor };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vParkWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vParkWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uAsphaltDiff;
        uniform sampler2D uAsphaltNor;
        varying vec3 vParkWorldPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 pkUv = vParkWorldPos.xz * 0.30;
        float pkGLin = dot(texture2D(uAsphaltDiff, pkUv).rgb, vec3(0.333));
        float pkG = pow(max(pkGLin, 0.0001), 0.4545);
        float lum = dot(diffuseColor.rgb, vec3(0.333));
        float isLine = smoothstep(0.35, 0.65, lum);
        float gf = clamp(0.74 + (pkG - 0.26) * 2.0, 0.52, 0.90);
        diffuseColor.rgb *= mix(gf, 0.96 + 0.04 * gf, isLine);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 pknUv = vParkWorldPos.xz * 0.30;
        vec3 pkn = texture2D(uAsphaltNor, pknUv).rgb * 2.0 - 1.0;
        vec3 worldPkN = normalize(vec3(pkn.x * 0.42, 1.0, -pkn.y * 0.42));
        normal = normalize(mat3(viewMatrix) * worldPkN);`
      );
  };

  // 7. Parking Tariff Board Sign Material
  const parkingSignMaterial = new THREE.MeshStandardMaterial({
    map: parkingSignTex,
    emissiveMap: parkingSignTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 1.0,
    roughness: 0.36,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });

  parkingSignMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uNightMix = sharedUniforms.uNightMix;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uNightMix;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(0.10, 0.75, uNightMix);`);
  };

  // 8. Crosswalk Overlay Material
  const crosswalkMaterial = new THREE.MeshStandardMaterial({
    map: crosswalkTex,
    transparent: true,
    roughness: 0.72,
    metalness: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  // 9. Unified Architectural Building Facade + Pitched Kawara Roof + Metal Seam + Flat Membrane + Trim Material
  // Vertex attributes expected on merged chunk geometries:
  //   color     : vec3 ortho-calibrated base tint (or darkened soffit/parapet/mechanical color)
  //   aWallUv   : vec2 (uMeters along wall/ridge, vMeters height from base / slope downhill; negative v = legacy roof)
  //   aBldgMeta : vec4 (styleId, buildingHeight, bakedAo, buildingSeed)
  //   aSurfType : float (0=wall facade, 1=kawara tile roof, 2=standing-seam metal roof, 3=flat concrete roof, 4=solid trim/soffit/ridge/HVAC/tank)
  const buildingMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.06,
    envMapIntensity: 1.05,
  });

  buildingMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uNightMix = sharedUniforms.uNightMix;
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uFacadeNor = { value: mapsynthTextures.facadeNor };
    shader.uniforms.uFacadeRough = { value: mapsynthTextures.facadeRough };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 aWallUv;
        attribute vec4 aBldgMeta;
        attribute float aSurfType;
        varying vec2 vWallUv;
        varying vec4 vBldgMeta;
        varying float vSurfType;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWallUv = aWallUv;
        vBldgMeta = aBldgMeta;
        vSurfType = aSurfType;
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uNightMix;
        uniform float uTime;
        uniform sampler2D uFacadeNor;
        uniform sampler2D uFacadeRough;
        varying vec2 vWallUv;
        varying vec4 vBldgMeta;
        varying float vSurfType;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;

        float hashCell(vec2 c) {
          vec2 m = mod(floor(c + 0.5), 53.0);
          return fract(sin(dot(m, vec2(12.9898, 78.233))) * 437.5453);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float styleId = vBldgMeta.x;
        float bHeight = max(vBldgMeta.y, 2.8);
        float bakedAo = clamp(vBldgMeta.z, 0.22, 1.0);
        float bSeed = vBldgMeta.w;
        float seedIdx = floor(bSeed * 47.0);
        float surfKind = vSurfType;
        // Backward compatibility for negative vWallUv.y
        if (surfKind < 0.5 && vWallUv.y < -0.01) {
          surfKind = (styleId < 0.5 || (styleId > 2.5 && styleId < 3.5)) ? 1.0 : 3.0;
        }

        float glassMask = 0.0;
        float shopGroundMask = 0.0;
        float metalFrameMask = 0.0;
        float shutterMask = 0.0;
        float isKawara = 0.0;
        float isMetalSeam = 0.0;
        vec3 procGlow = vec3(0.0);

        vec3 wNorm = normalize(vWorldNorm);
        vec3 viewDirW = normalize(cameraPosition - vWorldPos);
        vec3 wallRight = length(cross(vec3(0.0, 1.0, 0.0), wNorm)) > 0.05
          ? normalize(cross(vec3(0.0, 1.0, 0.0), wNorm))
          : vec3(1.0, 0.0, 0.0);
        float wallRoughTex = texture2D(uFacadeRough, abs(vWallUv) * 0.24).g;

        if (surfKind > 3.5) {
          // Solid architectural trim: eave soffits, ridge caps (棟瓦), parapet coping, rooftop HVAC/penthouse/tank
          float trimGrain = 0.90 + 0.14 * wallRoughTex;
          // Subtle horizontal louver grille lines when u is marked >= 100.0 (HVAC chiller sides)
          if (vWallUv.x >= 99.5) {
            float louv = smoothstep(0.2, 0.5, fract(vWallUv.y * 8.5));
            diffuseColor.rgb *= mix(0.45, 1.02, louv) * trimGrain;
          } else {
            diffuseColor.rgb *= trimGrain;
          }
        } else if (surfKind > 2.5) {
          // Flat commercial concrete / waterproof membrane roof
          float roofU = abs(vWallUv.x);
          float roofV = abs(vWallUv.y);
          float grid = step(0.032, fract(roofU * 0.26)) * step(0.032, fract(roofV * 0.26));
          float gravelVar = 0.88 + 0.15 * wallRoughTex;
          diffuseColor.rgb *= mix(0.80, 1.0, grid) * gravelVar;
        } else if (surfKind > 1.5) {
          // Standing-seam / corrugated metal roof (carports, canopies, modern galvalume roofs)
          isMetalSeam = 1.0;
          float seamU = abs(vWallUv.x);
          float seam = 0.86 + 0.14 * smoothstep(0.0, 0.16, abs(fract(seamU * 2.8) - 0.5) * 2.0);
          float rib = 0.94 + 0.06 * sin(seamU * 17.6);
          diffuseColor.rgb *= seam * rib * (0.94 + 0.08 * wallRoughTex);
        } else if (surfKind > 0.5) {
          // Authentic Japanese Kawara Clay Tile Pitched Roof (瓦屋根)
          isKawara = 1.0;
          float roofU = vWallUv.x;
          float roofV = abs(vWallUv.y);
          // 0.30m tile width across slope, 0.32m row overlap downhill
          float wave = sin(roofU * 20.94);
          float tileRib = 0.81 + 0.19 * (wave * 0.5 + 0.5);
          float rowFrac = fract(roofV * 3.12);
          float rowStep = 0.78 + 0.22 * smoothstep(0.0, 0.20, rowFrac);
          float tileVar = 0.92 + 0.10 * hashCell(vec2(floor(roofU * 3.33), floor(roofV * 3.12) + seedIdx));
          float grime = 0.92 + 0.10 * wallRoughTex;
          diffuseColor.rgb *= tileRib * rowStep * tileVar * grime;
        } else {
          // Exterior wall facade
          float uM = max(0.0, vWallUv.x);
          float vM = max(0.0, vWallUv.y);
          float floorH = (styleId > 1.5 && styleId < 2.5) || styleId > 3.5 ? 3.45 : 3.15;
          float vScaled = vM / floorH;
          float floorIdx = floor(vScaled + 0.0001);
          float fY = clamp(vScaled - floorIdx, 0.0, 1.0);

          // Precast architectural panel joints + fine Japanese ceramic tile mortar grid (目地)
          float panelJointX = smoothstep(0.0, 0.024, fract(uM * 0.48));
          float panelJointY = smoothstep(0.0, 0.020, fY);
          float isTiled = step(0.35, fract(bSeed * 11.7)) * step(0.5, styleId);
          float tileGridX = smoothstep(0.0, 0.055, fract(uM * 2.2));
          float tileGridY = smoothstep(0.0, 0.075, fract(vM * 4.5));
          float tileMortar = mix(1.0, 0.90 + 0.10 * min(tileGridX, tileGridY), isTiled * 0.85);
          float corniceHighlight = 1.0 + 0.07 * smoothstep(0.955, 0.99, fY);
          float slabShadow = 1.0 - 0.12 * smoothstep(0.895, 0.955, fY);
          float microTone = 0.92 + 0.13 * wallRoughTex;
          diffuseColor.rgb *= (0.91 + 0.09 * panelJointX * panelJointY) * tileMortar * corniceHighlight * slabShadow * microTone;

          // Crisp dark sidewalk-contact AO crease (actual sidewalk sits at vM ≈ 0.35m above sunk wall base)
          float contactCrease = mix(0.50, 1.0, smoothstep(0.32, 1.05, vM));
          float lowFade = mix(0.91, 1.0, smoothstep(1.05, 2.5, vM));
          // Under-eave / under-parapet shadow band at top of walls
          float topShadowBand = mix(1.0, 0.65, smoothstep(max(0.0, bHeight - 1.05), bHeight, vM));
          diffuseColor.rgb *= contactCrease * lowFade * topShadowBand;

          if (styleId > 2.5 && styleId < 3.5) {
            // Traditional temple/kura plaster & dark structural timber columns/wainscoting
            float pillar = step(0.09, fract(uM / 3.2));
            float beam = 1.0 - step(0.88, fY) * step(fY, 0.96);
            float wainscot = step(1.15, vM);
            vec3 timberCol = vec3(0.16, 0.10, 0.07);
            diffuseColor.rgb = mix(timberCol, diffuseColor.rgb, pillar * wainscot * beam);
          } else {
            float colW = (styleId > 1.5) ? 2.35 : 2.85;
            float uScaled = uM / colW;
            float colIdx = floor(uScaled + 0.0001);
            float fX = clamp(uScaled - colIdx, 0.0, 1.0);

            bool isFirstFloorShop = (floorIdx < 0.5) && (styleId > 0.5) && (bHeight > 4.2);
            if (isFirstFloorShop) {
              float pilasterMask = step(0.055, fX) * step(fX, 0.945);
              float windowTop = 0.77;
              float frameY = step(0.04, fY) * step(fY, windowTop);
              float bayOpen = step(0.082, fX) * step(fX, 0.918) * step(0.065, fY) * step(fY, windowTop - 0.025);
              float shopHash = hashCell(vec2(colIdx + seedIdx * 2.0, seedIdx));

              // < 6% closed corrugated steel shutters; 94%+ OPEN DAYTIME STOREFRONTS!
              bool useShutter = (styleId < 1.5) && (fract(bSeed * 19.3 + colIdx * 0.37) < 0.055);
              if (useShutter) {
                shutterMask = bayOpen;
                float slat = 0.84 + 0.16 * sin(vM * 58.0);
                vec3 shCol = mix(vec3(0.32, 0.34, 0.37), vec3(0.20, 0.22, 0.25), step(0.5, shopHash)) * slat;
                diffuseColor.rgb = mix(diffuseColor.rgb, shCol, shutterMask);
                metalFrameMask = max(0.0, pilasterMask * frameY - shutterMask);
              } else {
                // Crisp dark aluminum door mullions + upper transom bar
                float mullionV = step(0.490, fX) * step(fX, 0.510);
                float sideMul = step(0.232, fX) * step(fX, 0.246) + step(0.754, fX) * step(fX, 0.768);
                float transomBar = step(0.618, fY) * step(fY, 0.638);
                float anyMul = clamp(max(mullionV, max(sideMul, transomBar)), 0.0, 1.0);
                shopGroundMask = bayOpen * (1.0 - anyMul);
                metalFrameMask = max(0.0, pilasterMask * frameY - shopGroundMask);

                // Open daytime storefront interior depth: ceiling light strip, counter & shelf silhouettes, glass diagonal sheen
                float coolStore = step(0.68, shopHash);
                float ceilStrip = exp(-pow((fY - 0.685) / 0.032, 2.0)) * (0.4 + 0.6 * smoothstep(0.10, 0.20, fX) * smoothstep(0.90, 0.80, fX));
                float shelfHeight = 0.26 + 0.09 * sin(colIdx * 4.1 + fX * 14.0);
                float shelfSil = smoothstep(shelfHeight + 0.02, shelfHeight - 0.03, fY) * (0.45 + 0.55 * step(0.08, fract(fX * 4.5)));
                float counterBar = smoothstep(0.24, 0.20, fY) * smoothstep(0.22, 0.28, fX) * smoothstep(0.78, 0.72, fX);
                float depthGrad = smoothstep(0.07, 0.60, fY);
                vec3 warmInt = vec3(0.72, 0.48, 0.20) * (0.58 + 0.42 * depthGrad);
                vec3 coolInt = vec3(0.62, 0.74, 0.86) * (0.62 + 0.38 * depthGrad);
                vec3 shopLit = mix(warmInt, coolInt, coolStore);
                // Add dark counter & display shelf silhouettes inside the bright bay
                shopLit *= mix(1.0, 0.34, clamp(shelfSil * 0.70 + counterBar * 0.55, 0.0, 0.82));
                // Add crisp overhead LED/fluorescent ceiling light strip
                shopLit += mix(vec3(1.0, 0.88, 0.62), vec3(0.88, 0.95, 1.0), coolStore) * ceilStrip * 0.78;
                // Diagonal sky reflection streak across storefront plate glass
                float diagRefl = smoothstep(0.095, 0.0, abs((fX - fY * 0.75) - 0.22))
                               + 0.55 * smoothstep(0.05, 0.0, abs((fX - fY * 0.75) - 0.58));
                float reflBand = mix(0.12, 0.42, smoothstep(0.18, 0.72, fY));
                vec3 shopGlassCol = mix(shopLit, vec3(0.68, 0.76, 0.84), clamp(diagRefl * 0.46 + reflBand * 0.28, 0.0, 0.68));
                vec3 shopDay = mix(shopGlassCol * 0.82, shopGlassCol, 0.65);
                vec3 shopColor = mix(shopDay, shopLit * 1.15, 0.20 + 0.80 * uNightMix);
                diffuseColor.rgb = mix(diffuseColor.rgb, shopColor, shopGroundMask * 0.96);
                procGlow += shopLit * shopGroundMask * (0.14 + 0.88 * uNightMix);
              }

              // Dark anodized aluminum storefront framing
              vec3 sFrameCol = mix(vec3(0.045, 0.050, 0.060), vec3(0.11, 0.075, 0.055), step(0.65, fract(bSeed * 7.3)));
              diffuseColor.rgb = mix(diffuseColor.rgb, sFrameCol, metalFrameMask);

              // Clean architectural lintel / transom fascia band above 1F entrance
              float fasciaBand = step(0.77, fY) * step(fY, 0.94);
              vec3 fCol = mix(vec3(0.18, 0.14, 0.12), vec3(0.10, 0.15, 0.24), fract(bSeed * 13.7));
              diffuseColor.rgb = mix(diffuseColor.rgb, fCol, fasciaBand * 0.78);
              float lintelLip = step(0.755, fY) * step(fY, 0.778);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.45, 0.49), lintelLip * pilasterMask * 0.75);
              float awningShadow = smoothstep(0.62, 0.77, fY);
              diffuseColor.rgb *= mix(1.0, 0.68, awningShadow * max(shopGroundMask, shutterMask));
            } else {
              float winMarginX = (styleId > 1.5) ? 0.14 : 0.23;
              float winBottom = (styleId > 1.5) ? 0.20 : 0.30;
              float winTop = (styleId > 1.5) ? 0.84 : 0.77;

              // Outer deep architectural reveal cutout + bright anodized aluminum inner sash (サッシ)
              float outerReveal = step(winMarginX - 0.036, fX) * step(fX, 1.0 - winMarginX + 0.036) *
                                  step(winBottom - 0.028, fY) * step(fY, winTop + 0.032);
              float sashOuter = step(winMarginX - 0.012, fX) * step(fX, 1.0 - winMarginX + 0.012) *
                                step(winBottom - 0.008, fY) * step(fY, winTop + 0.008);
              float wMask = step(winMarginX + 0.012, fX) * step(fX, 1.0 - winMarginX - 0.012) *
                            step(winBottom + 0.014, fY) * step(fY, winTop - 0.014);
              float mullionV = step(0.484, fX) * step(fX, 0.516) * wMask;
              float mullionH = (styleId > 1.5) ? step(0.56, fY) * step(fY, 0.585) * wMask : 0.0;
              float mullions = max(mullionV, mullionH);

              float revealShadow = clamp(outerReveal - sashOuter, 0.0, 1.0);
              metalFrameMask = clamp(sashOuter - wMask + mullions, 0.0, 1.0);
              glassMask = clamp(wMask - mullions, 0.0, 1.0);

              // Razor-sharp outer reveal shadow (recessed masonry opening)
              diffuseColor.rgb *= mix(1.0, 0.38, revealShadow);

              // Projecting concrete/stone window sill + crisp underside shadow + rain streaks below sill corners
              float sillBand = step(winMarginX - 0.048, fX) * step(fX, 1.0 - winMarginX + 0.048) *
                               step(winBottom - 0.062, fY) * step(fY, winBottom - 0.024);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.18 + vec3(0.05), sillBand * 0.85);
              diffuseColor.rgb *= 1.0 - 0.30 * step(winMarginX - 0.042, fX) * step(fX, 1.0 - winMarginX + 0.042) *
                                  step(winBottom - 0.092, fY) * step(fY, winBottom - 0.060);
              float dripEdge = (exp(-pow((fX - (winMarginX - 0.015)) / 0.032, 2.0)) + exp(-pow((fX - (1.0 - winMarginX + 0.015)) / 0.032, 2.0)))
                             * smoothstep(max(0.0, winBottom - 0.30), winBottom - 0.06, fY) * step(fY, winBottom - 0.05);
              diffuseColor.rgb *= 1.0 - 0.18 * clamp(dripEdge, 0.0, 1.0);

              // Bright Japanese anodized silver-aluminum sash frame (サッシ) with dark outer contrast
              vec3 frameCol = (styleId > 1.5) ? vec3(0.32, 0.35, 0.39) : vec3(0.46, 0.48, 0.52);
              diffuseColor.rgb = mix(diffuseColor.rgb, frameCol, metalFrameMask);

              float roomHash = hashCell(vec2(colIdx + seedIdx, floorIdx * 3.0 + seedIdx));
              float roomTone = hashCell(vec2(colIdx * 2.0 + 7.0, floorIdx + seedIdx));

              float projX = dot(viewDirW, wallRight);
              float projY = viewDirW.y;
              float innerU = clamp((fX - winMarginX) / max(0.05, 1.0 - 2.0 * winMarginX), 0.0, 1.0);
              float innerV = clamp((fY - winBottom) / max(0.05, winTop - winBottom), 0.0, 1.0);
              float pU = clamp(innerU - projX * 0.18, 0.0, 1.0);
              float pV = clamp(innerV - projY * 0.16, 0.0, 1.0);
              float roomCeiling = smoothstep(0.76, 0.96, pV);
              float roomFloor = smoothstep(0.22, 0.02, pV);

              // Crisp horizontal venetian blinds (real slats) on ~46% of windows
              float hasBlind = step(0.54, roomTone);
              float blindDrop = 0.44 + 0.36 * fract(roomHash * 3.7);
              float blindZone = hasBlind * step(blindDrop, innerV);
              float blindSlats = 0.72 + 0.28 * sin(innerV * 58.0);

              // Sharp sky-horizon glass reflection (bright silver-celeste sky above darker city silhouette!)
              float fresnel = pow(1.0 - clamp(abs(dot(wNorm, viewDirW)), 0.0, 1.0), 2.8);
              float horizonLine = 0.38 + 0.06 * sin(colIdx * 2.3 + floorIdx * 1.1);
              float skyBand = smoothstep(horizonLine - 0.04, horizonLine + 0.05, innerV);
              vec3 reflGround = vec3(0.045, 0.055, 0.072);
              vec3 reflSky = mix(vec3(0.52, 0.60, 0.68), vec3(0.28, 0.40, 0.54), clamp((innerV - horizonLine) * 1.2, 0.0, 1.0));
              vec3 crispRefl = mix(reflGround, reflSky, skyBand);
              float diagStreak = smoothstep(0.11, 0.0, abs((innerU - innerV * 0.85) - 0.15)) * 0.26;
              vec3 darkRoom = mix(vec3(0.025, 0.032, 0.045), vec3(0.09, 0.11, 0.14), 0.45 + 0.35 * roomCeiling - 0.15 * roomFloor);
              vec3 dayGlass = mix(darkRoom, crispRefl, 0.62 + 0.28 * fresnel) + vec3(0.42, 0.48, 0.56) * diagStreak * (1.0 - blindZone * 0.65);
              dayGlass = mix(dayGlass, vec3(0.38, 0.37, 0.34) * blindSlats, blindZone * 0.58);

              // Sharp 4-sided window-recess AO
              float recessTop = smoothstep(1.0, 0.78, innerV);
              float recessSides = smoothstep(0.0, 0.12, innerU) * smoothstep(1.0, 0.88, innerU);
              float recessBot = smoothstep(0.0, 0.08, innerV);
              float recessAo = recessTop * recessSides * mix(0.84, 1.0, recessBot);
              dayGlass *= mix(0.44, 1.0, recessAo);
              dayGlass *= (0.88 + 0.22 * roomTone);
              diffuseColor.rgb = mix(diffuseColor.rgb, dayGlass, glassMask * 0.96);

              float litThreshold = (styleId < 0.5) ? 0.56 : 0.38;
              float isLit = step(litThreshold, roomHash);
              vec3 nightRoomCol = mix(vec3(1.0, 0.79, 0.46), vec3(0.72, 0.88, 1.0), step(0.68, roomTone));
              float interiorGrad = (0.70 + 0.30 * (1.0 - pV)) * (0.85 + 0.15 * sin(pU * 3.14159));
              interiorGrad *= mix(1.0, 0.48 * blindSlats, blindZone);
              procGlow += nightRoomCol * interiorGrad * glassMask * isLit * uNightMix * 0.96;
            }
          }
        }

        // Apply pre-baked ambient occlusion with GTA IV warm-sunlit / cool-slate split-tone contrast
        vec3 aoSplitTint = mix(vec3(0.88, 0.93, 1.02), vec3(1.03, 1.0, 0.95), smoothstep(0.48, 0.92, bakedAo));
        diffuseColor.rgb *= pow(bakedAo, 1.18) * aoSplitTint;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float isGlassPane = max(glassMask, shopGroundMask);
        float wallRough = clamp(0.68 + wallRoughTex * 0.26, 0.64, 0.94);
        roughnessFactor = isKawara > 0.5 ? 0.62 : (isMetalSeam > 0.5 ? 0.42 : wallRough);
        roughnessFactor = mix(roughnessFactor, 0.36, max(metalFrameMask, shutterMask * 0.65));
        roughnessFactor = mix(roughnessFactor, 0.11, isGlassPane);`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        float isGlassMetal = max(glassMask, shopGroundMask);
        metalnessFactor = isMetalSeam > 0.5 ? 0.48 : (isKawara > 0.5 ? 0.06 : metalnessFactor);
        metalnessFactor = mix(metalnessFactor, 0.50, max(metalFrameMask, shutterMask * 0.5));
        metalnessFactor = mix(metalnessFactor, 0.58, isGlassMetal);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (isKawara > 0.5) {
          // Analytic slope-aligned Japanese kawara tile rib & overlap step normal relief
          float ribSlope = cos(vWallUv.x * 20.94) * 0.26;
          float rowFrac = fract(abs(vWallUv.y) * 3.12);
          float stepSlope = rowFrac < 0.18 ? -0.28 : 0.04;
          vec3 rRight = length(cross(vec3(0.0, 1.0, 0.0), vWorldNorm)) > 0.05
            ? normalize(cross(vec3(0.0, 1.0, 0.0), vWorldNorm))
            : vec3(1.0, 0.0, 0.0);
          vec3 rDown = normalize(cross(vWorldNorm, rRight));
          vec3 wN = normalize(normalize(vWorldNorm) + rRight * ribSlope + rDown * stepSlope);
          normal = normalize(mat3(viewMatrix) * wN);
        } else if (isMetalSeam > 0.5) {
          float seamSlope = sin(vWallUv.x * 17.6) * 0.18;
          vec3 rRight = length(cross(vec3(0.0, 1.0, 0.0), vWorldNorm)) > 0.05
            ? normalize(cross(vec3(0.0, 1.0, 0.0), vWorldNorm))
            : vec3(1.0, 0.0, 0.0);
          vec3 wN = normalize(normalize(vWorldNorm) + rRight * seamSlope);
          normal = normalize(mat3(viewMatrix) * wN);
        } else if (vSurfType < 0.5 && vWallUv.y >= -0.01) {
          float isFlatGlass = max(glassMask, shopGroundMask);
          vec3 fN = texture2D(uFacadeNor, vWallUv * 0.22).rgb * 2.0 - 1.0;
          float fStr = (1.0 - isFlatGlass) * (1.0 - metalFrameMask) * 0.44;
          vec3 wN = normalize(vWorldNorm);
          vec3 tRight = length(cross(vec3(0.0, 1.0, 0.0), wN)) > 0.05
            ? normalize(cross(vec3(0.0, 1.0, 0.0), wN))
            : vec3(1.0, 0.0, 0.0);
          vec3 wPerturbed = normalize(wN + tRight * (fN.x * fStr) + vec3(0.0, fN.y * fStr, 0.0));
          normal = normalize(mat3(viewMatrix) * wPerturbed);
        }`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += procGlow;`
      );
  };

  // 10. Storefront Fallback Signage Material (Day + Glowing Night Backlight)
  const signageMaterial = new THREE.MeshStandardMaterial({
    map: signageAtlas,
    emissiveMap: signageAtlas,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.18,
    roughness: 0.36,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });

  // 11. Structural Dark Steel Brackets / Poles / Awning Frames
  const metalDetailMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.62,
  });

  // 12. Animated Cloth Material for Noren Curtains (暖簾), Nobori Flags (のぼり旗), and Awnings (軒先テント)
  const fabricSwayMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  fabricSwayMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSwayWeight;
        uniform float uTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aSwayWeight > 0.001) {
          float phase = position.x * 0.85 + position.z * 0.72 + position.y * 1.1;
          float gust = sin(uTime * 2.2 + phase) * 0.055 + sin(uTime * 3.9 + phase * 1.7) * 0.018;
          transformed.x += gust * aSwayWeight;
          transformed.z += cos(uTime * 1.8 + phase) * 0.042 * aSwayWeight;
        }`
      );
  };

  // 13. Recessed 3D Glass Storefront Entrance Panel Material (under every real Sano POI fascia sign)
  const shopfrontMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    map: shopfrontTex,
    emissiveMap: shopfrontTex,
    emissive: new THREE.Color('#ffe8bc'),
    emissiveIntensity: 1.0,
    roughness: 0.14,
    metalness: 0.42,
    envMapIntensity: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  shopfrontMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uNightMix = sharedUniforms.uNightMix;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uNightMix;`)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= mix(0.26, 0.96, uNightMix);`
      );
  };

  return {
    sharedUniforms,
    groundMaterial,
    roadMaterial,
    sidewalkMaterial,
    curbMaterial,
    tactileMaterial,
    parkingMaterial,
    parkingSignMaterial,
    crosswalkMaterial,
    buildingMaterial,
    signageMaterial,
    metalDetailMaterial,
    fabricSwayMaterial,
    shopfrontMaterial,
    signageAtlas,
    mapsynthTextures,
    createPoiSignAtlas: (pois) => createPoiSignAtlas(pois, sharedUniforms),
  };
}
