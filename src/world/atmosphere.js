import * as THREE from 'three';

const PRESETS = {
  day: {
    id: 'day',
    label: '昼',
    clock: '15:40',
    nightMix: 0.0,
    duskMix: 0.0,
    skyTop: new THREE.Color('#1f5da8'),
    skyMid: new THREE.Color('#5694da'),
    skyHorizon: new THREE.Color('#cde1f6'),
    skyGround: new THREE.Color('#8a857b'),
    hazeColor: new THREE.Color('#dbe9f7'),
    fogColor: new THREE.Color('#d2e1f0'),
    fogDensity: 0.00062,
    hemiSky: new THREE.Color('#d4e6fa'),
    hemiGround: new THREE.Color('#5d5a54'),
    hemiIntensity: 1.18,
    sunColor: new THREE.Color('#fff8ec'),
    sunDiscColor: new THREE.Color('#fffdf5'),
    sunIntensity: 2.32,
    sunOffset: new THREE.Vector3(-56, 66, 40),
    sunDiscSize: 0.9986,
    sunHaloPower: 16.0,
    sunGlowStrength: 0.26,
    cloudColor: new THREE.Color('#ffffff'),
    cloudMid: new THREE.Color('#e2ebf5'),
    cloudShade: new THREE.Color('#a6bad0'),
    cloudOpacity: 0.76,
    cloudCoverage: 0.32,
    fillIntensity: 0.22,
    envIntensity: 0.95,
  },
  dusk: {
    id: 'dusk',
    label: '夕',
    clock: '17:15',
    nightMix: 0.52,
    duskMix: 1.0,
    skyTop: new THREE.Color('#26385b'),
    skyMid: new THREE.Color('#745770'),
    skyHorizon: new THREE.Color('#ea965b'),
    skyGround: new THREE.Color('#4a3c37'),
    hazeColor: new THREE.Color('#ffaa60'),
    fogColor: new THREE.Color('#bd8262'),
    fogDensity: 0.00182,
    hemiSky: new THREE.Color('#a0adc9'),
    hemiGround: new THREE.Color('#4f4039'),
    hemiIntensity: 0.78,
    sunColor: new THREE.Color('#ff9d50'),
    sunDiscColor: new THREE.Color('#ffd6a2'),
    sunIntensity: 1.65,
    sunOffset: new THREE.Vector3(-82, 27, 36),
    sunDiscSize: 0.9978,
    sunHaloPower: 11.5,
    sunGlowStrength: 0.68,
    cloudColor: new THREE.Color('#f8b98b'),
    cloudMid: new THREE.Color('#c88b82'),
    cloudShade: new THREE.Color('#664f66'),
    cloudOpacity: 0.54,
    cloudCoverage: 0.54,
    fillIntensity: 0.62,
    envIntensity: 0.60,
  },
  night: {
    id: 'night',
    label: '夜',
    clock: '19:45',
    nightMix: 1.0,
    duskMix: 0.0,
    skyTop: new THREE.Color('#0e172a'),
    skyMid: new THREE.Color('#1f2f4d'),
    skyHorizon: new THREE.Color('#36496a'),
    skyGround: new THREE.Color('#433e4e'),
    hazeColor: new THREE.Color('#51668b'),
    fogColor: new THREE.Color('#21304a'),
    fogDensity: 0.00180,
    hemiSky: new THREE.Color('#7d9ccf'),
    hemiGround: new THREE.Color('#524c5c'),
    hemiIntensity: 1.24,
    sunColor: new THREE.Color('#c0d6fa'),
    sunDiscColor: new THREE.Color('#ebf2ff'),
    sunIntensity: 1.06,
    sunOffset: new THREE.Vector3(42, 70, -48),
    sunDiscSize: 0.9992,
    sunHaloPower: 40.0,
    sunGlowStrength: 0.34,
    cloudColor: new THREE.Color('#394c6d'),
    cloudMid: new THREE.Color('#2a3a58'),
    cloudShade: new THREE.Color('#19243a'),
    cloudOpacity: 0.28,
    cloudCoverage: 0.32,
    fillIntensity: 7.2,
    envIntensity: 0.62,
  },
};

