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
  if (ctx) {
    ctx.fillStyle = hexColor;
    ctx.fillRect(0, 0, 4, 4);
  }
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
 * Shared MapSynth WebP texture pool ensuring each .webp image is fetched and
 * uploaded as a single THREE.Source across materials, landmarks, corridors,
 * and props. Variants with distinct UV repeats reuse the exact same Source.
 * All pooled textures carry `userData.sharedPool = true`, `userData.shared = true`,
 * and `userData.preserveOnDispose = true` so `disposeObject3DDeep` never destroys them.
 */
const _mapSynthBaseCache = new Map();
const _mapSynthVariantCache = new Map();
let _mapSynthLoadCallCount = 0;

function normalizeMapSynthFilename(filename) {
  const raw = String(filename || '')
    .trim()
    .replace(/\\/g, '/');
  const stripped = raw
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/^textures\/mapsynth\//i, '');
  return stripped || 'facade_diff.webp';
}

function selectMapSynthFallback(canonicalName) {
  const lower = canonicalName.toLowerCase();
  if (lower.includes('_nor')) return FALLBACK_NORMAL_CANVAS;
  if (lower.includes('_rough')) return FALLBACK_ROUGH_CANVAS;
  if (lower.includes('paver')) return FALLBACK_PAVER_CANVAS;
  if (lower.includes('grass')) return FALLBACK_GRASS_CANVAS;
  if (lower.includes('bark')) return FALLBACK_BARK_CANVAS;
  return FALLBACK_DIFF_CANVAS;
}

function tagSharedPoolTexture(tex, meta = {}) {
  tex.userData = {
    ...(tex.userData || {}),
    sharedPool: true,
    shared: true,
    preserveOnDispose: true,
    ...meta,
  };
  return tex;
}

