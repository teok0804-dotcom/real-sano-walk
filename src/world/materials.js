import * as THREE from 'three';

/**
 * MapSynth-powered PBR materials & procedural GLSL shaders for Real Sano Walk.
 * Combines real synthesized Rust MapSynth .webp maps (relative URLs for base: './')
 * with architectural facade shading, parallax interiors, PMREM glass reflections,
 * weathered Japanese road markings, and Sano storefront signage.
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

function createRoadSurfaceTexture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Cool weathered Japanese asphalt base (blended with MapSynth asphalt_diff in shader)
  ctx.fillStyle = '#40444b';
  ctx.fillRect(0, 0, w, h);

  // Subtle tire-wear longitudinal tracks & oil/dust center darkening
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(215, 220, 228, 0.08)');
  grad.addColorStop(0.08, 'rgba(18, 20, 24, 0.14)');
  grad.addColorStop(0.24, 'rgba(20, 22, 26, 0.20)');
  grad.addColorStop(0.38, 'rgba(200, 205, 212, 0.03)');
  grad.addColorStop(0.50, 'rgba(18, 20, 25, 0.16)');
  grad.addColorStop(0.62, 'rgba(200, 205, 212, 0.03)');
  grad.addColorStop(0.76, 'rgba(20, 22, 26, 0.20)');
  grad.addColorStop(0.92, 'rgba(18, 20, 24, 0.14)');
  grad.addColorStop(1.0, 'rgba(215, 220, 228, 0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Deterministic faint road-grain mottling so markings never look vector-sterile
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 1600; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const a = 0.03 + rand() * 0.05;
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.4})`;
    ctx.fillRect(x, y, 2 + rand() * 2, 2 + rand() * 4);
  }

  // Crisp Japanese white outer shoulder lines (路側帯)
  ctx.fillStyle = 'rgba(235, 238, 242, 0.88)';
  ctx.fillRect(20, 0, 10, h);
  ctx.fillRect(w - 30, 0, 10, h);

  // Faint inner gutter grime just outside shoulder lines
  ctx.fillStyle = 'rgba(16, 18, 22, 0.30)';
  ctx.fillRect(0, 0, 14, h);
  ctx.fillRect(w - 14, 0, 14, h);

  // Center dashed white line (5m dash / 5m gap across 10m V cycle)
  ctx.fillStyle = 'rgba(238, 240, 244, 0.84)';
  ctx.fillRect(250, 26, 12, 204);
  ctx.fillRect(250, 282, 12, 204);

  // Subtle asphalt grain wear chipping through road paint
  ctx.fillStyle = 'rgba(64, 68, 75, 0.52)';
  for (let i = 0; i < 650; i++) {
    const lane = rand();
    let px;
    if (lane < 0.35) px = 20 + rand() * 10;
    else if (lane < 0.70) px = w - 30 + rand() * 10;
    else px = 250 + rand() * 12;
    const py = rand() * h;
    ctx.fillRect(px, py, 1 + rand() * 2.2, 1 + rand() * 2.2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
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

  // Punch asphalt grain & tire-track scuffing through the white paint
  ctx.globalCompositeOperation = 'destination-out';
  let seed = 4201;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Two subtle longitudinal wheel-track wear bands across the crosswalk
  for (const ty of [74, 182]) {
    const tGrad = ctx.createLinearGradient(0, ty - 26, 0, ty + 26);
    tGrad.addColorStop(0.0, 'rgba(0,0,0,0.0)');
    tGrad.addColorStop(0.5, 'rgba(0,0,0,0.22)');
    tGrad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = tGrad;
    ctx.fillRect(0, ty - 26, w, 52);
  }

  // Fine stone-aggregate chipping speckles showing dark road underneath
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
 * Generates a crisp 4x4 atlas of fictionalized Sano City storefronts,
 * ramen shop signs, imo-fry banners, and commercial sale boards.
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

    { bg: '#f5efe2', fg: '#231c18', accent: '#b82925', sub: '青竹麺・手作り餃子', main: 'さのまる食堂', shop: '駅前本店', badge: '営業中', style: 'light' },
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

    // Outer metallic/anodized housing frame
    const frameGrad = ctx.createLinearGradient(x0, y0, x0 + cellW, y0 + cellH);
    frameGrad.addColorStop(0.0, '#2a2d33');
    frameGrad.addColorStop(0.5, '#191b1f');
    frameGrad.addColorStop(1.0, '#101215');
    ctx.fillStyle = frameGrad;
    ctx.fillRect(x0, y0, cellW, cellH);

    // Subtle mounting bolts on corners
    ctx.fillStyle = '#535862';
    for (const [bx, by] of [[x0 + 5, y0 + 5], [x0 + cellW - 5, y0 + 5], [x0 + 5, y0 + cellH - 5], [x0 + cellW - 5, y0 + cellH - 5]]) {
      ctx.beginPath();
      ctx.arc(bx, by, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Main acrylic face with subtle top-lit vertical gradient
    ctx.fillStyle = s.bg;
    ctx.fillRect(x0 + 8, y0 + 8, cellW - 16, cellH - 16);
    const faceGrad = ctx.createLinearGradient(x0, y0 + 8, x0, y0 + cellH - 8);
    faceGrad.addColorStop(0.0, 'rgba(255,255,255,0.14)');
    faceGrad.addColorStop(0.45, 'rgba(255,255,255,0.02)');
    faceGrad.addColorStop(1.0, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = faceGrad;
    ctx.fillRect(x0 + 8, y0 + 8, cellW - 16, cellH - 16);

    // Inner decorative border & subtle corner brackets
    ctx.strokeStyle = s.accent;
    ctx.lineWidth = s.style === 'sale' ? 5 : 3.5;
    ctx.strokeRect(x0 + 16, y0 + 16, cellW - 32, cellH - 32);

    if (s.style === 'ramen' || s.style === 'trad') {
      // Classic Japanese kaku-maru corner flourishes
      ctx.strokeStyle = s.accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 21, y0 + 21, cellW - 42, cellH - 42);
    }

    if (s.style === 'sale') {
      // Festive diagonal sunburst corner stripes for WINTER SALE banner
      ctx.fillStyle = 'rgba(255, 225, 105, 0.20)';
      ctx.beginPath();
      ctx.moveTo(x0 + 16, y0 + 16);
      ctx.lineTo(x0 + cellW - 16, y0 + 16);
      ctx.lineTo(x0 + cellW - 16, y0 + 52);
      ctx.lineTo(x0 + 16, y0 + 78);
      ctx.closePath();
      ctx.fill();
    }

    // Badge pill
    ctx.fillStyle = s.accent;
    ctx.beginPath();
    ctx.roundRect(x0 + 24, y0 + 26, 86, 30, 5);
    ctx.fill();
    ctx.fillStyle = '#1b1714';
    ctx.font = 'bold 16px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.badge, x0 + 67, y0 + 41, 78);

    // Subtitle
    ctx.fillStyle = s.fg;
    ctx.globalAlpha = 0.90;
    ctx.font = '600 16px "Noto Sans JP", sans-serif';
    ctx.fillText(s.sub, x0 + cellW * 0.50, y0 + 82, 200);
    ctx.globalAlpha = 1.0;

    // Main title with subtle legibility shadow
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

    // Accent divider with center diamond/emblem
    ctx.fillStyle = s.accent;
    ctx.fillRect(x0 + 34, y0 + 160, cellW - 68, 3);
    if (s.style === 'ramen') {
      // Minimalist stylized ramen bowl icon mark
      ctx.fillStyle = s.accent;
      ctx.beginPath();
      ctx.arc(x0 + cellW * 0.5, y0 + 161, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shop name
    ctx.fillStyle = s.fg;
    ctx.font = 'bold 24px "Noto Sans JP", serif';
    ctx.fillText(s.shop, x0 + cellW * 0.5, y0 + 200, 205);

    // Diagonal acrylic glass specular reflection sheen
    const sheen = ctx.createLinearGradient(x0 + 10, y0 + 10, x0 + cellW * 0.72, y0 + cellH * 0.72);
    sheen.addColorStop(0.0, 'rgba(255,255,255,0.09)');
    sheen.addColorStop(0.32, 'rgba(255,255,255,0.03)');
    sheen.addColorStop(0.34, 'rgba(255,255,255,0.0)');
    sheen.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x0 + 8, y0 + 8, cellW - 16, cellH - 16);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createWorldMaterials() {
  const sharedUniforms = {
    uNightMix: { value: 0.0 }, // 0.0 = Afternoon Day (16:20), 0.52 = Sunset (17:25), 1.0 = Night (19:45)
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

  const roadTex = createRoadSurfaceTexture();
  const crosswalkTex = createCrosswalkTexture();
  const signageAtlas = createSanoSignageAtlas();

  // 1. Ground DEM Material (World-space MapSynth grass on Shiroyama slopes & asphalt/stone grain in city)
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

  // 2. Road Ribbon Material (MapSynth world-space aggregate normal + roughness + crisp Japanese lane lines)
  const roadMaterial = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughness: 1.0,
    metalness: 0.08,
    envMapIntensity: 0.95,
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
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadStripUv;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vRoadStripUv = uv;`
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
        varying vec2 vRoadStripUv;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 rWorldUv = vRoadWorldPos.xz * 0.28;
        vec3 rGrain = texture2D(uAsphaltDiff, rWorldUv).rgb;
        float rLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float rPaintMask = smoothstep(0.32, 0.62, rLum);
        // Modulate bare asphalt with real MapSynth micro-aggregate grain without washing lane lines
        float gFactor = clamp(0.68 + dot(rGrain, vec3(0.333)) * 5.2, 0.72, 1.32);
        diffuseColor.rgb = mix(diffuseColor.rgb * gFactor, diffuseColor.rgb * (0.94 + 0.08 * gFactor), rPaintMask);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec2 rrUv = vRoadWorldPos.xz * 0.28;
        float rMap = texture2D(uAsphaltRough, rrUv).g;
        // Tire-track sheen polishing along both driving lanes
        float tireTrack = exp(-pow((vRoadStripUv.x - 0.26) / 0.14, 2.0)) + exp(-pow((vRoadStripUv.x - 0.74) / 0.14, 2.0));
        float bareRough = clamp(mix(rMap, rMap * 0.80, clamp(tireTrack, 0.0, 1.0)), 0.44, 0.90);
        // Slight evening/night specular road sheen catching warm streetlights
        bareRough = mix(bareRough, bareRough * 0.72, uNightMix * 0.65);
        roughnessFactor = mix(bareRough, 0.86, rPaintMask);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 rnUv = vRoadWorldPos.xz * 0.28;
        vec3 rnTex = texture2D(uAsphaltNor, rnUv).rgb * 2.0 - 1.0;
        float nStrength = mix(0.62, 0.18, rPaintMask);
        vec3 worldRoadN = normalize(vec3(rnTex.x * nStrength, 1.0, -rnTex.y * nStrength));
        normal = normalize(mat3(viewMatrix) * worldRoadN);`
      );
  };

  // 3. Sidewalk / Plaza Paver Material (World-space MapSynth granite square pavers, zero ribbon stretching!)
  const sidewalkMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#a4a6aa'),
    roughness: 1.0,
    metalness: 0.05,
    envMapIntensity: 0.75,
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
        // ~2.9m per tile -> authentic ~24cm square Japanese granite sidewalk pavers
        vec2 pUv = vSwWorldPos.xz * 0.34;
        vec3 pCol = texture2D(uPaverDiff, pUv).rgb;
        float pLum = dot(pCol, vec3(0.299, 0.587, 0.114));
        // Subtle neutralization from warm sandstone to crisp urban Ekimae granite
        vec3 granCol = mix(pCol, vec3(pLum), 0.35) * 1.18;
        // Subtle curb edge bevel shading on both outer & road-facing borders
        float curbEdge = smoothstep(0.0, 0.075, vSwRibbonUv.x) * smoothstep(0.0, 0.075, 1.0 - vSwRibbonUv.x);
        float curbStrip = 1.0 - curbEdge;
        diffuseColor.rgb = mix(granCol, vec3(0.32, 0.33, 0.35), curbStrip * 0.28);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec2 prUv = vSwWorldPos.xz * 0.34;
        float pRough = texture2D(uPaverRough, prUv).g;
        roughnessFactor = clamp(mix(0.60, 0.94, pRough), 0.58, 0.94);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 pnUv = vSwWorldPos.xz * 0.34;
        vec3 pnTex = texture2D(uPaverNor, pnUv).rgb * 2.0 - 1.0;
        vec3 worldSwN = normalize(vec3(pnTex.x * 0.72, 1.0, -pnTex.y * 0.72));
        normal = normalize(mat3(viewMatrix) * worldSwN);`
      );
  };

  // 4. Crosswalk Overlay Material (weathered Japanese stripes with asphalt grain wear)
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

  // 5. Unified Procedural Building Facade + Roof + MapSynth Relief + Parallax Glass + Baked AO + Night Glow
  // Vertex attributes expected on merged chunk geometries:
  //   color     : vec3 base tint
  //   aWallUv   : vec2 (uMeters along wall, vMeters height from ground; negative vMeters = roof!)
  //   aBldgMeta : vec4 (styleId, buildingHeight, bakedAo, buildingSeed)
  //     styleId : 0=residential, 1=shophouse, 2=commercial/office/hotel, 3=temple, 4=civic/station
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
        varying vec2 vWallUv;
        varying vec4 vBldgMeta;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWallUv = aWallUv;
        vBldgMeta = aBldgMeta;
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
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;

        // Integer-locked hash prevents float precision speckles on mobile GPUs
        float hashCell(vec2 c) {
          vec2 m = mod(floor(c + 0.5), 53.0);
          return fract(sin(dot(m, vec2(12.9898, 78.233))) * 437.5453);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float styleId = vBldgMeta.x;
        float bHeight = max(vBldgMeta.y, 3.2);
        float bakedAo = clamp(vBldgMeta.z, 0.25, 1.0);
        float bSeed = vBldgMeta.w;
        float seedIdx = floor(bSeed * 47.0);
        float glassMask = 0.0;
        float shopGroundMask = 0.0;
        float metalFrameMask = 0.0;
        vec3 procGlow = vec3(0.0);

        vec3 wNorm = normalize(vWorldNorm);
        vec3 viewDirW = normalize(cameraPosition - vWorldPos);
        vec3 wallRight = length(cross(vec3(0.0, 1.0, 0.0), wNorm)) > 0.05
          ? normalize(cross(vec3(0.0, 1.0, 0.0), wNorm))
          : vec3(1.0, 0.0, 0.0);
        float wallRoughTex = texture2D(uFacadeRough, vWallUv * 0.22).g;

        if (vWallUv.y < -0.01) {
          // Roofs: kawara clay tiles for residential/temple, jointed concrete membrane for commercial/flat
          float roofU = vWallUv.x;
          float roofV = -vWallUv.y;
          if (styleId < 0.5 || (styleId > 2.5 && styleId < 3.5)) {
            float wave = sin(roofU * 15.5);
            float tileRib = 0.87 + 0.13 * wave;
            float rowFrac = fract(roofV * 2.5);
            float rowStep = 0.88 + 0.12 * smoothstep(0.0, 0.22, rowFrac);
            float ridgeWear = 0.94 + 0.06 * wallRoughTex;
            diffuseColor.rgb *= tileRib * rowStep * ridgeWear;
          } else {
            float grid = step(0.035, fract(roofU * 0.24)) * step(0.035, fract(roofV * 0.24));
            float gravelVar = 0.91 + 0.11 * wallRoughTex;
            diffuseColor.rgb *= mix(0.82, 1.0, grid) * gravelVar;
          }
        } else {
          float uM = max(0.0, vWallUv.x);
          float vM = max(0.0, vWallUv.y);
          float floorH = (styleId > 1.5 && styleId < 2.5) || styleId > 3.5 ? 3.55 : 3.15;
          float vScaled = vM / floorH;
          float floorIdx = floor(vScaled + 0.0001);
          float fY = clamp(vScaled - floorIdx, 0.0, 1.0);

          // Precast architectural concrete panel joints + subtle story slab drip line
          float panelJointX = smoothstep(0.0, 0.032, fract(uM * 0.45));
          float panelJointY = smoothstep(0.0, 0.028, fY);
          float slabBand = 1.0 - 0.07 * smoothstep(0.92, 0.99, fY);
          float microTone = 0.92 + 0.13 * wallRoughTex;
          diffuseColor.rgb *= (0.93 + 0.07 * panelJointX * panelJointY) * slabBand * microTone;

          if (styleId > 2.5 && styleId < 3.5) {
            // Traditional temple plaster & dark structural timber columns/wainscoting
            float pillar = step(0.09, fract(uM / 3.2));
            float beam = 1.0 - step(0.88, fY) * step(fY, 0.96);
            float wainscot = step(1.15, vM);
            vec3 timberCol = vec3(0.18, 0.10, 0.07);
            diffuseColor.rgb = mix(timberCol, diffuseColor.rgb, pillar * wainscot * beam);
          } else {
            float colW = (styleId > 1.5) ? 2.15 : 2.85;
            float uScaled = uM / colW;
            float colIdx = floor(uScaled + 0.0001);
            float fX = clamp(uScaled - colIdx, 0.0, 1.0);

            bool isFirstFloorShop = (floorIdx < 0.5) && (styleId > 0.5) && (bHeight > 5.2);
            if (isFirstFloorShop) {
              // Authentic Japanese commercial ground-floor shopfront: pilaster bays, awning fascia, warm interior glow
              float pilasterMask = step(0.07, fX) * step(fX, 0.93);
              float windowTop = 0.76;
              float frameY = step(0.05, fY) * step(fY, windowTop);
              float bayGlass = step(0.095, fX) * step(fX, 0.905) * step(0.08, fY) * step(fY, windowTop - 0.03);
              float mullionShop = 1.0 - step(0.49, fX) * step(fX, 0.51);
              shopGroundMask = bayGlass * mullionShop;
              metalFrameMask = max(0.0, pilasterMask * frameY - shopGroundMask);

              // Anodized dark steel or warm timber storefront framing
              vec3 sFrameCol = mix(vec3(0.11, 0.12, 0.14), vec3(0.22, 0.14, 0.10), step(0.5, fract(bSeed * 7.3)));
              diffuseColor.rgb = mix(diffuseColor.rgb, sFrameCol, metalFrameMask);

              // Awning / signboard fascia band above display glass
              float fasciaBand = step(0.77, fY) * step(fY, 0.96);
              float fasciaStripe = 0.90 + 0.10 * sin(uM * 14.0);
              vec3 fColA = mix(vec3(0.56, 0.16, 0.13), vec3(0.15, 0.24, 0.40), fract(bSeed * 13.7));
              vec3 fColB = mix(fColA, vec3(0.16, 0.34, 0.26), step(0.66, fract(bSeed * 21.1)));
              diffuseColor.rgb = mix(diffuseColor.rgb, fColB * fasciaStripe, fasciaBand * 0.88);
              // Awning drop shadow directly under fascia
              float awningShadow = smoothstep(0.64, 0.77, fY);
              diffuseColor.rgb *= mix(1.0, 0.72, awningShadow * shopGroundMask);

              // Fake interior shelving/pendant-light depth gradient inside shopfront glass
              float shopHash = hashCell(vec2(colIdx + seedIdx * 2.0, seedIdx));
              float coolStore = step(0.74, shopHash);
              float shelfBand = 0.74 + 0.26 * smoothstep(0.12, 0.62, fY);
              float pendant = 0.85 + 0.30 * exp(-pow((fX - 0.5) / 0.20, 2.0)) * smoothstep(0.45, 0.72, fY);
              vec3 warmShop = vec3(0.96, 0.77, 0.46) * shelfBand * pendant;
              vec3 coolShop = vec3(0.82, 0.92, 1.00) * (0.86 + 0.14 * shelfBand);
              vec3 shopLit = mix(warmShop, coolShop, coolStore);
              vec3 shopDay = mix(vec3(0.20, 0.19, 0.20), shopLit * 0.68, 0.45);
              vec3 shopColor = mix(shopDay, shopLit, 0.28 + 0.72 * uNightMix);
              diffuseColor.rgb = mix(diffuseColor.rgb, shopColor, shopGroundMask * 0.86);
              procGlow += shopLit * shopGroundMask * (0.12 + 0.84 * uNightMix);
            } else {
              float winMarginX = (styleId > 1.5) ? 0.13 : 0.24;
              float winBottom = (styleId > 1.5) ? 0.21 : 0.33;
              float winTop = (styleId > 1.5) ? 0.85 : 0.77;

              float outerFrame = step(winMarginX - 0.025, fX) * step(fX, 1.0 - winMarginX + 0.025) *
                                 step(winBottom - 0.022, fY) * step(fY, winTop + 0.022);
              float wMask = step(winMarginX, fX) * step(fX, 1.0 - winMarginX) *
                            step(winBottom, fY) * step(fY, winTop);
              float mullionV = step(0.486, fX) * step(fX, 0.514) * wMask;
              float mullionH = (styleId > 1.5) ? step(0.56, fY) * step(fY, 0.582) * wMask : 0.0;
              float mullions = max(mullionV, mullionH);

              metalFrameMask = clamp(outerFrame - wMask + mullions, 0.0, 1.0);
              glassMask = clamp(wMask - mullions, 0.0, 1.0);

              // Subtle light concrete window sill ledge & drip shadow underneath
              float sillBand = step(winMarginX - 0.04, fX) * step(fX, 1.0 - winMarginX + 0.04) *
                               step(winBottom - 0.055, fY) * step(fY, winBottom - 0.022);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.16 + vec3(0.03), sillBand * 0.7);
              diffuseColor.rgb *= 1.0 - 0.14 * step(winMarginX - 0.03, fX) * step(fX, 1.0 - winMarginX + 0.03) *
                                  step(winBottom - 0.085, fY) * step(fY, winBottom - 0.055);

              // Dark anodized aluminum window frame
              vec3 frameCol = (styleId > 1.5) ? vec3(0.14, 0.15, 0.17) : vec3(0.20, 0.19, 0.18);
              diffuseColor.rgb = mix(diffuseColor.rgb, frameCol, metalFrameMask);

              // Integer-locked per-room variation
              float roomHash = hashCell(vec2(colIdx + seedIdx, floorIdx * 3.0 + seedIdx));
              float roomTone = hashCell(vec2(colIdx * 2.0 + 7.0, floorIdx + seedIdx));

              // Fake interior parallax depth shifted by view angle
              float projX = dot(viewDirW, wallRight);
              float projY = viewDirW.y;
              float innerU = clamp((fX - winMarginX) / max(0.05, 1.0 - 2.0 * winMarginX), 0.0, 1.0);
              float innerV = clamp((fY - winBottom) / max(0.05, winTop - winBottom), 0.0, 1.0);
              float pU = clamp(innerU - projX * 0.18, 0.0, 1.0);
              float pV = clamp(innerV - projY * 0.16, 0.0, 1.0);
              float roomCeiling = smoothstep(0.76, 0.96, pV);
              float roomFloor = smoothstep(0.22, 0.02, pV);
              float blindMask = step(0.62, roomTone) * step(0.55 + 0.25 * fract(roomHash * 3.1), pV);

              // Crisp daytime sky-to-horizon reflection tint + parallax interior depth
              float fresnel = pow(1.0 - clamp(abs(dot(wNorm, viewDirW)), 0.0, 1.0), 3.0);
              vec3 skyGrad = mix(vec3(0.14, 0.20, 0.27), vec3(0.46, 0.60, 0.74), clamp(innerV * 1.15 + fresnel * 0.35, 0.0, 1.0));
              vec3 darkRoom = mix(vec3(0.09, 0.11, 0.15), vec3(0.22, 0.25, 0.29), 0.45 + 0.35 * roomCeiling - 0.15 * roomFloor);
              vec3 dayGlass = mix(darkRoom, skyGrad, 0.56 + 0.30 * fresnel);
              dayGlass = mix(dayGlass, vec3(0.58, 0.56, 0.52), blindMask * 0.36);

              // Recessed shadow along top & left edges of each glass pane
              float recessAo = smoothstep(0.0, 0.12, innerU) * smoothstep(1.0, 0.88, innerV);
              dayGlass *= mix(0.70, 1.0, recessAo);
              dayGlass *= (0.86 + 0.22 * roomTone);
              diffuseColor.rgb = mix(diffuseColor.rgb, dayGlass, glassMask * 0.92);

              // Warm tungsten / cool office fluorescent night illumination
              float litThreshold = (styleId < 0.5) ? 0.56 : 0.38;
              float isLit = step(litThreshold, roomHash);
              vec3 nightRoomCol = mix(vec3(1.0, 0.80, 0.48), vec3(0.72, 0.88, 1.0), step(0.68, roomTone));
              float interiorGrad = (0.70 + 0.30 * (1.0 - pV)) * (0.85 + 0.15 * sin(pU * 3.14159));
              interiorGrad *= mix(1.0, 0.52, blindMask);
              procGlow += nightRoomCol * interiorGrad * glassMask * isLit * uNightMix * 0.96;
            }
          }
          // Ground rain-splash & street grime fade near sidewalk level
          float dirt = 0.83 + 0.17 * smoothstep(0.0, 2.8, vM);
          diffuseColor.rgb *= dirt;
        }

        // Apply Blender/pre-baked ground & street-canyon ambient occlusion
        diffuseColor.rgb *= bakedAo;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float isGlassPane = max(glassMask, shopGroundMask);
        float wallRough = clamp(0.68 + wallRoughTex * 0.26, 0.66, 0.94);
        roughnessFactor = mix(wallRough, 0.34, metalFrameMask);
        roughnessFactor = mix(roughnessFactor, 0.11, isGlassPane);`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        float isGlassMetal = max(glassMask, shopGroundMask);
        metalnessFactor = mix(metalnessFactor, 0.46, metalFrameMask);
        metalnessFactor = mix(metalnessFactor, 0.58, isGlassMetal);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (vWallUv.y >= -0.01) {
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

  // 6. Storefront Signage Material (Day + Glowing Night Backlight)
  const signageMaterial = new THREE.MeshStandardMaterial({
    map: signageAtlas,
    emissiveMap: signageAtlas,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.18,
    roughness: 0.36,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });

  return {
    sharedUniforms,
    groundMaterial,
    roadMaterial,
    sidewalkMaterial,
    crosswalkMaterial,
    buildingMaterial,
    signageMaterial,
    signageAtlas,
    mapsynthTextures,
  };
}