/**
 * Generates an equirectangular urban sky + cloud + multi-building horizon + asphalt ground
 * environment texture for crisp glass window and vehicle reflections via PMREMGenerator.
 */
function createProceduralEnvCanvas(preset) {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Vertical gradient: zenith -> mid sky -> bright urban horizon -> warm plaza/asphalt bounce
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, `#${preset.skyTop.getHexString()}`);
  grad.addColorStop(0.24, `#${preset.skyMid.getHexString()}`);
  grad.addColorStop(0.47, `#${preset.skyHorizon.getHexString()}`);
  grad.addColorStop(0.505, preset.id === 'night' ? '#4a4658' : preset.id === 'dusk' ? '#705248' : '#c6c2b8');
  grad.addColorStop(0.58, preset.id === 'night' ? '#363440' : preset.id === 'dusk' ? '#4c403c' : '#9a9489');
  grad.addColorStop(0.75, preset.id === 'night' ? '#252630' : preset.id === 'dusk' ? '#342c2a' : '#767168');
  grad.addColorStop(1.0, preset.id === 'night' ? '#1b1d26' : preset.id === 'dusk' ? '#2d2f33' : '#5c5750');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Distinct fair-weather white cumulus puffs on clear blue sky (keeps blue upper hemisphere dominant for silver/steel reflections)
  if (preset.id === 'day') {
    for (let i = 0; i < 16; i++) {
      const h1 = Math.sin(i * 78.233 + 1.7) * 43758.5453;
      const h2 = Math.sin(i * 39.425 + 4.3) * 24634.6345;
      const f1 = h1 - Math.floor(h1);
      const f2 = h2 - Math.floor(h2);
      const cx = f1 * w;
      const cy = 24 + f2 * 76;
      const rx = 18 + (i % 4) * 9;
      const ry = 7 + (i % 3) * 4;

      // Cool sky-blue-grey cumulus underside (#a6bad0)
      ctx.fillStyle = 'rgba(166, 186, 208, 0.44)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 3, rx * 0.96, ry * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();

      // Soft bright cloud midtone (#e2ebf5)
      ctx.fillStyle = 'rgba(226, 235, 245, 0.72)';
      ctx.beginPath();
      ctx.ellipse(cx - 3, cy + 0.5, rx * 0.88, ry * 0.84, 0, 0, Math.PI * 2);
      ctx.fill();

      // Crisp sunlit white cumulus puffs (#ffffff)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
      ctx.beginPath();
      ctx.ellipse(cx + 2, cy - 2, rx * 0.68, ry * 0.74, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx - rx * 0.28, cy - 1, rx * 0.42, ry * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Crisp clear sky-blue horizon mist band right above the city silhouette
    const hGlow = ctx.createLinearGradient(0, 94, 0, 129);
    hGlow.addColorStop(0.0, 'rgba(205, 225, 246, 0.0)');
    hGlow.addColorStop(1.0, 'rgba(219, 233, 247, 0.56)');
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, 94, w, 35);
  } else {
    const cloudCount = preset.id === 'night' ? 14 : 26;
    for (let i = 0; i < cloudCount; i++) {
      const h1 = Math.sin(i * 78.233 + 1.3) * 43758.5453;
      const h2 = Math.sin(i * 39.425 + 4.7) * 24634.6345;
      const f1 = h1 - Math.floor(h1);
      const f2 = h2 - Math.floor(h2);
      const cx = f1 * w;
      const cy = 18 + f2 * 78;
      const rx = 28 + (i % 5) * 14;
      const ry = 7 + (i % 3) * 5;

      // Cloud underside shade
      ctx.fillStyle =
        preset.id === 'dusk' ? 'rgba(98, 72, 92, 0.28)' : 'rgba(34, 46, 70, 0.25)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 2.5, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sunlit cloud top
      ctx.fillStyle =
        preset.id === 'dusk' ? 'rgba(255, 194, 146, 0.28)' : 'rgba(84, 108, 148, 0.16)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.92, ry * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Far distant mountain / haze silhouette band
  ctx.fillStyle =
    preset.id === 'night'
      ? 'rgba(24, 34, 54, 0.65)'
      : preset.id === 'dusk'
        ? 'rgba(92, 66, 78, 0.45)'
        : 'rgba(148, 174, 204, 0.36)';
  ctx.beginPath();
  ctx.moveTo(0, 130);
  for (let x = 0; x <= w; x += 8) {
    const a = (x / w) * Math.PI * 2;
    const mh = 8 + Math.max(0, Math.sin(a * 3.0 + 0.4)) * 10 + Math.sin(a * 9.0) * 3.5;
    ctx.lineTo(x, 128 - mh);
  }
  ctx.lineTo(w, 132);
  ctx.closePath();
  ctx.fill();

  // Mid-ground multi-building urban skyline band (sunlit urban blue-grey silhouettes in daytime so metals stay silvery-blue)
  const midBldgColor =
    preset.id === 'night'
      ? 'rgba(16, 21, 32, 0.88)'
      : preset.id === 'dusk'
        ? 'rgba(56, 44, 52, 0.70)'
        : 'rgba(132, 146, 162, 0.58)';
  for (let x = 0; x < w; x += 10) {
    const hash = Math.sin(x * 12.9898 + 2.1) * 43758.5453;
    const f = hash - Math.floor(hash);
    const bw = 7 + Math.floor(f * 6);
    const bh = 10 + Math.floor(f * f * (preset.id === 'night' ? 28 : 26));
    ctx.fillStyle = midBldgColor;
    ctx.fillRect(x, 128 - bh, bw, bh + 8);

    // Subtle sunlit roof cornice reflection on top edge
    ctx.fillStyle =
      preset.id === 'day'
        ? 'rgba(246, 250, 255, 0.65)'
        : preset.id === 'dusk'
          ? 'rgba(255, 178, 118, 0.28)'
          : 'rgba(92, 118, 158, 0.18)';
    ctx.fillRect(x, 128 - bh, bw, 1.5);
  }

  // Foreground low-rise streetfront building row (sunlit concrete/ivory/warm-beige tones for realistic daytime metallic horizon reflections)
  const fgBldgColors =
    preset.id === 'night'
      ? ['#101520', '#161c29', '#121824']
      : preset.id === 'dusk'
        ? ['#3b2f35', '#4a3a3d', '#332b34']
        : ['#949ba4', '#aba59b', '#818892'];
  for (let x = 0; x < w; x += 14) {
    const hash = Math.sin(x * 27.43 + 9.7) * 43758.5453;
    const f = hash - Math.floor(hash);
    const bw = 11 + Math.floor(f * 8);
    const bh = 8 + Math.floor(f * 16);
    const topY = 132 - bh;
    ctx.fillStyle = fgBldgColors[Math.floor(f * 3) % 3];
    ctx.fillRect(x, topY, bw, bh + 12);

    // Crisp horizontal storefront / floor window band reflection
    ctx.fillStyle =
      preset.id === 'day'
        ? 'rgba(218, 236, 255, 0.65)'
        : preset.id === 'dusk'
          ? 'rgba(255, 204, 134, 0.45)'
          : 'rgba(255, 208, 130, 0.65)';
    for (let ry = topY + 3; ry < 130; ry += 5) {
      if (preset.id === 'day' || ((Math.floor(x + ry) * 13) % 3 !== 0)) {
        ctx.fillRect(x + 2, ry, Math.max(2, bw - 4), 2);
      }
    }
  }

  // Warm city window / neon / streetlight specks along dusk & night horizons
  if (preset.id === 'dusk' || preset.id === 'night') {
    const glowAlpha = preset.id === 'night' ? 0.90 : 0.48;
    for (let i = 0; i < 110; i++) {
      const hx = (Math.sin(i * 41.7) * 0.5 + 0.5) * w;
      const hy = 118 + (Math.cos(i * 19.3) * 0.5 + 0.5) * 18;
      ctx.fillStyle =
        i % 4 === 0
          ? `rgba(176, 214, 255, ${glowAlpha * 0.65})`
          : i % 9 === 0
            ? `rgba(255, 130, 110, ${glowAlpha * 0.72})`
            : `rgba(255, 202, 122, ${glowAlpha})`;
      ctx.fillRect(hx, hy, i % 5 === 0 ? 4 : 2, 2.5);
    }
  }

  // Directional solar / lunar reflection lobe matching preset sunOffset
  const sunDir = preset.sunOffset.clone().normalize();
  const u = (Math.atan2(sunDir.z, sunDir.x) / (Math.PI * 2) + 0.5) * w;
  const v = (0.5 - Math.asin(THREE.MathUtils.clamp(sunDir.y, -1, 1)) / Math.PI) * h;

  const haloR = preset.id === 'dusk' ? 92 : preset.id === 'day' ? 104 : 72;
  const sunGrad = ctx.createRadialGradient(u, v, 2, u, v, haloR);
  if (preset.id === 'day') {
    sunGrad.addColorStop(0.0, 'rgba(255, 253, 246, 0.96)');
    sunGrad.addColorStop(0.22, 'rgba(232, 242, 255, 0.46)');
    sunGrad.addColorStop(1.0, 'rgba(180, 212, 248, 0.0)');
  } else if (preset.id === 'dusk') {
    sunGrad.addColorStop(0.0, 'rgba(255, 234, 184, 0.98)');
    sunGrad.addColorStop(0.24, 'rgba(255, 152, 80, 0.66)');
    sunGrad.addColorStop(1.0, 'rgba(235, 110, 62, 0.0)');
  } else {
    sunGrad.addColorStop(0.0, 'rgba(222, 238, 255, 0.82)');
    sunGrad.addColorStop(0.3, 'rgba(130, 168, 235, 0.28)');
    sunGrad.addColorStop(1.0, 'rgba(80, 110, 175, 0.0)');
  }
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle warm sunlit plaza/asphalt ground bounce (keeps canopy soffits and curved steel undersides luminous instead of muddy black)
  if (preset.id === 'day') {
    const gBand = ctx.createLinearGradient(0, 134, 0, 200);
    gBand.addColorStop(0.0, 'rgba(226, 218, 202, 0.30)');
    gBand.addColorStop(0.45, 'rgba(176, 170, 158, 0.16)');
    gBand.addColorStop(1.0, 'rgba(128, 122, 114, 0.0)');
    ctx.fillStyle = gBand;
    ctx.fillRect(0, 134, w, 66);
  } else {
    const gBand = ctx.createLinearGradient(0, 134, 0, 176);
    gBand.addColorStop(0.0, preset.id === 'night' ? 'rgba(255, 182, 98, 0.26)' : 'rgba(255, 146, 78, 0.28)');
    gBand.addColorStop(0.5, preset.id === 'night' ? 'rgba(120, 150, 200, 0.08)' : 'rgba(160, 110, 90, 0.08)');
    gBand.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = gBand;
    ctx.fillRect(0, 134, w, 42);
  }

  return canvas;
}

export class AtmosphereSystem {
  constructor(scene, sharedUniforms, renderer = null, options = {}) {
    this.scene = scene;
    this.sharedUniforms = sharedUniforms;
    this.renderer = renderer;

    this.currentPresetKey = 'day';
    this.targetPreset = PRESETS.day;
    this.nightMix = 0.0;
    this.duskMix = 0.0;
    this._shadowFrustumHalf = options.shadowFrustumHalf ?? 35;
    this._shadowMapSize = options.shadowMapSize ?? 1536;

    // Pre-generate 3 ultra-lightweight PMREM environment maps once at startup
    this._envTargets = {};
    if (this.renderer && typeof THREE.PMREMGenerator === 'function') {
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        pmrem.compileEquirectangularShader();
        for (const [key, preset] of Object.entries(PRESETS)) {
          const canvas = createProceduralEnvCanvas(preset);
          const eqTex = new THREE.CanvasTexture(canvas);
          eqTex.mapping = THREE.EquirectangularReflectionMapping;
          eqTex.colorSpace = THREE.SRGBColorSpace;
          const rt = pmrem.fromEquirectangular(eqTex);
          this._envTargets[key] = rt;
          eqTex.dispose();
        }
        pmrem.dispose();

        if (this._envTargets.day) {
          this.scene.environment = this._envTargets.day.texture;
          this.scene.environmentIntensity = PRESETS.day.envIntensity;
        }
      } catch (err) {
        console.warn('PMREM environment generation skipped:', err);
      }
    }

    // Fog
    this.scene.fog = new THREE.FogExp2(`#${PRESETS.day.fogColor.getHexString()}`, PRESETS.day.fogDensity);

    // Enhanced Photographic Procedural Sky Dome (overcast-clear pale-celeste sky, layered stratocumulus clouds, horizon mist, ACES + sRGB output)
    const skyGeom = new THREE.SphereGeometry(2600, 32, 20);
    const initialSunDir = PRESETS.day.sunOffset.clone().normalize();
    this.skyUniforms = {
      uTopColor: { value: PRESETS.day.skyTop.clone() },
      uMidColor: { value: PRESETS.day.skyMid.clone() },
      uHorizonColor: { value: PRESETS.day.skyHorizon.clone() },
      uHazeColor: { value: PRESETS.day.hazeColor.clone() },
      uSunColor: { value: PRESETS.day.sunDiscColor.clone() },
      uSunDir: { value: initialSunDir },
      uSunDiscSize: { value: PRESETS.day.sunDiscSize },
      uSunHaloPower: { value: PRESETS.day.sunHaloPower },
      uSunGlowStrength: { value: PRESETS.day.sunGlowStrength },
      uCloudColor: { value: PRESETS.day.cloudColor.clone() },
      uCloudMid: { value: PRESETS.day.cloudMid.clone() },
      uCloudShade: { value: PRESETS.day.cloudShade.clone() },
      uCloudOpacity: { value: PRESETS.day.cloudOpacity },
      uCloudCoverage: { value: PRESETS.day.cloudCoverage },
      uTime: this.sharedUniforms?.uTime ?? { value: 0.0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uHazeColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uSunDiscSize;
        uniform float uSunHaloPower;
        uniform float uSunGlowStrength;
        uniform vec3 uCloudColor;
        uniform vec3 uCloudMid;
        uniform vec3 uCloudShade;
        uniform float uCloudOpacity;
        uniform float uCloudCoverage;
        uniform float uTime;
        varying vec3 vDir;

        float skyHash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float skyNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = skyHash(i);
          float b = skyHash(i + vec2(1.0, 0.0));
          float c = skyHash(i + vec2(0.0, 1.0));
          float d = skyHash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float skyFbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += amp * skyNoise(p);
            p = rot * p * 2.03 + vec2(7.1, 3.4);
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vDir);
          float h = dir.y;
          float hClamped = clamp(h, 0.0, 1.0);

          // 3-stop atmospheric sky gradient (luminous horizon mist -> clear cerulean mid -> deep zenith blue)
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, hClamped));
          col = mix(col, uTopColor, smoothstep(0.15, 0.72, hClamped));

          // Soft directional Mie haze near horizon toward sun/moon
          vec3 sunDir = normalize(uSunDir);
          float sunDot = max(dot(dir, sunDir), 0.0);
          float horizonBand = pow(1.0 - hClamped, 4.2);
          col = mix(col, uHazeColor, horizonBand * (0.20 + 0.28 * pow(sunDot, 2.2)));

          // Distinct fair-weather cumulus puffs + delicate sparse cirrus visible down to street-level pitch
          float cloudOcclusion = 0.0;
          if (h > 0.012) {
            vec2 cloudUv = dir.xz / (max(dir.y, 0.03) + 0.16) * 0.62;
            vec2 uvLow = cloudUv + vec2(uTime * 0.0038, uTime * 0.0014);
            vec2 uvHigh = cloudUv * 1.65 + vec2(uTime * 0.0022, -uTime * 0.0009);

            // Multi-scale cumulus density: sculpted puffy banks + crisp billow edge detail
            float lowShape = skyFbm(uvLow);
            float lowDetail = skyFbm(uvLow * 2.35 - vec2(uTime * 0.0018, 0.0));
            float lowWisp = skyNoise(uvLow * 5.2 + vec2(1.7, -2.9));
            float lowDensity = lowShape * 0.64 + lowDetail * 0.28 + lowWisp * 0.08;

            // Directional shading sample toward sun for authentic sunlit white tops vs soft sky-blue undersides
            float sunShape = skyFbm(uvLow + sunDir.xz * 0.22);
            float sunDetail = skyNoise(uvLow * 2.35 + sunDir.xz * 0.18 - vec2(uTime * 0.0018, 0.0));
            float sunSample = sunShape * 0.72 + sunDetail * 0.28;

            float edgeLow = mix(0.61, 0.38, clamp(uCloudCoverage, 0.0, 1.0));
            float lowMask = smoothstep(edgeLow, edgeLow + 0.11, lowDensity);
            float coreDepth = smoothstep(edgeLow + 0.05, edgeLow + 0.20, lowDensity);

            // Delicate sparse high cirrus wisps without washing out the clear blue sky
            float highShape = skyFbm(uvHigh + vec2(3.7, -1.9));
            float highMask = smoothstep(edgeLow + 0.10, edgeLow + 0.30, highShape) * 0.16;

            float zenithOpen = 1.0 - smoothstep(0.72, 1.0, h) * 0.28;
            float horizonFade = smoothstep(0.02, 0.14, dir.y);
            float sunRim = pow(sunDot, 3.6) * 0.34;

            // Crisp sunlit white cumulus tops/billows with clean cool blue-grey undersides
            float edgeBand = lowMask * (1.0 - smoothstep(0.18, 0.85, coreDepth));
            float slopeLight = (lowDensity - sunSample) * 3.1;
            float lightTerm = clamp(0.62 + slopeLight - coreDepth * 0.24 + sunRim * 0.85 + edgeBand * 0.28, 0.0, 1.0);

            vec3 lowCol = mix(uCloudShade, uCloudMid, smoothstep(0.0, 0.42, lightTerm));
            lowCol = mix(lowCol, uCloudColor, smoothstep(0.36, 0.78, lightTerm));
            lowCol = mix(lowCol, uCloudColor, edgeBand * (0.28 + sunRim * 0.55));

            // Blend delicate cirrus wisps first, then distinct fair-weather cumulus puffs
            col = mix(col, mix(uCloudMid, uCloudColor, 0.90), highMask * horizonFade * uCloudOpacity * 0.42);
            float lowAlpha = lowMask * horizonFade * zenithOpen * uCloudOpacity;
            col = mix(col, lowCol, lowAlpha);
            cloudOcclusion = lowAlpha;
          }

          // Soft solar/lunar halo + disc subtly diffused behind overcast clouds
          float haloWide = pow(sunDot, uSunHaloPower) * uSunGlowStrength * (1.0 + cloudOcclusion * 0.25);
          float haloTight = pow(sunDot, uSunHaloPower * 6.5) * (uSunGlowStrength * 0.95) * (1.0 - cloudOcclusion * 0.45);
          float disc = smoothstep(uSunDiscSize - 0.0014, uSunDiscSize + 0.0005, dot(dir, sunDir)) * (1.0 - cloudOcclusion * 0.72);
          float vis = smoothstep(-0.04, 0.04, h);
          col += uSunColor * (haloWide + haloTight + disc * 1.15) * vis;

          // Subtle darkening below mathematical horizon
          col = mix(col * 0.88, col, smoothstep(-0.08, 0.02, h));

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(skyGeom, skyMat);
    this.skyMesh.renderOrder = -10;
    this.skyMesh.userData.skipGtao = true;
    this.scene.add(this.skyMesh);

    // Hemisphere ambient light
    this.hemiLight = new THREE.HemisphereLight(
      PRESETS.day.hemiSky,
      PRESETS.day.hemiGround,
      PRESETS.day.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    // Wide texel-snapped directional shadow frustum following the player
    this.dirLight = new THREE.DirectionalLight(PRESETS.day.sunColor, PRESETS.day.sunIntensity);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(this._shadowMapSize, this._shadowMapSize);
    this.dirLight.shadow.camera.near = 4;
    this.dirLight.shadow.camera.far = 190;
    const d = this._shadowFrustumHalf;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.00045;
    this.dirLight.shadow.normalBias = 0.036;
    this.dirLight.shadow.camera.updateProjectionMatrix();
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    // Warm streetlamp fill light near protagonist at dusk/night
    this.streetFillLight = new THREE.PointLight('#ffbe73', PRESETS.day.fillIntensity, 22, 1.6);
    this.scene.add(this.streetFillLight);

    this._sunOffset = PRESETS.day.sunOffset.clone();
    this._sunDirScratch = new THREE.Vector3();
    this._lightFwdScratch = new THREE.Vector3();
    this._lightRightScratch = new THREE.Vector3();
    this._lightUpScratch = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
    this._snapTargetScratch = new THREE.Vector3();

    this._syncClockDom(PRESETS.day);
  }

  _syncClockDom(preset) {
    if (typeof document === 'undefined' || !preset?.clock) return;
    const clockEl = document.getElementById('hud-clock');
    if (clockEl) {
      clockEl.textContent = preset.clock;
    }
  }

  setMode(modeKey) {
    if (!PRESETS[modeKey]) return PRESETS[this.currentPresetKey];
    this.currentPresetKey = modeKey;
    this.targetPreset = PRESETS[modeKey];
    if (this._envTargets[modeKey]) {
      this.scene.environment = this._envTargets[modeKey].texture;
    }
    this._syncClockDom(this.targetPreset);
    return this.targetPreset;
  }

  cycleMode() {
    const order = ['day', 'dusk', 'night'];
    const next = order[(order.indexOf(this.currentPresetKey) + 1) % order.length];
    return this.setMode(next);
  }

  getCurrentPreset() {
    return PRESETS[this.currentPresetKey];
  }

  setShadowsEnabled(enabled) {
    this.dirLight.castShadow = enabled;
  }

  setShadowMapSize(size) {
    const nextSize = size >= 2048 ? 2048 : size <= 1024 ? 1024 : 1536;
    if (this._shadowMapSize === nextSize) return;
    this._shadowMapSize = nextSize;
    this.dirLight.shadow.mapSize.set(nextSize, nextSize);
    if (this.dirLight.shadow.map) {
      this.dirLight.shadow.map.dispose();
      this.dirLight.shadow.map = null;
    }
  }

  update(dt, playerPos) {
    const tgt = this.targetPreset;
    const alpha = 1.0 - Math.exp(-dt * 3.8);

    this.nightMix = THREE.MathUtils.lerp(this.nightMix, tgt.nightMix, alpha);
    this.duskMix = THREE.MathUtils.lerp(this.duskMix, tgt.duskMix ?? 0.0, alpha);
    this.sharedUniforms.uNightMix.value = this.nightMix;

    this.skyUniforms.uTopColor.value.lerp(tgt.skyTop, alpha);
    this.skyUniforms.uMidColor.value.lerp(tgt.skyMid, alpha);
    this.skyUniforms.uHorizonColor.value.lerp(tgt.skyHorizon, alpha);
    this.skyUniforms.uHazeColor.value.lerp(tgt.hazeColor, alpha);
    this.skyUniforms.uSunColor.value.lerp(tgt.sunDiscColor, alpha);
    this.skyUniforms.uSunDiscSize.value = THREE.MathUtils.lerp(
      this.skyUniforms.uSunDiscSize.value,
      tgt.sunDiscSize,
      alpha
    );
    this.skyUniforms.uSunHaloPower.value = THREE.MathUtils.lerp(
      this.skyUniforms.uSunHaloPower.value,
      tgt.sunHaloPower,
      alpha
    );
    this.skyUniforms.uSunGlowStrength.value = THREE.MathUtils.lerp(
      this.skyUniforms.uSunGlowStrength.value,
      tgt.sunGlowStrength,
      alpha
    );
    this.skyUniforms.uCloudColor.value.lerp(tgt.cloudColor, alpha);
    this.skyUniforms.uCloudMid.value.lerp(tgt.cloudMid, alpha);
    this.skyUniforms.uCloudShade.value.lerp(tgt.cloudShade, alpha);
    this.skyUniforms.uCloudOpacity.value = THREE.MathUtils.lerp(
      this.skyUniforms.uCloudOpacity.value,
      tgt.cloudOpacity,
      alpha
    );
    this.skyUniforms.uCloudCoverage.value = THREE.MathUtils.lerp(
      this.skyUniforms.uCloudCoverage.value,
      tgt.cloudCoverage,
      alpha
    );

    this.scene.fog.color.lerp(tgt.fogColor, alpha);
    this.scene.fog.density = THREE.MathUtils.lerp(this.scene.fog.density, tgt.fogDensity, alpha);

    if (this.scene.environment) {
      this.scene.environmentIntensity = THREE.MathUtils.lerp(
        this.scene.environmentIntensity,
        tgt.envIntensity,
        alpha
      );
    }

    this.hemiLight.color.lerp(tgt.hemiSky, alpha);
    this.hemiLight.groundColor.lerp(tgt.hemiGround, alpha);
    this.hemiLight.intensity = THREE.MathUtils.lerp(this.hemiLight.intensity, tgt.hemiIntensity, alpha);

    this.dirLight.color.lerp(tgt.sunColor, alpha);
    this.dirLight.intensity = THREE.MathUtils.lerp(this.dirLight.intensity, tgt.sunIntensity, alpha);
    this._sunOffset.lerp(tgt.sunOffset, alpha);

    this._sunDirScratch.copy(this._sunOffset).normalize();
    this.skyUniforms.uSunDir.value.copy(this._sunDirScratch);

    this.streetFillLight.intensity = THREE.MathUtils.lerp(
      this.streetFillLight.intensity,
      tgt.fillIntensity,
      alpha
    );

    if (playerPos) {
      this.skyMesh.position.set(playerPos.x, 0, playerPos.z);

      // Texel-snap directional shadow camera target in light space so shadows never shimmer when walking
      const texelSize = (this._shadowFrustumHalf * 2.0) / Math.max(1, this._shadowMapSize);
      this._lightFwdScratch.copy(this._sunDirScratch).negate();
      this._lightRightScratch.crossVectors(this._worldUp, this._lightFwdScratch);
      if (this._lightRightScratch.lengthSq() < 1e-5) {
        this._lightRightScratch.set(1, 0, 0);
      } else {
        this._lightRightScratch.normalize();
      }
      this._lightUpScratch.crossVectors(this._lightFwdScratch, this._lightRightScratch).normalize();

      const rx = Math.round(playerPos.dot(this._lightRightScratch) / texelSize) * texelSize;
      const uy = Math.round(playerPos.dot(this._lightUpScratch) / texelSize) * texelSize;
      const fz = playerPos.dot(this._lightFwdScratch);

      this._snapTargetScratch
        .set(0, 0, 0)
        .addScaledVector(this._lightRightScratch, rx)
        .addScaledVector(this._lightUpScratch, uy)
        .addScaledVector(this._lightFwdScratch, fz);

      this.dirLight.target.position.copy(this._snapTargetScratch);
      this.dirLight.position.copy(this._snapTargetScratch).add(this._sunOffset);
      this.dirLight.target.updateMatrixWorld();

      this.streetFillLight.position.set(playerPos.x, playerPos.y + 4.4, playerPos.z);
    }
  }

  dispose() {
    for (const rt of Object.values(this._envTargets)) {
      rt.dispose();
    }
    this._envTargets = {};
  }
}