function sanitizeRepeat(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function formatRepeatKey(val) {
  return String(Number(val.toFixed(4)));
}

function ensureMapSynthBaseEntry(canonicalName, srgb, fallbackFactory, anisotropy = 4) {
  const existing = _mapSynthBaseCache.get(canonicalName);
  if (existing) return existing;

  const safeAniso = Math.min(Math.max(1, Number(anisotropy) || 4), 8);
  const url = `textures/mapsynth/${canonicalName}`;
  const chosenFallback = fallbackFactory || selectMapSynthFallback(canonicalName);
  const baseTex = new THREE.Texture(chosenFallback());
  baseTex.wrapS = THREE.RepeatWrapping;
  baseTex.wrapT = THREE.RepeatWrapping;
  baseTex.repeat.set(1, 1);
  baseTex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  baseTex.anisotropy = safeAniso;
  baseTex.name = `mapsynth:${canonicalName}`;
  tagSharedPoolTexture(baseTex, {
    mapsynthFile: canonicalName,
    mapsynthUrl: url,
    repeatX: 1,
    repeatY: 1,
    isColor: Boolean(srgb),
  });
  baseTex.needsUpdate = true;

  const entry = {
    canonicalName,
    url,
    texture: baseTex,
    source: baseTex.source,
    baseSrgb: Boolean(srgb),
    anisotropy: safeAniso,
    loaded: false,
    failed: false,
    variants: new Set([baseTex]),
  };
  _mapSynthBaseCache.set(canonicalName, entry);

  _mapSynthLoadCallCount += 1;
  sharedImageLoader.load(
    url,
    (img) => {
      entry.loaded = true;
      entry.texture.image = img;
      if (entry.source) {
        entry.source.data = img;
        entry.source.needsUpdate = true;
      }
      for (const variant of entry.variants) {
        variant.needsUpdate = true;
      }
    },
    undefined,
    () => {
      entry.failed = true;
      // Retain neutral fallback silently if asset fails to load
    },
  );

  return entry;
}

/**
 * Returns a pooled MapSynth WebP texture sharing a single underlying image fetch
 * and `THREE.Source` per canonical filename. Identical `(filename, repeatX, repeatY, isColor)`
 * calls return the exact same `THREE.Texture` instance.
 */
export function getSharedMapSynthTexture(filename, repeatX = 1, repeatY = 1, isColor = true) {
  const canonicalName = normalizeMapSynthFilename(filename);
  const rx = sanitizeRepeat(repeatX);
  const ry = sanitizeRepeat(repeatY);
  const srgb = Boolean(isColor);

  const entry = ensureMapSynthBaseEntry(canonicalName, srgb, undefined, 4);
  if (rx === 1 && ry === 1 && srgb === entry.baseSrgb) {
    return entry.texture;
  }

  const variantKey = `${canonicalName}|${formatRepeatKey(rx)}|${formatRepeatKey(ry)}|${srgb ? 1 : 0}`;
  const cached = _mapSynthVariantCache.get(variantKey);
  if (cached) return cached;

  const variant = entry.texture.clone();
  variant.source = entry.source;
  variant.wrapS = THREE.RepeatWrapping;
  variant.wrapT = THREE.RepeatWrapping;
  variant.repeat.set(rx, ry);
  variant.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  variant.anisotropy = entry.anisotropy;
  variant.name = `mapsynth:${canonicalName}:${formatRepeatKey(rx)}x${formatRepeatKey(ry)}`;
  tagSharedPoolTexture(variant, {
    mapsynthFile: canonicalName,
    mapsynthUrl: entry.url,
    repeatX: rx,
    repeatY: ry,
    isColor: srgb,
  });
  variant.needsUpdate = true;

  _mapSynthVariantCache.set(variantKey, variant);
  entry.variants.add(variant);
  return variant;
}

/**
 * Returns diagnostic counters for the shared MapSynth WebP texture pool.
 */
export function getMapSynthPoolStats() {
  return {
    baseCount: _mapSynthBaseCache.size,
    variantCount: _mapSynthVariantCache.size,
    loadCalls: _mapSynthLoadCallCount,
    keys: Array.from(_mapSynthBaseCache.keys()),
    variantKeys: Array.from(_mapSynthVariantCache.keys()),
  };
}

/**
 * Creates a repeat-wrapped Texture backed by the shared MapSynth pool so Frame 0
 * never renders black or invalid normals while the .webp loads, with zero duplicate loads.
 */
function loadMapSynthTexture(
  relativeUrl,
  { srgb = false, fallbackFactory = FALLBACK_DIFF_CANVAS, anisotropy = 4 } = {},
) {
  const canonicalName = normalizeMapSynthFilename(relativeUrl);
  const entry = ensureMapSynthBaseEntry(canonicalName, srgb, fallbackFactory, anisotropy);
  if (Boolean(srgb) === entry.baseSrgb) {
    return entry.texture;
  }
  return getSharedMapSynthTexture(canonicalName, 1, 1, srgb);
}

function createCrosswalkTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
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
  if (!dCtx || !nCtx) {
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
  if (!ctx) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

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
  if (!ctx) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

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
  ctx.fillRect(0, 0, w, 12); // Top header
  ctx.fillRect(0, h - 18, w, 18); // Kickplate
  ctx.fillRect(0, 0, 12, h); // Left jamb
  ctx.fillRect(w - 12, 0, 12, h); // Right jamb
  ctx.fillRect(178, 0, 10, h); // Door left stile
  ctx.fillRect(324, 0, 10, h); // Door right stile
  ctx.fillRect(253, 52, 6, h - 52); // Center double-door seam
  ctx.fillRect(0, 50, w, 8); // Horizontal transom bar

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
  if (!ctx) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
  const cellW = 256;
  const cellH = 256;

  const signs = [
    {
      bg: '#9e1f1c',
      fg: '#fff8e8',
      accent: '#f0b942',
      sub: '青竹手打ち',
      main: '佐野らーめん',
      shop: '城 山 亭',
      badge: '名物',
      style: 'ramen',
    },
    {
      bg: '#c95b16',
      fg: '#fffdf7',
      accent: '#ffe066',
      sub: '揚げたて秘伝ソース',
      main: '名物いもフライ',
      shop: '蔵 町 屋',
      badge: '佐野',
      style: 'snack',
    },
    {
      bg: '#1d3257',
      fg: '#f7f4ec',
      accent: '#e5b84b',
      sub: '創業昭和三十二年',
      main: '手打ち中華そば',
      shop: '大町万里軒',
      badge: '自家製麺',
      style: 'ramen',
    },
    {
      bg: '#7b2323',
      fg: '#fcf5e3',
      accent: '#f4c762',
      sub: '参拝みやげ・甘味',
      main: '厄除けだんご',
      shop: '惣宗茶屋',
      badge: '名代',
      style: 'trad',
    },

    {
      bg: '#f5efe2',
      fg: '#231c18',
      accent: '#b82925',
      sub: '青竹麺・手作り餃子',
      main: '佐野名物食堂',
      shop: '駅前本店',
      badge: '営業中',
      style: 'light',
    },
    {
      bg: '#262423',
      fg: '#fef9ee',
      accent: '#e88b25',
      sub: '佐野黒からあげ',
      main: 'いもフライ本舗',
      shop: '殿町商店',
      badge: 'お持帰り',
      style: 'snack',
    },
    {
      bg: '#8a2c17',
      fg: '#fff8ec',
      accent: '#f3cf7a',
      sub: '春日岡銘菓',
      main: '厄除けまんじゅう',
      shop: '大 師 庵',
      badge: '謹製',
      style: 'trad',
    },
    {
      bg: '#234a3c',
      fg: '#f6f8f4',
      accent: '#d8b45c',
      sub: '自家焙煎珈琲・甘味',
      main: '例幣使茶房',
      shop: 'SANO CAFE',
      badge: 'OPEN',
      style: 'cafe',
    },

    {
      bg: '#163d73',
      fg: '#ffffff',
      accent: '#4cc3ff',
      sub: 'STATION HOTEL',
      main: 'ホテル佐野プラザ',
      shop: 'SANO PLAZA',
      badge: 'P有',
      style: 'corp',
    },
    {
      bg: '#0f6a4b',
      fg: '#ffffff',
      accent: '#ffde59',
      sub: '処方せん・くすり',
      main: '佐野駅前薬局',
      shop: 'DRUG & CARE',
      badge: '調剤',
      style: 'corp',
    },
    {
      bg: '#4e2e1e',
      fg: '#fbf3e4',
      accent: '#d99b38',
      sub: '栃木地酒・特産品',
      main: '蔵の街物産館',
      shop: 'おみやげ処',
      badge: '名産',
      style: 'trad',
    },
    {
      bg: '#b3241e',
      fg: '#ffffff',
      accent: '#ffd859',
      sub: 'あっさり黄金スープ',
      main: '佐野らーめん',
      shop: '絹 川 屋',
      badge: '手打ち',
      style: 'ramen',
    },

    {
      bg: '#1b4a82',
      fg: '#ffffff',
      accent: '#ffd23f',
      sub: '小・中・高 個別指導',
      main: '佐野駅前ゼミ',
      shop: '進学教室',
      badge: '受付中',
      style: 'corp',
    },
    {
      bg: '#2b1d19',
      fg: '#f8eedb',
      accent: '#e0533c',
      sub: '炭火焼鳥・地酒',
      main: '居酒屋 城山',
      shop: 'SHIROYAMA',
      badge: '個室',
      style: 'trad',
    },
    {
      bg: '#1f5e5b',
      fg: '#ffffff',
      accent: '#97e5d7',
      sub: '賃貸・売買・管理',
      main: '佐野ハウジング',
      shop: '駅前不動産',
      badge: '相談無料',
      style: 'corp',
    },
    {
      bg: '#b81d24',
      fg: '#ffffff',
      accent: '#ffe169',
      sub: '佐野駅前通り',
      main: '歳末大売出し',
      shop: 'WINTER SALE',
      badge: '開催中',
      style: 'sale',
    },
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
    ctx.globalAlpha = 0.9;
    ctx.font = '600 16px "Noto Sans JP", sans-serif';
    ctx.fillText(s.sub, x0 + cellW * 0.5, y0 + 82, 200);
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
  return r * 0.299 + g * 0.587 + b * 0.114 > 165;
}

function cleanSignText(str, fallback = '') {
  if (!str) return fallback;
  return (
    String(str)
      .replace(/（[^）]*ストライプ[^）]*）/g, '')
      .replace(/\s+/g, ' ')
      .trim() || fallback
  );
}

function inferPoiSub(poi) {
  if (poi.sign_sub) return String(poi.sign_sub).trim();
  const cat = String(poi.category || '').toLowerCase();
  if (cat.includes('ramen')) return '青竹手打ち 佐野らーめん';
  if (cat.includes('imofry') || cat.includes('imofurai') || cat.includes('street_food'))
    return '佐野名物 いもフライ';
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
  ctx.lineWidth = Math.max(2, Math.round(fSize * 0.1));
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
  const isHeritage =
    cat.includes('heritage') ||
    cat.includes('temple') ||
    cat.includes('shrine') ||
    poi.sign_style === 'wood_carved';
  const isRamen =
    cat.includes('ramen') || /ラーメン|らーめん|中華そば|精養軒|かまだや|藤谷|優華|大師庵|満州園/.test(name);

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
  const fSize = Math.min(Math.round(iw * 0.72), Math.round(stepY * 0.9));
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
    drawVerticalSignCell(
      ctx,
      col * sleeveCW,
      sleeveZoneY + row * sleeveCH,
      sleeveCW,
      sleeveCH,
      n.text,
      n.bg,
      n.fg,
      n.accent,
      true,
    );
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
      /ramen|imofry|bank|hotel|izakaya|convenience|drug|retail|clinic|telecom|cafe|wagashi|sweets|bakery|post|civic/.test(
        cat,
      )
    );
    if (!wantsSleeve) continue;
    const bg = poi.sign_bg_hex || '#1d3257';
    const fg = poi.sign_fg_hex || poi.sign_text_hex || (isLightColor(bg) ? '#1f1c18' : '#fffaf0');
    const accent = poi.accent_hex || (isLightColor(bg) ? '#b82925' : '#e6be58');
    const col = nextSlot % sleeveCols;
    const row = Math.floor(nextSlot / sleeveCols);
    drawVerticalSignCell(
      ctx,
      col * sleeveCW,
      sleeveZoneY + row * sleeveCH,
      sleeveCW,
      sleeveCH,
      name,
      bg,
      fg,
      accent,
      false,
    );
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
        uniform float uNightMix;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Crisp sunlit vibrancy by day, glowing backlit storefront signs at dusk/night
        totalEmissiveRadiance *= mix(0.26, 0.92, uNightMix);`,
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

let _sharedProceduralTexCache = null;

function getSharedProceduralTextures() {
  if (_sharedProceduralTexCache) return _sharedProceduralTexCache;

  const crosswalkTex = tagSharedPoolTexture(createCrosswalkTexture(), { procedural: 'crosswalk' });
  const tactileTex = createTactileTextures();
  tagSharedPoolTexture(tactileTex.diff, { procedural: 'tactile_diff', isColor: true });
  tagSharedPoolTexture(tactileTex.nor, { procedural: 'tactile_nor', isColor: false });
  const parkingSignTex = tagSharedPoolTexture(createParkingSignTexture(), { procedural: 'parking_sign' });
  const shopfrontTex = tagSharedPoolTexture(createShopfrontTexture(), { procedural: 'shopfront' });
  const signageAtlas = tagSharedPoolTexture(createSanoSignageAtlas(), { procedural: 'signage_atlas' });

  _sharedProceduralTexCache = {
    crosswalkTex,
    tactileTex,
    parkingSignTex,
    shopfrontTex,
    signageAtlas,
  };
  return _sharedProceduralTexCache;
}

export function createWorldMaterials() {
  const sharedUniforms = {
    uNightMix: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  // Load real Rust MapSynth PBR maps via relative URLs (works on GitHub Pages subpaths with base: './')
  const mapsynthTextures = {
    asphaltDiff: loadMapSynthTexture('textures/mapsynth/asphalt_diff.webp', {
      srgb: true,
      fallbackFactory: FALLBACK_DIFF_CANVAS,
    }),
    asphaltNor: loadMapSynthTexture('textures/mapsynth/asphalt_nor.webp', {
      srgb: false,
      fallbackFactory: FALLBACK_NORMAL_CANVAS,
    }),
    asphaltRough: loadMapSynthTexture('textures/mapsynth/asphalt_rough.webp', {
      srgb: false,
      fallbackFactory: FALLBACK_ROUGH_CANVAS,
    }),
    paverDiff: loadMapSynthTexture('textures/mapsynth/paver_diff.webp', {
      srgb: true,
      fallbackFactory: FALLBACK_PAVER_CANVAS,
    }),
    paverNor: loadMapSynthTexture('textures/mapsynth/paver_nor.webp', {
      srgb: false,
      fallbackFactory: FALLBACK_NORMAL_CANVAS,
    }),
    paverRough: loadMapSynthTexture('textures/mapsynth/paver_rough.webp', {
      srgb: false,
      fallbackFactory: FALLBACK_ROUGH_CANVAS,
    }),
    facadeDiff: loadMapSynthTexture('textures/mapsynth/facade_diff.webp', {
      srgb: true,
      fallbackFactory: FALLBACK_DIFF_CANVAS,
    }),
    facadeNor: loadMapSynthTexture('textures/mapsynth/facade_nor.webp', {
      srgb: false,
      fallbackFactory: FALLBACK_NORMAL_CANVAS,
    }),
    facadeRough: loadMapSynthTexture('textures/mapsynth/facade_rough.webp', {
      srgb: false,
      fallbackFactory: FALLBACK_ROUGH_CANVAS,
    }),
    grassDiff: loadMapSynthTexture('textures/mapsynth/grass_diff.webp', {
      srgb: true,
      fallbackFactory: FALLBACK_GRASS_CANVAS,
    }),
    grassNor: loadMapSynthTexture('textures/mapsynth/grass_nor.webp', {
      srgb: false,
      fallbackFactory: FALLBACK_NORMAL_CANVAS,
    }),
    barkDiff: loadMapSynthTexture('textures/mapsynth/bark_diff.webp', {
      srgb: true,
      fallbackFactory: FALLBACK_BARK_CANVAS,
    }),
    barkNor: loadMapSynthTexture('textures/mapsynth/bark_nor.webp', {
      srgb: false,
      fallbackFactory: FALLBACK_NORMAL_CANVAS,
    }),
    twillNor: loadMapSynthTexture('textures/mapsynth/twill_nor.webp', {
      srgb: false,
      fallbackFactory: FALLBACK_NORMAL_CANVAS,
    }),
  };

  const { crosswalkTex, tactileTex, parkingSignTex, shopfrontTex, signageAtlas } =
    getSharedProceduralTextures();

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
        varying float vGroundGrassWeight;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGroundWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #ifdef USE_COLOR
          vGroundGrassWeight = smoothstep(0.015, 0.075, color.g - color.r);
        #else
          vGroundGrassWeight = 0.0;
        #endif`,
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
        varying float vGroundGrassWeight;`,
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
        diffuseColor.rgb = mix(cityCol, grassCol, vGroundGrassWeight);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 gNorUv = vGroundWorldPos.xz * 0.14;
        vec2 aNorUv = vGroundWorldPos.xz * 0.24;
        vec3 gN = texture2D(uGrassNor, gNorUv).rgb * 2.0 - 1.0;
        vec3 aN = texture2D(uAsphaltNor, aNorUv).rgb * 2.0 - 1.0;
        vec2 gDelta = mix(aN.xy * 0.22, gN.xy * 0.34, vGroundGrassWeight);
        normal = normalize(normal + mat3(viewMatrix) * vec3(gDelta.x, 0.0, -gDelta.y));`,
      );
  };

  // 2. Procedural Multi-Lane Japanese Road Material
  // Uses vertex attributes:
  //   aRoadMeta  = vec4(lanes, centerType, roadWidth, hasSidewalk * 2.0 + lineMask)
  //     centerType: 0=none (<5.8m or brick_paver), 1=dashed white (5m/5m),
  //                 2=single solid orange-yellow, 3=arterial single solid orange-yellow (+ white dashed lane dividers on lanes>=4),
  //                 4=orange dashed (駅前通り north block), 5=double orange solid (二本黄実線 日光例幣使街道)
  //   aRoadStyle = vec4(surfaceType, xwalkStyle, sideBandMode, overlayKind)
  //     surfaceType : 0=weathered Japanese asphalt, 1=grey herringbone brick pavers (ギオン小路)
  //     xwalkStyle  : 0=white zebra crosswalk, 1=Ekimae two-tone block-paved crosswalk
  //     sideBandMode: 0=none, 1=colored pedestrian shoulder apron (r.shoulderHex), 2=blue bike lane strip (r.bikeLaneHex)
  //     overlayKind : 0=carriageway, 1=zebra/block crosswalk decal, 2=white stop bar decal
  //   color       : vec3 shoulderHex or bikeLaneHex (used when sideBandMode > 0)
  // uv.x = [0..1] across carriageway, uv.y = distAlong in meters
  const roadMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#4d5159'),
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.03,
    envMapIntensity: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  roadMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphaltDiff = { value: mapsynthTextures.asphaltDiff };
    shader.uniforms.uAsphaltNor = { value: mapsynthTextures.asphaltNor };
    shader.uniforms.uAsphaltRough = { value: mapsynthTextures.asphaltRough };
    shader.uniforms.uPaverDiff = { value: mapsynthTextures.paverDiff };
    shader.uniforms.uPaverNor = { value: mapsynthTextures.paverNor };
    shader.uniforms.uNightMix = sharedUniforms.uNightMix;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aRoadMeta;
        attribute vec4 aRoadStyle;
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadStripUv;
        varying vec4 vRoadMeta;
        varying vec4 vRoadStyle;
        varying vec3 vRoadBandColor;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vRoadStripUv = uv;
        vRoadMeta = aRoadMeta;
        vRoadStyle = aRoadStyle;
        #ifdef USE_COLOR
          vRoadBandColor = color.rgb;
        #else
          vRoadBandColor = vec3(0.533, 0.290, 0.275);
        #endif`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uAsphaltDiff;
        uniform sampler2D uAsphaltNor;
        uniform sampler2D uAsphaltRough;
        uniform sampler2D uPaverDiff;
        uniform sampler2D uPaverNor;
        uniform float uNightMix;
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadStripUv;
        varying vec4 vRoadMeta;
        varying vec4 vRoadStyle;
        varying vec3 vRoadBandColor;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Replace Three.js default vertex color multiply with fixed weathered Japanese asphalt base (#4d5159)
        vec3 baseAsphaltTint = diffuse;
        float u = vRoadStripUv.x;
        float distAlong = vRoadStripUv.y;
        float lanes = vRoadMeta.x;
        float centerType = vRoadMeta.y;
        float roadW = max(2.2, vRoadMeta.z);
        float hasSw = step(1.5, vRoadMeta.w);
        float lineMask = clamp(vRoadMeta.w - hasSw * 2.0, 0.0, 1.0);
        float lineEnable = smoothstep(0.15, 0.85, lineMask);

        float surfaceType = vRoadStyle.x;
        float xwalkStyle = vRoadStyle.y;
        float sideBandMode = vRoadStyle.z;
        float overlayKind = vRoadStyle.w;

        vec2 rWorldUv = vRoadWorldPos.xz * 0.28;
        vec3 rGrain = texture2D(uAsphaltDiff, rWorldUv).rgb;
        float grainLin = dot(rGrain, vec3(0.333));
        float grainVal = pow(max(grainLin, 0.0001), 0.4545); // decode sRGB grain (~0.21..0.30)
        float gFactor = clamp(0.88 + (grainVal - 0.26) * 2.0, 0.72, 1.12);
        float paintChip = smoothstep(0.18, 0.30, grainVal);
        float edgeDist = min(u, 1.0 - u) * roadW;

        vec3 whiteCol = vec3(0.86, 0.87, 0.89);
        vec3 orangeCol = vec3(0.83, 0.33, 0.021); // #ea9b28 Japanese amber-orange in linear space

        // --- Overlay decals (crosswalks & stop bars) ---
        if (overlayKind > 1.5) {
          // Crisp white stop bar (停止線, 0.45m wide in left-hand approach lane)
          vec3 stopCol = mix(baseAsphaltTint * gFactor, whiteCol, 0.96 * (0.88 + 0.12 * paintChip));
          diffuseColor.rgb = stopCol;
        } else if (overlayKind > 0.5) {
          // Pedestrian crosswalk: Ekimae two-tone grey/white interlocking block-paved OR crisp white zebra
          float stripePitch = 1.04;
          float acrossM = u * roadW;
          float stripeFrac = fract(acrossM / stripePitch);
          float isStripe = step(0.08, stripeFrac) * step(stripeFrac, 0.62);
          // Leave clean edge margins at curbs
          float edgeClear = step(0.30, edgeDist);
          if (xwalkStyle > 0.5) {
            // Crisp Ekimae two-tone grey/white interlocking block-paved crosswalk (t05701.jpg)
            vec2 pUv = vRoadWorldPos.xz * 0.48;
            float pTex = dot(texture2D(uPaverDiff, pUv).rgb, vec3(0.333));
            float brickJointX = smoothstep(0.0, 0.07, fract(acrossM * 4.5));
            float brickJointY = smoothstep(0.0, 0.07, fract(distAlong * 4.5));
            float mortar = mix(0.76, 1.0, min(brickJointX, brickJointY));
            vec3 lightBlock = vec3(0.68, 0.69, 0.70) * (0.90 + 0.20 * pTex) * mortar;
            vec3 midGreyBlock = vec3(0.24, 0.26, 0.28) * (0.88 + 0.24 * pTex) * mortar;
            diffuseColor.rgb = mix(midGreyBlock, lightBlock, isStripe * edgeClear);
          } else {
            // Crisp white Japanese zebra crosswalk over weathered asphalt
            vec3 bgAsph = baseAsphaltTint * gFactor;
            diffuseColor.rgb = mix(bgAsph, whiteCol, isStripe * edgeClear * 0.95 * (0.88 + 0.12 * paintChip));
          }
        } else if (surfaceType > 0.5) {
          // Full-width grey herringbone interlocking brick paver shared street (ギオン小路, t05704.jpg)
          float bx = vRoadWorldPos.x * 4.2;
          float bz = vRoadWorldPos.z * 4.2;
          float row = floor(bz);
          float stagger = mod(row, 2.0) * 0.5;
          float fx = fract(bx + stagger);
          float fz = fract(bz);
          // Alternating subtle herringbone orientation hint
          float cellHash = fract(sin(dot(vec2(floor(bx + stagger), row), vec2(12.9898, 78.233))) * 437.5453);
          float jointX = smoothstep(0.0, 0.08, fx) * smoothstep(1.0, 0.92, fx);
          float jointZ = smoothstep(0.0, 0.08, fz) * smoothstep(1.0, 0.92, fz);
          float mortar = mix(0.62, 1.0, min(jointX, jointZ));
          vec3 pSample = texture2D(uPaverDiff, vRoadWorldPos.xz * 0.38).rgb;
          float pLum = dot(pSample, vec3(0.299, 0.587, 0.114));
          vec3 brickCol = mix(vec3(0.27, 0.28, 0.30), vec3(0.36, 0.36, 0.37), cellHash);
          brickCol *= (0.86 + 0.32 * pLum) * mortar;
          // Soft gutter darkening at building/curb edges, NO painted centerline
          float edgeAo = mix(0.64, 1.0, smoothstep(0.0, 0.45, edgeDist));
          diffuseColor.rgb = brickCol * edgeAo;
        } else {
          // Standard weathered warm medium-grey Japanese stone-mastic asphalt (#4d5159 sunlit)
          vec3 asphaltCol = baseAsphaltTint * gFactor;

          // Subtle tire-wear longitudinal tracks & oil/dust darkening
          float tireTrack = 0.0;
          if (lanes < 1.5) {
            tireTrack = exp(-pow((u - 0.34) / 0.11, 2.0)) + exp(-pow((u - 0.66) / 0.11, 2.0));
          } else if (lanes < 3.5) {
            tireTrack = exp(-pow((u - 0.18) / 0.08, 2.0)) + exp(-pow((u - 0.33) / 0.08, 2.0))
                      + exp(-pow((u - 0.67) / 0.08, 2.0)) + exp(-pow((u - 0.82) / 0.08, 2.0));
          } else {
            tireTrack = exp(-pow((u - 0.13) / 0.06, 2.0)) + exp(-pow((u - 0.37) / 0.06, 2.0))
                      + exp(-pow((u - 0.63) / 0.06, 2.0)) + exp(-pow((u - 0.87) / 0.06, 2.0));
          }
          tireTrack = clamp(tireTrack, 0.0, 1.0);
          asphaltCol *= mix(1.0, 0.84, tireTrack);

          // Colored pedestrian shoulder apron (e.g. #8c4a46 terracotta-maroon on 例幣使街道, 0.95m wide between curb & white line, t051101.jpg)
          // or blue bike-lane shoulder strip (e.g. #2a77b5 on 仲町通り)
          float shoulderW = 0.0;
          if (sideBandMode > 0.5 && sideBandMode < 1.5) {
            shoulderW = 1.09; // 0.14m drain lip + 0.95m maroon shoulder apron
            float shMask = (1.0 - smoothstep(shoulderW - 0.03, shoulderW + 0.03, edgeDist)) * step(0.10, edgeDist);
            vec3 shCol = vRoadBandColor * clamp(0.96 + (grainVal - 0.26) * 1.4, 0.82, 1.15);
            asphaltCol = mix(asphaltCol, shCol, shMask * 0.94 * lineEnable);
          } else if (sideBandMode >= 1.5) {
            shoulderW = roadW >= 8.5 ? 1.15 : 0.90;
            float bkMask = (1.0 - smoothstep(shoulderW - 0.04, shoulderW + 0.04, edgeDist)) * step(0.22, edgeDist);
            vec3 bkCol = vRoadBandColor * clamp(0.88 + (grainVal - 0.26) * 1.6, 0.74, 1.12);
            asphaltCol = mix(asphaltCol, bkCol, bkMask * 0.86 * lineEnable);
          }

          // Gutter-curb contact crease (lighter on colored pedestrian shoulders so maroon stays rich)
          float aoStrength = (sideBandMode > 0.5 && sideBandMode < 1.5) ? 0.78 : 0.56;
          float aoSpan = (sideBandMode > 0.5 && sideBandMode < 1.5) ? 0.28 : mix(0.32, 0.65, hasSw);
          float gutterAo = mix(aoStrength, 1.0, smoothstep(0.0, aoSpan, edgeDist));
          asphaltCol *= gutterAo;

          // Metric road markings with fwidth() anti-aliasing
          float distCenter = abs(u - 0.5) * roadW;
          float laneCoord = abs(abs(u - 0.5) - 0.25) * roadW;
          float fwCenter = max(0.028, fwidth(distCenter) * 1.10);
          float fwEdge = max(0.028, fwidth(edgeDist) * 1.15);
          float fwLane = max(0.032, fwidth(laneCoord) * 1.25);
          float fwAlong = max(0.10, fwidth(distAlong) * 0.8);

          // Outer white shoulder lines (車道外側線)
          float outerInset = shoulderW > 0.1 ? (shoulderW + 0.08) : (lanes < 1.5 ? 0.20 : 0.36);
          float outerHalfW = lanes < 1.5 ? 0.065 : 0.088;
          float dOuter = abs(edgeDist - outerInset);
          float outerLine = 1.0 - smoothstep(max(0.0, outerHalfW - fwEdge * 0.30), outerHalfW + fwEdge * 0.90, dOuter);

          float centerWhite = 0.0;
          float centerOrange = 0.0;
          float dashPhase = mod(distAlong, 10.0);
          float dashEdge = clamp(fwAlong, 0.14, 0.85);
          float dashMask = smoothstep(0.0, dashEdge, dashPhase) * (1.0 - smoothstep(5.0 - dashEdge, 5.0, dashPhase));
          dashMask = mix(dashMask, 0.65, smoothstep(1.6, 3.8, fwAlong));

          if (centerType > 0.5 && centerType < 1.5) {
            // 1: White dashed centerline (0.16m wide, 5m/5m)
            centerWhite = (1.0 - smoothstep(max(0.0, 0.08 - fwCenter * 0.30), 0.08 + fwCenter * 0.90, distCenter)) * dashMask;
          } else if (centerType >= 1.5 && centerType < 2.5) {
            // 2: Single solid orange-yellow centerline (0.18m wide)
            centerOrange = 1.0 - smoothstep(max(0.0, 0.09 - fwCenter * 0.30), 0.09 + fwCenter * 0.90, distCenter);
          } else if (centerType >= 2.5 && centerType < 3.5) {
            // 3: Arterial single solid orange-yellow + white dashed lane dividers on lanes >= 4
            centerOrange = 1.0 - smoothstep(max(0.0, 0.09 - fwCenter * 0.30), 0.09 + fwCenter * 0.90, distCenter);
            if (lanes >= 3.5) {
              centerWhite = (1.0 - smoothstep(max(0.0, 0.075 - fwLane * 0.30), 0.075 + fwLane * 0.90, laneCoord)) * dashMask;
            }
          } else if (centerType >= 3.5 && centerType < 4.5) {
            // 4: Orange dashed centerline (#ea9b28, 0.16m wide, north 駅前通り)
            centerOrange = (1.0 - smoothstep(max(0.0, 0.085 - fwCenter * 0.30), 0.085 + fwCenter * 0.90, distCenter)) * dashMask;
          } else if (centerType >= 4.5) {
            // 5: Double solid orange centerline (二本黄実線, two 0.16m #ea9b28 lines + 0.24m dark-asphalt center gap -> ±0.20m centers!)
            float fwDual = max(0.018, fwidth(distCenter) * 0.72);
            float dDual = abs(distCenter - 0.20);
            centerOrange = 1.0 - smoothstep(max(0.0, 0.08 - fwDual * 0.25), 0.08 + fwDual * 0.65, dDual);
            // Keep center gap crisp and unmistakably dark even at shallow street-level angles
            float gapMask = 1.0 - smoothstep(0.07, 0.118, distCenter);
            centerOrange *= (1.0 - gapMask * 0.96);
            asphaltCol *= mix(1.0, 0.70, gapMask * lineEnable);
          }

          outerLine *= lineEnable;
          centerWhite *= lineEnable;
          centerOrange *= lineEnable;

          float whitePaint = clamp(max(outerLine, centerWhite), 0.0, 1.0) * (0.86 + 0.14 * paintChip);
          float orangePaint = clamp(centerOrange, 0.0, 1.0) * (0.90 + 0.10 * paintChip);

          vec3 painted = mix(asphaltCol, whiteCol, whitePaint * 0.96);
          painted = mix(painted, orangeCol, orangePaint * 0.98);
          diffuseColor.rgb = painted;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec2 rrUv = vRoadWorldPos.xz * 0.28;
        float rMap = texture2D(uAsphaltRough, rrUv).g;
        if (vRoadStyle.x > 0.5 || (vRoadStyle.w > 0.5 && vRoadStyle.w < 1.5 && vRoadStyle.y > 0.5)) {
          roughnessFactor = clamp(mix(0.74, 0.92, rMap), 0.70, 0.94);
        } else {
          float rU = vRoadStripUv.x;
          float rLanes = vRoadMeta.x;
          float rTire = rLanes < 1.5
            ? exp(-pow((rU - 0.34) / 0.11, 2.0)) + exp(-pow((rU - 0.66) / 0.11, 2.0))
            : exp(-pow((rU - 0.18) / 0.08, 2.0)) + exp(-pow((rU - 0.33) / 0.08, 2.0))
              + exp(-pow((rU - 0.67) / 0.08, 2.0)) + exp(-pow((rU - 0.82) / 0.08, 2.0));
          float rGrainRough = mix(0.82, 0.95, rMap);
          float bareRough = mix(rGrainRough, 0.72, clamp(rTire, 0.0, 1.0));
          bareRough = mix(bareRough, bareRough * 0.68, uNightMix * 0.65);
          roughnessFactor = clamp(bareRough, 0.50, 0.95);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (vRoadStyle.x > 0.5) {
          vec2 pnUv = vRoadWorldPos.xz * 0.38;
          vec3 pnTex = texture2D(uPaverNor, pnUv).rgb * 2.0 - 1.0;
          vec3 worldPn = normalize(vec3(pnTex.x * 0.65, 1.0, -pnTex.y * 0.65));
          normal = normalize(mat3(viewMatrix) * worldPn);
        } else {
          vec2 rnUv = vRoadWorldPos.xz * 0.28;
          vec3 rnTex = texture2D(uAsphaltNor, rnUv).rgb * 2.0 - 1.0;
          vec3 worldRoadN = normalize(vec3(rnTex.x * 0.55, 1.0, -rnTex.y * 0.55));
          normal = normalize(mat3(viewMatrix) * worldRoadN);
        }`,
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
    shader.uniforms.uAsphaltDiff = { value: mapsynthTextures.asphaltDiff };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSwKind;
        varying vec3 vSwWorldPos;
        varying vec2 vSwRibbonUv;
        varying float vSwKind;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSwWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vSwRibbonUv = uv;
        vSwKind = aSwKind;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uPaverDiff;
        uniform sampler2D uPaverNor;
        uniform sampler2D uPaverRough;
        uniform sampler2D uAsphaltDiff;
        varying vec3 vSwWorldPos;
        varying vec2 vSwRibbonUv;
        varying float vSwKind;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Subtle crevice shading at both sidewalk ribbon seams (curb seam + building seam carried in vertex color)
        float edgeSeam = smoothstep(0.0, 0.10, min(vSwRibbonUv.x, 1.0 - vSwRibbonUv.x));
        if (vSwKind > 0.5) {
          // Modern civic boulevard: interlocking Japanese granite sidewalk pavers
          vec2 pUv = vSwWorldPos.xz * 0.34;
          vec3 pCol = texture2D(uPaverDiff, pUv).rgb;
          float pLum = dot(pCol, vec3(0.299, 0.587, 0.114));
          vec3 granCol = mix(vec3(pLum), pCol, 0.36) * 1.18;
          diffuseColor.rgb *= granCol * mix(0.86, 1.0, edgeSeam);
        } else {
          // Historic 例幣使街道, alleys & residential streets: clean weathered light-grey concrete slab (#a8adb3)
          // with subtle 1.2m expansion joints (matching t051101.jpg & t051001.jpg)
          float grain = dot(texture2D(uAsphaltDiff, vSwWorldPos.xz * 0.42).rgb, vec3(0.333));
          float grainVal = pow(max(grain, 0.0001), 0.4545);
          float gMod = clamp(0.95 + (grainVal - 0.26) * 0.65, 0.86, 1.06);
          float alongM = vSwRibbonUv.y * 5.0; // cityManager encodes v * 0.2
          float fwAlong = max(0.015, fwidth(alongM) * 1.1);
          float fwAcross = max(0.015, fwidth(vSwRibbonUv.x) * 1.1);
          float jointAlong = smoothstep(0.012, 0.012 + fwAlong, min(fract(alongM / 1.2), 1.0 - fract(alongM / 1.2)) * 1.2);
          float jointAcross = smoothstep(0.012, 0.012 + fwAcross, abs(vSwRibbonUv.x - 0.5));
          float slabShade = mix(0.76, 1.0, min(jointAlong, mix(0.88, 1.0, jointAcross)));
          diffuseColor.rgb *= gMod * slabShade * mix(0.90, 1.0, edgeSeam);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec2 prUv = vSwWorldPos.xz * 0.34;
        float pRough = texture2D(uPaverRough, prUv).g;
        if (vSwKind > 0.5) {
          roughnessFactor = clamp(mix(0.64, 0.94, pRough), 0.62, 0.94);
        } else {
          roughnessFactor = clamp(mix(0.82, 0.95, pRough), 0.80, 0.96);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (vSwKind > 0.5) {
          vec2 pnUv = vSwWorldPos.xz * 0.34;
          vec3 pnTex = texture2D(uPaverNor, pnUv).rgb * 2.0 - 1.0;
          vec3 worldSwN = normalize(vec3(pnTex.x * 0.68, 1.0, -pnTex.y * 0.68));
          normal = normalize(mat3(viewMatrix) * worldSwN);
        } else {
          normal = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
        }`,
      );
  };
  sidewalkMaterial.customProgramCacheKey = () => 'sidewalk-dual-concrete-paver-v1';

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
        varying float vCurbNormalY;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCurbWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCurbUv = uv;
        vCurbNormalY = abs(objectNormal.y);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uAsphaltDiff;
        uniform sampler2D uAsphaltNor;
        varying vec3 vCurbWorldPos;
        varying vec2 vCurbUv;
        varying float vCurbNormalY;`,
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
        diffuseColor.rgb *= clamp(0.84 + cGrain * 2.4, 0.80, 1.14) * mix(0.76, 1.0, min(jX, jZ)) * faceCrease;`,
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
    roughness: 0.9,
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
        varying vec3 vParkWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vParkWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uAsphaltDiff;
        uniform sampler2D uAsphaltNor;
        varying vec3 vParkWorldPos;`,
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
        diffuseColor.rgb *= mix(gf, 0.96 + 0.04 * gf, isLine);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 pknUv = vParkWorldPos.xz * 0.30;
        vec3 pkn = texture2D(uAsphaltNor, pknUv).rgb * 2.0 - 1.0;
        vec3 worldPkN = normalize(vec3(pkn.x * 0.42, 1.0, -pkn.y * 0.42));
        normal = normalize(mat3(viewMatrix) * worldPkN);`,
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
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(0.10, 0.75, uNightMix);`,
      );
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

  // 9. Unified 12-Archetype Japanese Vernacular Building Shader (Single Draw Call per Chunk!)
  // Vertex attributes expected on merged chunk geometries:
  //   color     : vec3 ortho-calibrated base tint (or darkened soffit/parapet/trim/door/awning color)
  //   aWallUv   : vec2 (uMeters along wall/ridge, vMeters height from base; u>=100/200 encodes sub-patterns)
  //   aBldgMeta : vec4 (legacyStyleId, buildingHeight, bakedAo, buildingSeed)
  //   aSurfType : float (0=side/rear wall, 1=kawara roof, 2=metal roof, 3=flat roof, 4=trim/soffit/HVAC,
  //                      5=primary street wall, 6=block wall/baluster/divider, 7=wood lattice/shutter box,
  //                      8=roller shutter/ribbed totan, 9=fabric awning, 10=3D door/recessed glass)
  //   aArchId   : float (0..11 vernacular archetype ID)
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
        attribute float aArchId;
        varying vec2 vWallUv;
        varying vec4 vBldgMeta;
        varying float vSurfType;
        varying float vArchId;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWallUv = aWallUv;
        vBldgMeta = aBldgMeta;
        vSurfType = aSurfType;
        vArchId = aArchId;
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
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
        varying float vArchId;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;

        float hashCell(vec2 c) {
          vec2 m = mod(floor(c + 0.5), 53.0);
          return fract(sin(dot(m, vec2(12.9898, 78.233))) * 437.5453);
        }`,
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
        int arch = int(floor(vArchId + 0.5));
        // Backward compatibility for negative vWallUv.y
        if (surfKind < 0.5 && vWallUv.y < -0.01) {
          surfKind = (styleId < 0.5 || (styleId > 2.5 && styleId < 3.5)) ? 1.0 : 3.0;
        }

        float glassMask = 0.0;
        float shopGroundMask = 0.0;
        float metalFrameMask = 0.0;
        float shutterMask = 0.0;
        float isKawara = 0.0;
        float isGlazedBlue = 0.0;
        float isMetalSeam = 0.0;
        float isRibbedTotan = 0.0;
        float isFabric = 0.0;
        float isWoodTrim = 0.0;
        float isDoorPanel = 0.0;
        vec3 procGlow = vec3(0.0);

        vec3 wNorm = normalize(vWorldNorm);
        vec3 viewDirW = normalize(cameraPosition - vWorldPos);
        vec3 wallRight = length(cross(vec3(0.0, 1.0, 0.0), wNorm)) > 0.05
          ? normalize(cross(vec3(0.0, 1.0, 0.0), wNorm))
          : vec3(1.0, 0.0, 0.0);
        float wallRoughTex = texture2D(uFacadeRough, abs(vWallUv) * 0.24).g;

        if (surfKind > 9.5) {
          // 10.0: 3D Door / Recessed Glazing Accent
          if (vWallUv.x >= 99.5) {
            // Recessed dark reflective glass pane (balcony patio door / shop insert)
            float uD = vWallUv.x - 100.0;
            float vD = vWallUv.y;
            glassMask = 1.0;
            float fresnelD = pow(1.0 - clamp(abs(dot(wNorm, viewDirW)), 0.0, 1.0), 2.6);
            float laceD = 0.86 + 0.14 * sin(uD * 38.0);
            vec3 skyReflD = mix(vec3(0.06, 0.08, 0.11), vec3(0.46, 0.56, 0.66), clamp(vD * 0.45, 0.0, 1.0));
            vec3 laceColD = vec3(0.66, 0.70, 0.74) * laceD;
            float hasLaceD = step(0.32, fract(bSeed * 13.3));
            vec3 glassD = mix(skyReflD, mix(skyReflD, laceColD, 0.48), hasLaceD);
            glassD = mix(glassD, vec3(0.62, 0.70, 0.78), fresnelD * 0.35);
            // Slim aluminum perimeter border
            float borderD = step(uD, 0.05) + step(vD, 0.05);
            diffuseColor.rgb = mix(glassD, vec3(0.28, 0.30, 0.33), clamp(borderD, 0.0, 1.0));
            metalFrameMask = clamp(borderD, 0.0, 1.0);
          } else {
            // Solid 玄関ドア (wood plank grain or matte dark metal + slim vertical stainless handle + peephole/slit)
            isDoorPanel = 1.0;
            float uD = max(0.0, vWallUv.x);
            float vD = max(0.0, vWallUv.y);
            float plank = 0.90 + 0.10 * sin(uD * 44.0);
            float groove = smoothstep(0.0, 0.03, abs(fract(uD * 6.5) - 0.5));
            float glassSlit = step(0.20, uD) * step(uD, 0.30) * step(0.45, vD) * step(vD, 1.78);
            float handle = step(0.76, uD) * step(uD, 0.80) * step(0.84, vD) * step(vD, 1.32);
            vec3 doorCol = diffuseColor.rgb * plank * mix(0.74, 1.0, groove) * (0.94 + 0.08 * wallRoughTex);
            doorCol = mix(doorCol, vec3(0.16, 0.21, 0.26), glassSlit * 0.85);
            doorCol = mix(doorCol, vec3(0.72, 0.74, 0.76), handle);
            diffuseColor.rgb = doorCol;
            metalFrameMask = handle * 0.9;
            glassMask = glassSlit * 0.8;
          }
        } else if (surfKind > 8.5) {
          // 9.0: Fabric Awning (テント庇) — matte canvas w/ optional crisp retro stripes
          isFabric = 1.0;
          float uA = abs(vWallUv.x);
          float useStripes = step(0.55, fract(bSeed * 17.3));
          float stripe = step(0.5, fract(uA / 0.48));
          vec3 cream = vec3(0.88, 0.85, 0.78);
          diffuseColor.rgb = mix(diffuseColor.rgb, cream, useStripes * stripe * 0.92);
          diffuseColor.rgb *= (0.92 + 0.10 * wallRoughTex);
        } else if (surfKind > 7.5) {
          // 8.0: Metal Roller Shutter (u<100) OR Vertical Ribbed 角波板/トタン Wall (u>=100)
          if (vWallUv.x >= 99.5) {
            isRibbedTotan = 1.0;
            float uT = vWallUv.x - 100.0;
            float vT = max(0.0, vWallUv.y);
            // 0.11m vertical rib wave
            float wave = sin(uT * 57.12);
            float ribShade = 0.86 + 0.14 * (wave * 0.5 + 0.5);
            // Subtle rust/rain streaking from parapet coping and bottom splash
            float streakHash = hashCell(vec2(floor(uT * 3.8), seedIdx));
            float topStreak = smoothstep(max(0.0, bHeight - 1.2), bHeight + 1.2, vT) * streakHash;
            float botStreak = (1.0 - smoothstep(0.0, 0.85, vT)) * (0.4 + 0.6 * streakHash);
            vec3 rustCol = vec3(0.24, 0.13, 0.08);
            float rustAmt = clamp((topStreak * 0.34 + botStreak * 0.28) * step(0.25, fract(bSeed * 9.7)), 0.0, 0.45);
            diffuseColor.rgb = mix(diffuseColor.rgb * ribShade, rustCol, rustAmt);
            diffuseColor.rgb *= (0.94 + 0.10 * wallRoughTex);
          } else {
            // Horizontal slatted steel roller shutter (シャッター, pitch 0.065m)
            shutterMask = 1.0;
            float slat = 0.80 + 0.20 * sin(vWallUv.y * 96.6);
            float botGrime = mix(0.68, 1.0, smoothstep(0.0, 0.55, vWallUv.y));
            float botBar = smoothstep(0.09, 0.11, vWallUv.y);
            diffuseColor.rgb *= slat * botGrime * mix(0.55, 1.0, botBar) * (0.93 + 0.10 * wallRoughTex);
          }
        } else if (surfKind > 6.5) {
          // 7.0: Wood Lattice (千本格子, u<100) OR Horizontal Storm-Shutter Box (雨戸袋, u>=100)
          isWoodTrim = 1.0;
          if (vWallUv.x >= 99.5) {
            float uS = vWallUv.x - 100.0;
            float louv = 0.72 + 0.28 * sin(vWallUv.y * 139.6);
            float frame = smoothstep(0.0, 0.04, uS) * smoothstep(0.0, 0.04, vWallUv.y);
            diffuseColor.rgb *= louv * mix(0.65, 1.0, frame) * (0.92 + 0.10 * wallRoughTex);
          } else {
            float slat = smoothstep(0.28, 0.42, fract(vWallUv.x / 0.075));
            vec3 darkRecess = diffuseColor.rgb * 0.28;
            diffuseColor.rgb = mix(darkRecess, diffuseColor.rgb * (0.90 + 0.14 * wallRoughTex), slat);
          }
        } else if (surfKind > 5.5) {
          // 6.0: Block Wall (0..99) / Aluminum Balusters (100..199) / Frosted 隔て板 (200+)
          if (vWallUv.x >= 199.5) {
            // Frosted translucent neighbor divider board (隔て板)
            float uP = vWallUv.x - 200.0;
            float vP = vWallUv.y;
            float frameP = step(0.04, fract(uP * 1.1)) * step(0.04, vP);
            diffuseColor.rgb = mix(diffuseColor.rgb * 0.65, diffuseColor.rgb * (0.96 + 0.06 * wallRoughTex), frameP);
          } else if (vWallUv.x >= 99.5) {
            // Vertical aluminum baluster railing (pitch 0.11m, dark recess behind)
            float uR = vWallUv.x - 100.0;
            float bar = smoothstep(0.24, 0.42, abs(fract(uR / 0.11) - 0.5) * 2.0);
            float topBar = step(0.92, vWallUv.y);
            float botBar = 1.0 - step(0.06, vWallUv.y);
            float metalBar = clamp(max(1.0 - bar, max(topBar, botBar)), 0.0, 1.0);
            vec3 railBack = vec3(0.09, 0.10, 0.12);
            vec3 railMetal = diffuseColor.rgb * (0.92 + 0.10 * wallRoughTex);
            diffuseColor.rgb = mix(railBack, railMetal, metalBar);
            metalFrameMask = metalBar * 0.85;
          } else {
            // JIS 40x20cm running-bond concrete block wall (ブロック塀)
            float bx = vWallUv.x / 0.40;
            float by = vWallUv.y / 0.20;
            float row = floor(by);
            float stagger = mod(row, 2.0) * 0.5;
            float fx = fract(bx + stagger);
            float fy = fract(by);
            float mortar = smoothstep(0.0, 0.06, fx) * smoothstep(1.0, 0.94, fx) *
                           smoothstep(0.0, 0.08, fy) * smoothstep(1.0, 0.92, fy);
            float blkHash = hashCell(vec2(floor(bx + stagger), row + seedIdx));
            float botDamp = mix(0.66, 1.0, smoothstep(0.0, 0.45, vWallUv.y));
            float topCapSh = mix(1.0, 0.72, smoothstep(0.92, 1.05, vWallUv.y));
            diffuseColor.rgb *= mix(0.68, 0.94 + 0.12 * blkHash, mortar) * botDamp * topCapSh * (0.92 + 0.10 * wallRoughTex);
          }
        } else if (surfKind > 3.5 && surfKind < 4.5) {
          // 4.0: Solid architectural trim: soffits, ridge caps (棟瓦), うだつ, parapet coping, HVAC/penthouse/tank
          float trimGrain = 0.90 + 0.14 * wallRoughTex;
          if (vWallUv.x >= 99.5) {
            float louv = smoothstep(0.2, 0.5, fract(vWallUv.y * 8.5));
            diffuseColor.rgb *= mix(0.45, 1.02, louv) * trimGrain;
          } else {
            diffuseColor.rgb *= trimGrain;
          }
        } else if (surfKind > 2.5 && surfKind < 3.5) {
          // 3.0: Flat commercial concrete / waterproof membrane roof
          float roofU = abs(vWallUv.x);
          float roofV = abs(vWallUv.y);
          float grid = step(0.032, fract(roofU * 0.26)) * step(0.032, fract(roofV * 0.26));
          float gravelVar = 0.88 + 0.15 * wallRoughTex;
          diffuseColor.rgb *= mix(0.80, 1.0, grid) * gravelVar;
        } else if (surfKind > 1.5 && surfKind < 2.5) {
          // 2.0: Standing-seam / corrugated metal roof
          isMetalSeam = 1.0;
          float seamU = abs(vWallUv.x);
          float seam = 0.86 + 0.14 * smoothstep(0.0, 0.16, abs(fract(seamU * 2.8) - 0.5) * 2.0);
          float rib = 0.94 + 0.06 * sin(seamU * 17.6);
          diffuseColor.rgb *= seam * rib * (0.94 + 0.08 * wallRoughTex);
        } else if (surfKind > 0.5 && surfKind < 1.5) {
          // 1.0: Authentic Japanese Kawara Clay Tile Roof (瓦屋根)
          isKawara = 1.0;
          if (diffuseColor.b - diffuseColor.r > 0.04) {
            isGlazedBlue = 1.0; // Glazed blue 青瓦 (t051206.jpg)
          }
          float roofU = vWallUv.x;
          float roofV = abs(vWallUv.y);
          float wave = sin(roofU * 20.94);
          float tileRib = 0.81 + 0.19 * (wave * 0.5 + 0.5);
          float rowFrac = fract(roofV * 3.12);
          float rowStep = 0.78 + 0.22 * smoothstep(0.0, 0.20, rowFrac);
          float tileVar = 0.92 + 0.10 * hashCell(vec2(floor(roofU * 3.33), floor(roofV * 3.12) + seedIdx));
          float grime = 0.92 + 0.10 * wallRoughTex;
          diffuseColor.rgb *= tileRib * rowStep * tileVar * grime;
        } else {
          // 0.0 (Side/Rear Wall) OR 5.0 (Primary Street-Facing Wall)
          bool isFront = (surfKind > 4.5 && surfKind < 5.5);
          float uM = max(0.0, vWallUv.x);
          float vM = max(0.0, vWallUv.y);
          // Ground sits at vM ≈ 0.35m (wall sunk 35cm into terrain)
          float vGround = max(0.0, vM - 0.35);
          float floorH = (arch == 6 || arch == 7) ? 3.55 : (arch == 5 ? 3.30 : (arch == 11 ? 3.60 : (arch == 8 ? 3.05 : 3.15)));
          float vScaled = vGround / floorH;
          float floorIdx = floor(vScaled + 0.0001);
          float fY = clamp(vScaled - floorIdx, 0.0, 1.0);

          // Common ground-contact AO & under-eave shadow
          float contactCrease = mix(0.54, 1.0, smoothstep(0.30, 0.98, vM));
          float topShadowBand = mix(1.0, 0.70, smoothstep(max(0.0, bHeight - 0.90), bHeight + 0.1, vM));
          float microTone = 0.93 + 0.12 * wallRoughTex;
          diffuseColor.rgb *= contactCrease * topShadowBand * microTone;

          // --- ARCHETYPE CLADDING ---
          if (arch == 0) {
            // 現代窯業系サイディング戸建: 0.38m horizontal bevel courses + 3.0m board joints + 40% two-tone!
            float courseFrac = fract(vGround / 0.38);
            float bevel = mix(0.92, 1.0, smoothstep(0.0, 0.12, courseFrac));
            float jointU = smoothstep(0.0, 0.018, fract(uM / 3.0 + floor(vGround / 0.38) * 0.5));
            float isTwoTone = step(0.60, fract(bSeed * 17.1)) * step(4.5, bHeight);
            if (isTwoTone > 0.5) {
              vec3 lowerTone = mix(diffuseColor.rgb * 0.52, vec3(0.24, 0.20, 0.17), 0.35);
              float splitBand = step(3.15, vGround);
              diffuseColor.rgb = mix(lowerTone, diffuseColor.rgb, splitBand);
              // Crisp 0.12m 胴差 mid-band trim
              float dosashi = step(3.08, vGround) * step(vGround, 3.20);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.74, 0.70), dosashi * 0.85);
            }
            diffuseColor.rgb *= bevel * mix(0.88, 1.0, jointU);
          } else if (arch == 1) {
            // 和風寄棟・切妻瓦屋根住宅: sand plaster 砂壁 + optional timber 腰壁 & corner posts
            float hasKoshi = step(0.55, fract(bSeed * 13.1));
            if (hasKoshi > 0.5 && vGround < 1.35) {
              float clap = 0.86 + 0.14 * smoothstep(0.0, 0.22, fract(vGround / 0.16));
              diffuseColor.rgb = vec3(0.11, 0.08, 0.06) * clap;
              isWoodTrim = 1.0;
            }
            float hasPosts = step(0.60, fract(bSeed * 11.3));
            float postMask = (1.0 - step(0.032, fract(uM / 3.6))) * hasPosts;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.09, 0.07), postMask * 0.85);
          } else if (arch == 2) {
            // 昭和モルタル: sprayed stucco + vertical rain streaks descending from eaves
            float streakH = hashCell(vec2(floor(uM * 2.1), seedIdx));
            float rainStreak = (1.0 - smoothstep(0.0, 1.8, bHeight - vGround)) * streakH * 0.18;
            diffuseColor.rgb *= (1.0 - rainStreak);
          } else if (arch == 3) {
            // 看板建築: frontEdge ribbed totan OR retro 5x10cm mosaic tile
            if (isFront) {
              float useMosaic = step(0.62, fract(bSeed * 14.3));
              if (useMosaic > 0.5) {
                float mx = smoothstep(0.0, 0.08, fract(uM / 0.12));
                float my = smoothstep(0.0, 0.10, fract(vGround / 0.065));
                diffuseColor.rgb *= mix(0.80, 1.0, min(mx, my));
              } else {
                isRibbedTotan = 1.0;
                float wave = sin(uM * 57.12);
                diffuseColor.rgb *= 0.87 + 0.13 * (wave * 0.5 + 0.5);
              }
            }
          } else if (arch == 4) {
            // 黒漆喰・白漆喰 見世蔵・土蔵: dark clapboard 下見板張り 腰壁 (< 1.35m)
            if (vGround < 1.35) {
              float clap = 0.84 + 0.16 * smoothstep(0.0, 0.25, fract(vGround / 0.18));
              diffuseColor.rgb = vec3(0.08, 0.075, 0.07) * clap;
              isWoodTrim = 1.0;
            }
          } else if (arch == 5) {
            // タイル張り商業・雑居ビル: 45x95mm 二丁掛 running-bond ceramic tile grid!
            float row = floor(vGround / 0.068);
            float stagger = mod(row, 2.0) * 0.5;
            float tx = fract(uM / 0.24 + stagger);
            float ty = fract(vGround / 0.068);
            float grout = smoothstep(0.0, 0.06, tx) * smoothstep(1.0, 0.94, tx) *
                          smoothstep(0.0, 0.09, ty) * smoothstep(1.0, 0.91, ty);
            float tileJit = 0.94 + 0.12 * hashCell(vec2(floor(uM / 0.24 + stagger), row + seedIdx));
            diffuseColor.rgb *= mix(0.76, tileJit, grout);
          } else if (arch == 6) {
            // RC銀行・事務所: smooth honed precast stone panels (1.2 x 1.8m)
            float jx = smoothstep(0.0, 0.025, fract(uM / 1.2));
            float jy = smoothstep(0.0, 0.020, fract(vGround / 1.8));
            diffuseColor.rgb *= mix(0.88, 1.0, min(jx, jy));
          } else if (arch == 7) {
            // ロードサイド店舗: crisp vertical 0.60m ALC panel seams!
            float alcX = smoothstep(0.0, 0.028, fract(uM / 0.60));
            float alcY = smoothstep(0.0, 0.022, fract(vGround / 3.60));
            diffuseColor.rgb *= mix(0.86, 1.0, min(alcX, alcY));
          } else if (arch == 8) {
            // アパート・マンション: smooth RC stucco or subtle horizontal floor joints
            float slabLine = smoothstep(0.0, 0.025, fY);
            diffuseColor.rgb *= mix(0.88, 1.0, slabLine);
          } else if (arch == 9) {
            // ガルバリウム倉庫・車庫: vertical ribbed 角波板 (0.11m pitch + bottom rust/splash)
            isRibbedTotan = 1.0;
            float wave = sin(uM * 57.12);
            float ribShade = 0.85 + 0.15 * (wave * 0.5 + 0.5);
            float botGrime = mix(0.76, 1.0, smoothstep(0.0, 0.70, vGround));
            diffuseColor.rgb *= ribShade * botGrime;
          } else if (arch == 10) {
            // 寺院・神社境内堂宇: white plaster + heavy dark timber columns/tie-beams/腰壁
            float pillar = step(0.09, fract(uM / 3.0));
            float beam = 1.0 - step(0.88, fY) * step(fY, 0.96);
            float wainscot = step(1.25, vGround);
            vec3 timberCol = vec3(0.14, 0.085, 0.055);
            float woodM = 1.0 - pillar * wainscot * beam;
            diffuseColor.rgb = mix(diffuseColor.rgb, timberCol, woodM);
            isWoodTrim = max(isWoodTrim, woodM);
          } else if (arch == 11) {
            // 学校校舎・公共施設: crisp white spandrel bands alternating with continuous ribbon windows!
            float isRibbon = step(0.42, fY) * step(fY, 0.92) * step(0.5, vGround);
            if (isRibbon > 0.5) {
              float mulV = 1.0 - step(0.04, fract(uM / 1.20));
              float mulH = step(0.66, fY) * step(fY, 0.69);
              float isMul = clamp(max(mulV, mulH), 0.0, 1.0);
              float glassR = 1.0 - isMul;
              float rHash = hashCell(vec2(floor(uM / 2.4), floorIdx + seedIdx));
              vec3 curCol = vec3(0.68, 0.67, 0.62);
              vec3 skyR = mix(vec3(0.10, 0.14, 0.18), vec3(0.48, 0.58, 0.68), clamp((fY - 0.42) / 0.50, 0.0, 1.0));
              vec3 rGlassCol = mix(skyR, curCol, 0.35 + 0.35 * step(0.55, rHash));
              diffuseColor.rgb = mix(rGlassCol, vec3(0.14, 0.16, 0.19), isMul);
              glassMask = glassR;
              metalFrameMask = isMul;
              float isLitS = step(0.65, rHash);
              procGlow += vec3(0.88, 0.94, 1.0) * glassR * isLitS * uNightMix * 0.72;
            } else {
              float spandrelJ = smoothstep(0.0, 0.025, fract(uM / 2.4));
              diffuseColor.rgb *= mix(0.91, 1.0, spandrelJ);
            }
          }

          // --- FENESTRATION (skip arch 10 & 11 which handled above) ---
          if (arch == 10) {
            // Front-edge wooden 格子戸 lattice door on temple/shrine hall
            if (isFront && floorIdx < 0.5 && vGround > 0.1 && vGround < 2.25) {
              float doorZone = step(0.32, fract(uM / 6.0)) * step(fract(uM / 6.0), 0.68);
              float slatT = smoothstep(0.30, 0.45, fract(uM / 0.09));
              diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.08, 0.05, 0.03), vec3(0.24, 0.15, 0.09), slatT), doorZone * 0.85);
            }
          } else if (arch == 9) {
            // Shed / Garage: blank ribbed metal except occasional high clerestory wire-glass strip
            if (vGround > 2.35 && vGround < 2.85 && fract(bSeed * 19.3) > 0.50) {
              float bayC = step(0.20, fract(uM / 3.8)) * step(fract(uM / 3.8), 0.80);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.25, 0.28), bayC * 0.85);
              glassMask = bayC;
            }
          } else if (arch != 11) {
            float colW = (arch == 4) ? 3.80 : (arch == 8 ? 3.10 : (arch == 5 ? 2.40 : (arch == 6 ? 3.60 : (arch == 7 ? 3.20 : 2.85))));
            float uScaled = uM / colW;
            float colIdx = floor(uScaled + 0.0001);
            float fX = clamp(uScaled - colIdx, 0.0, 1.0);
            float roomHash = hashCell(vec2(colIdx + seedIdx, floorIdx * 3.0 + seedIdx));
            float roomTone = hashCell(vec2(colIdx * 2.0 + 7.0, floorIdx + seedIdx));

            // CRITICAL FIX: 1F storefronts ONLY on frontEdge of commercial archetypes (2,3,4,5,6,7), NEVER on houses (0,1,8,9,10,11)!
            bool allowShopfront = isFront && (floorIdx < 0.5) && (bHeight > 3.6) &&
              (arch == 2 || arch == 3 || arch == 4 || arch == 5 || arch == 6 || arch == 7);

            if (allowShopfront) {
              float pilasterMask = step(0.055, fX) * step(fX, 0.945);
              float windowTop = (arch == 6 || arch == 7) ? 0.82 : 0.78;
              float frameY = step(0.03, fY) * step(fY, windowTop);
              float bayOpen = step(0.082, fX) * step(fX, 0.918) * step(0.055, fY) * step(fY, windowTop - 0.02);

              // Closed weathered steel roller shutter ratios matching real Sano photos
              float shutterProb = (arch == 3) ? 0.45 : (arch == 2 ? 0.35 : 0.0);
              bool useShutter = (shutterProb > 0.01) && (fract(bSeed * 19.3 + colIdx * 0.37) < shutterProb);

              if (useShutter) {
                shutterMask = bayOpen;
                float slat = 0.82 + 0.18 * sin(vGround * 96.6);
                float botGrime = mix(0.68, 1.0, smoothstep(0.0, 0.55, vGround));
                vec3 shCol = mix(vec3(0.42, 0.44, 0.46), vec3(0.52, 0.50, 0.46), step(0.5, roomTone)) * slat * botGrime;
                diffuseColor.rgb = mix(diffuseColor.rgb, shCol, shutterMask);
                metalFrameMask = max(0.0, pilasterMask * frameY - shutterMask);
              } else if (arch == 4) {
                // Machiya/Kura 1F dark wood sliding 格子戸 lattice doors
                float lattice = smoothstep(0.28, 0.44, fract(uM / 0.085));
                vec3 kDark = vec3(0.07, 0.05, 0.04);
                vec3 kWood = vec3(0.20, 0.13, 0.09);
                vec3 kPaper = vec3(0.76, 0.72, 0.62);
                vec3 kInt = mix(kDark, kPaper * 0.42, 0.25 + 0.75 * uNightMix);
                diffuseColor.rgb = mix(diffuseColor.rgb, mix(kInt, kWood, lattice), bayOpen * 0.92);
                procGlow += vec3(0.95, 0.72, 0.38) * (1.0 - lattice) * bayOpen * uNightMix * 0.65;
              } else {
                // Realistic aluminum-framed glass storefront — NO neon daytime yellow glow!
                float mullionV = step(0.490, fX) * step(fX, 0.510);
                float sideMul = step(0.236, fX) * step(fX, 0.248) + step(0.752, fX) * step(fX, 0.764);
                float transomBar = step(0.622, fY) * step(fY, 0.640);
                float anyMul = clamp(max(mullionV, max(sideMul, transomBar)), 0.0, 1.0);
                shopGroundMask = bayOpen * (1.0 - anyMul);
                metalFrameMask = max(0.0, pilasterMask * frameY - shopGroundMask);

                float isCool = (arch == 6 || arch == 7) ? 1.0 : step(0.58, roomHash);
                float shelfSil = smoothstep(0.30, 0.24, fY) * (0.45 + 0.55 * step(0.10, fract(fX * 4.5)));
                float diagRefl = smoothstep(0.10, 0.0, abs((fX - fY * 0.75) - 0.22))
                               + 0.5 * smoothstep(0.05, 0.0, abs((fX - fY * 0.75) - 0.58));
                float fresnelS = pow(1.0 - clamp(abs(dot(wNorm, viewDirW)), 0.0, 1.0), 2.6);
                vec3 skyReflS = mix(vec3(0.08, 0.10, 0.13), vec3(0.52, 0.60, 0.68), smoothstep(0.22, 0.72, fY));
                // Subtle cool/neutral interior depth + white curtain/shelf hint in daylight
                vec3 intDay = mix(vec3(0.16, 0.17, 0.18), vec3(0.44, 0.48, 0.50), (arch == 7 ? 0.65 : 0.28) * (1.0 - shelfSil * 0.65));
                vec3 shopDay = mix(intDay, skyReflS, clamp(0.42 + diagRefl * 0.35 + fresnelS * 0.22, 0.0, 0.80));
                vec3 warmNight = vec3(0.92, 0.74, 0.44) * (1.0 - shelfSil * 0.55);
                vec3 coolNight = vec3(0.76, 0.88, 0.98) * (1.0 - shelfSil * 0.45);
                vec3 nightInt = mix(warmNight, coolNight, isCool);
                diffuseColor.rgb = mix(diffuseColor.rgb, mix(shopDay, nightInt, uNightMix * 0.88), shopGroundMask * 0.96);
                // Strictly night-driven emissive (0.0 daytime on shops, tiny 0.02 max showcase on retail box 7)
                float dayGlowS = (arch == 7) ? 0.02 : 0.0;
                procGlow += nightInt * shopGroundMask * mix(dayGlowS, 0.90, uNightMix);
              }

              // Dark/bronze anodized aluminum storefront frame
              vec3 sFrameCol = (arch == 6 || arch == 5) ? vec3(0.09, 0.075, 0.065) : vec3(0.18, 0.20, 0.22);
              diffuseColor.rgb = mix(diffuseColor.rgb, sFrameCol, metalFrameMask);
              float lintelLip = step(windowTop - 0.015, fY) * step(fY, windowTop + 0.015);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.44, 0.47), lintelLip * pilasterMask * 0.75);
            } else {
              // Upper floors & ALL residential/apartment walls (asymmetric, authentic Japanese sash windows!)
              bool skipWindow = false;
              float winMarginX = 0.23;
              float winBottom = 0.30;
              float winTop = 0.77;
              bool hasSecurityBars = false;
              bool isFrostedSmall = false;

              if (arch == 0 || arch == 1) {
                float blankProb = isFront ? 0.26 : 0.48;
                if (roomHash < blankProb) {
                  skipWindow = true;
                } else if (roomHash < blankProb + 0.14) {
                  // Small high frosted bathroom / stairs transom
                  isFrostedSmall = true;
                  winMarginX = 0.37;
                  winBottom = 0.50;
                  winTop = 0.74;
                } else if (isFront && roomTone > 0.68 && (floorIdx > 0.5 || arch == 1)) {
                  // Tall sliding patio / 縁側 door (keep arch 0 2F glass cleanly above the 3.82m balcony parapet)
                  winMarginX = (arch == 1) ? 0.13 : 0.19;
                  winBottom = (arch == 0 && floorIdx > 0.5) ? 0.26 : 0.08;
                  winTop = 0.78;
                } else {
                  winMarginX = 0.21;
                  winBottom = 0.32;
                  winTop = 0.75;
                }
              } else if (arch == 2) {
                hasSecurityBars = (roomHash > 0.52);
                if (!isFront && roomHash < 0.42) skipWindow = true;
                winMarginX = 0.22;
                winBottom = 0.30;
                winTop = 0.76;
              } else if (arch == 3) {
                // Kanban 2F wide centered horizontal 3/4-pane ribbon window
                if (!isFront && roomHash < 0.48) skipWindow = true;
                winMarginX = isFront ? 0.10 : 0.28;
                winBottom = 0.28;
                winTop = 0.74;
              } else if (arch == 4) {
                // Small deep-set 土蔵窓 (0.78 x 0.92m) w/ vertical iron/wood bars!
                winMarginX = 0.36;
                winBottom = 0.36;
                winTop = 0.68;
                hasSecurityBars = true;
                if (!isFront && roomHash < 0.55) skipWindow = true;
              } else if (arch == 5) {
                if (!isFront && roomHash < 0.38) skipWindow = true;
                winMarginX = 0.18;
                winBottom = 0.24;
                winTop = 0.80;
              } else if (arch == 6) {
                // Bank/civic tall rhythmic tinted glass bays
                winMarginX = 0.12;
                winBottom = 0.16;
                winTop = 0.86;
              } else if (arch == 7) {
                // Retail box side/rear walls are blank ALC panels!
                skipWindow = true;
              } else if (arch == 8) {
                // Apartment: wide patio doors on front balcony; mostly blank seismic shear side walls!
                if (!isFront) {
                  if (roomHash < 0.76) skipWindow = true;
                  winMarginX = 0.36;
                  winBottom = 0.44;
                  winTop = 0.72;
                } else {
                  winMarginX = 0.16;
                  winBottom = 0.08;
                  winTop = 0.78;
                }
              }

              if (!skipWindow) {
                float outerReveal = step(winMarginX - (arch == 4 ? 0.055 : 0.032), fX) * step(fX, 1.0 - winMarginX + (arch == 4 ? 0.055 : 0.032)) *
                                    step(winBottom - (arch == 4 ? 0.045 : 0.025), fY) * step(fY, winTop + (arch == 4 ? 0.045 : 0.028));
                float sashOuter = step(winMarginX - 0.012, fX) * step(fX, 1.0 - winMarginX + 0.012) *
                                  step(winBottom - 0.008, fY) * step(fY, winTop + 0.008);
                float wMask = step(winMarginX + 0.012, fX) * step(fX, 1.0 - winMarginX - 0.012) *
                              step(winBottom + 0.014, fY) * step(fY, winTop - 0.014);
                float mullionV = step(0.486, fX) * step(fX, 0.514) * wMask;
                if (arch == 3 && isFront) {
                  mullionV = max(mullionV, (step(0.29, fX) * step(fX, 0.31) + step(0.69, fX) * step(fX, 0.71)) * wMask);
                }
                float mullionH = (arch == 6 || arch == 5) ? step(0.56, fY) * step(fY, 0.585) * wMask : 0.0;
                float innerU = clamp((fX - winMarginX) / max(0.05, 1.0 - 2.0 * winMarginX), 0.0, 1.0);
                float innerV = clamp((fY - winBottom) / max(0.05, winTop - winBottom), 0.0, 1.0);
                float secBars = hasSecurityBars ? step(0.76, fract(innerU * 7.0)) * wMask : 0.0;
                float mullions = clamp(max(max(mullionV, mullionH), secBars), 0.0, 1.0);

                float revealShadow = clamp(outerReveal - sashOuter, 0.0, 1.0);
                metalFrameMask = clamp(sashOuter - wMask + mullions, 0.0, 1.0);
                glassMask = clamp(wMask - mullions, 0.0, 1.0);

                // Deep recessed opening shadow (extra heavy on kura 土蔵窓)
                diffuseColor.rgb *= mix(1.0, (arch == 4) ? 0.24 : 0.42, revealShadow);

                // Projecting sill + underside drip shadow
                float sillBand = step(winMarginX - 0.044, fX) * step(fX, 1.0 - winMarginX + 0.044) *
                                 step(winBottom - 0.058, fY) * step(fY, winBottom - 0.024);
                diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.14 + vec3(0.04), sillBand * 0.78);

                vec3 frameCol = (arch == 1 || arch == 4 || arch == 5 || arch == 6) ? vec3(0.20, 0.16, 0.13) : vec3(0.42, 0.44, 0.48);
                diffuseColor.rgb = mix(diffuseColor.rgb, frameCol, metalFrameMask);

                float fresnel = pow(1.0 - clamp(abs(dot(wNorm, viewDirW)), 0.0, 1.0), 2.8);
                float horizonLine = 0.38 + 0.06 * sin(colIdx * 2.3 + floorIdx * 1.1);
                float skyBand = smoothstep(horizonLine - 0.04, horizonLine + 0.05, innerV);
                vec3 reflGround = vec3(0.045, 0.055, 0.072);
                vec3 reflSky = (arch == 6)
                  ? mix(vec3(0.20, 0.32, 0.40), vec3(0.32, 0.46, 0.56), innerV)
                  : mix(vec3(0.48, 0.56, 0.65), vec3(0.28, 0.40, 0.54), clamp((innerV - horizonLine) * 1.2, 0.0, 1.0));
                vec3 crispRefl = mix(reflGround, reflSky, skyBand);
                vec3 darkRoom = vec3(0.05, 0.065, 0.085);
                vec3 dayGlass = mix(darkRoom, crispRefl, 0.56 + 0.28 * fresnel);

                if (isFrostedSmall) {
                  dayGlass = mix(vec3(0.62, 0.66, 0.69), crispRefl, 0.22);
                } else if (arch == 0 || arch == 1 || arch == 8) {
                  // Soft white Japanese lace curtain (レースカーテン) on ~65% of residential windows!
                  float hasLace = step(0.35, roomTone);
                  float pleat = 0.86 + 0.14 * sin(innerU * 38.0);
                  vec3 laceCol = vec3(0.70, 0.74, 0.78) * pleat;
                  dayGlass = mix(dayGlass, laceCol, hasLace * 0.55);
                } else if (arch == 5 || arch == 6 || arch == 2) {
                  float hasBlind = step(0.54, roomTone);
                  float blindDrop = 0.44 + 0.36 * fract(roomHash * 3.7);
                  float blindZone = hasBlind * step(blindDrop, innerV);
                  float blindSlats = 0.76 + 0.24 * sin(innerV * 58.0);
                  dayGlass = mix(dayGlass, vec3(0.44, 0.43, 0.40) * blindSlats, blindZone * 0.56);
                }

                float recessTop = smoothstep(1.0, 0.78, innerV);
                float recessSides = smoothstep(0.0, 0.12, innerU) * smoothstep(1.0, 0.88, innerU);
                dayGlass *= mix(0.50, 1.0, recessTop * recessSides);
                diffuseColor.rgb = mix(diffuseColor.rgb, dayGlass, glassMask * 0.96);

                // Strictly nighttime emissive ONLY (ZERO daytime glow!)
                float litThreshold = (arch == 0 || arch == 1 || arch == 8) ? 0.62 : 0.42;
                float isLit = step(litThreshold, roomHash);
                vec3 nightRoomCol = mix(vec3(1.0, 0.79, 0.46), vec3(0.76, 0.90, 1.0), step(0.68, roomTone));
                procGlow += nightRoomCol * glassMask * isLit * uNightMix * 0.88;
              }
            }
          }

          // --- REAR & SIDE JAPANESE FACADE DETAILING (never flat blank slabs!) ---
          if (!isFront && arch != 10) {
            // Subtle vertical rain streaking descending from eaves/parapet & rising base splash grime
            float sideStreakHash = hashCell(vec2(floor(uM * 1.45), seedIdx + 17.0));
            float topDripSpan = max(0.9, min(2.6, bHeight * 0.28));
            float topDrip = (1.0 - smoothstep(0.0, topDripSpan, max(0.0, bHeight - vGround))) * (0.35 + 0.65 * sideStreakHash);
            float baseSplash = (1.0 - smoothstep(0.0, 0.95, vGround)) * (0.35 + 0.65 * hashCell(vec2(floor(uM * 2.2), seedIdx + 31.0)));
            diffuseColor.rgb *= (1.0 - clamp(topDrip * 0.16 + baseSplash * 0.14, 0.0, 0.28));

            // Vertical PVC rainwater downspout (雨樋) w/ subtle clamp straps & wall contact shadow
            float pipePitch = 6.8 + fract(bSeed * 7.3) * 2.0;
            float pipeOffset = fract(bSeed * 11.7) * 0.45 + 0.35;
            float uPipe = fract((uM + pipeOffset) / pipePitch) * pipePitch;
            float inPipeZone = 1.0 - max(glassMask, shopGroundMask);
            float pipeCore = (1.0 - smoothstep(0.042, 0.058, abs(uPipe - 0.55))) * step(0.05, vGround) * step(vGround, bHeight - 0.12) * inPipeZone;
            float pipeShadow = (1.0 - smoothstep(0.04, 0.13, abs(uPipe - 0.62))) * (1.0 - pipeCore) * step(0.05, vGround) * inPipeZone;
            float pipeClamp = step(0.92, fract(vGround / 1.45)) * pipeCore;
            vec3 downspoutCol = mix(vec3(0.27, 0.28, 0.30), vec3(0.46, 0.45, 0.42), step(0.52, fract(bSeed * 5.9)));
            diffuseColor.rgb *= mix(1.0, 0.72, pipeShadow * 0.55);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(downspoutCol, vec3(0.16, 0.17, 0.19), pipeClamp * 0.6), pipeCore * 0.90);
            metalFrameMask = max(metalFrameMask, pipeClamp * 0.55);

            // Secondary AC slim-duct / gas riser conduit on select bays
            float ductBay = hashCell(vec2(floor(uM / 4.4), seedIdx + 43.0));
            float uDuct = abs(fract((uM + 1.15) / 4.4) * 4.4 - 2.2);
            float hasDuct = step(0.58, ductBay) * step(0.15, vGround) * step(vGround, min(bHeight - 0.6, 7.6)) * inPipeZone;
            float ductBody = (1.0 - smoothstep(0.036, 0.048, uDuct)) * hasDuct;
            float ductSh = (1.0 - smoothstep(0.03, 0.10, abs(uDuct - 0.05))) * (1.0 - ductBody) * hasDuct;
            vec3 ductCol = mix(vec3(0.58, 0.57, 0.53), vec3(0.35, 0.34, 0.33), step(0.5, fract(bSeed * 13.7)));
            diffuseColor.rgb *= mix(1.0, 0.78, ductSh * 0.45);
            diffuseColor.rgb = mix(diffuseColor.rgb, ductCol, ductBody * 0.85);

            // Weathered utility exhaust vent hood (換気フード / ガラリ) in blank bays per floor
            float vCellU = (fract(uM / 3.2) - 0.5) * 3.2;
            float vCellV = (fY - 0.66) * floorH;
            float ventSlotHash = hashCell(vec2(floor(uM / 3.2) + seedIdx, floorIdx * 5.0 + 19.0));
            float ventAllowed = step(0.42, ventSlotHash) * step(0.45, vGround) * step(vGround, bHeight - 0.45) * inPipeZone;
            float ventRad = length(vec2(vCellU, vCellV));
            float ventOuter = (1.0 - smoothstep(0.10, 0.125, ventRad)) * ventAllowed;
            float ventLouver = (1.0 - smoothstep(0.065, 0.085, ventRad)) * step(0.38, fract(vCellV * 24.0)) * ventAllowed;
            float ventUnderSh = (1.0 - smoothstep(0.09, 0.16, length(vec2(vCellU, vCellV + 0.05)))) * (1.0 - ventOuter) * ventAllowed;
            vec3 ventCol = mix(vec3(0.54, 0.56, 0.58), vec3(0.36, 0.38, 0.40), step(0.5, ventSlotHash));
            diffuseColor.rgb *= mix(1.0, 0.70, ventUnderSh * 0.50);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(ventCol, vec3(0.10, 0.11, 0.13), ventLouver), ventOuter * 0.92);
            metalFrameMask = max(metalFrameMask, ventOuter * 0.65);

            // Subtle horizontal panel / mortar relief on side/rear blank expanses (prevents flat beige slabs on arch 7/8/2)
            float sideSeamY = smoothstep(0.0, 0.022, abs(fract(vGround / 1.8) - 0.5) * 2.0);
            float sideSeamX = smoothstep(0.0, 0.018, abs(fract(uM / 2.4) - 0.5) * 2.0);
            diffuseColor.rgb *= mix(0.92, 1.0, min(sideSeamX, sideSeamY));
          }
        }

        // Apply pre-baked ambient occlusion with subtle warm-sunlit / cool-slate split-tone contrast
        vec3 aoSplitTint = mix(vec3(0.89, 0.94, 1.02), vec3(1.02, 1.0, 0.96), smoothstep(0.48, 0.92, bakedAo));
        diffuseColor.rgb *= pow(bakedAo, 1.15) * aoSplitTint;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float isGlassPane = max(glassMask, shopGroundMask);
        float wallRough = clamp(0.68 + wallRoughTex * 0.26, 0.64, 0.94);
        roughnessFactor = isKawara > 0.5 ? (isGlazedBlue > 0.5 ? 0.28 : 0.60)
          : (isFabric > 0.5 ? 0.90
          : (isWoodTrim > 0.5 ? 0.78
          : (isRibbedTotan > 0.5 ? 0.46
          : (isMetalSeam > 0.5 ? 0.40
          : (isDoorPanel > 0.5 ? 0.48 : wallRough)))));
        roughnessFactor = mix(roughnessFactor, 0.40, max(metalFrameMask, shutterMask * 0.8));
        roughnessFactor = mix(roughnessFactor, 0.09, isGlassPane);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        float isGlassMetal = max(glassMask, shopGroundMask);
        metalnessFactor = isMetalSeam > 0.5 ? 0.48
          : (isRibbedTotan > 0.5 ? 0.42
          : (isFabric > 0.5 || isWoodTrim > 0.5 ? 0.0
          : (isKawara > 0.5 ? (isGlazedBlue > 0.5 ? 0.14 : 0.05) : metalnessFactor)));
        metalnessFactor = mix(metalnessFactor, 0.52, max(metalFrameMask, shutterMask * 0.85));
        metalnessFactor = mix(metalnessFactor, 0.56, isGlassMetal);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (isKawara > 0.5) {
          float ribSlope = cos(vWallUv.x * 20.94) * 0.26;
          float rowFrac = fract(abs(vWallUv.y) * 3.12);
          float stepSlope = rowFrac < 0.18 ? -0.28 : 0.04;
          vec3 rRight = length(cross(vec3(0.0, 1.0, 0.0), vWorldNorm)) > 0.05
            ? normalize(cross(vec3(0.0, 1.0, 0.0), vWorldNorm))
            : vec3(1.0, 0.0, 0.0);
          vec3 rDown = normalize(cross(vWorldNorm, rRight));
          vec3 wN = normalize(normalize(vWorldNorm) + rRight * ribSlope + rDown * stepSlope);
          normal = normalize(mat3(viewMatrix) * wN);
        } else if (isRibbedTotan > 0.5) {
          float uRib = vWallUv.x >= 99.5 ? vWallUv.x - 100.0 : vWallUv.x;
          float ribSlope = cos(uRib * 57.12) * 0.24;
          vec3 rRight = length(cross(vec3(0.0, 1.0, 0.0), vWorldNorm)) > 0.05
            ? normalize(cross(vec3(0.0, 1.0, 0.0), vWorldNorm))
            : vec3(1.0, 0.0, 0.0);
          vec3 wN = normalize(normalize(vWorldNorm) + rRight * ribSlope);
          normal = normalize(mat3(viewMatrix) * wN);
        } else if (isMetalSeam > 0.5) {
          float seamSlope = sin(vWallUv.x * 17.6) * 0.18;
          vec3 rRight = length(cross(vec3(0.0, 1.0, 0.0), vWorldNorm)) > 0.05
            ? normalize(cross(vec3(0.0, 1.0, 0.0), vWorldNorm))
            : vec3(1.0, 0.0, 0.0);
          vec3 wN = normalize(normalize(vWorldNorm) + rRight * seamSlope);
          normal = normalize(mat3(viewMatrix) * wN);
        } else if ((vSurfType < 0.5 || (vSurfType > 4.5 && vSurfType < 5.5)) && vWallUv.y >= -0.01) {
          float isFlatGlass = max(glassMask, shopGroundMask);
          vec3 fN = texture2D(uFacadeNor, vWallUv * 0.22).rgb * 2.0 - 1.0;
          float fStr = (1.0 - isFlatGlass) * (1.0 - metalFrameMask) * 0.38;
          vec3 wN = normalize(vWorldNorm);
          vec3 tRight = length(cross(vec3(0.0, 1.0, 0.0), wN)) > 0.05
            ? normalize(cross(vec3(0.0, 1.0, 0.0), wN))
            : vec3(1.0, 0.0, 0.0);
          vec3 wPerturbed = normalize(wN + tRight * (fN.x * fStr) + vec3(0.0, fN.y * fStr, 0.0));
          normal = normalize(mat3(viewMatrix) * wPerturbed);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += procGlow;`,
      );
  };
  buildingMaterial.customProgramCacheKey = () => 'sano-building-12arch-side-detail-v2';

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
        uniform float uTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aSwayWeight > 0.001) {
          float phase = position.x * 0.85 + position.z * 0.72 + position.y * 1.1;
          float gust = sin(uTime * 2.2 + phase) * 0.055 + sin(uTime * 3.9 + phase * 1.7) * 0.018;
          transformed.x += gust * aSwayWeight;
          transformed.z += cos(uTime * 1.8 + phase) * 0.042 * aSwayWeight;
        }`,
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
        totalEmissiveRadiance *= mix(0.06, 0.92, uNightMix);`,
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
