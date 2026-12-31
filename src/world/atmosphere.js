import * as THREE from 'three';
import { computeSanoSunMoonState } from './solarEphemeris.js';

const DEFAULT_SHADOW_LIGHT_DIST = 96.0;
const DEFAULT_SHADOW_FRUSTUM_HALF = 24;
const MAX_SHADOW_FRUSTUM_HALF = 26;
const MIN_SHADOW_FRUSTUM_HALF = 12;

/**
 * Vernal Equinox 2026 anchor timestamps (JST = UTC+9) for Sano City, Tochigi
 * (`36.31620° N, 139.57895° E, 41.0 m`):
 * - day   (15:15 JST): crisp high-afternoon WSW sun (~30.3 deg alt, 245.0 deg az)
 * - dusk  (17:00 JST): golden hour west over Ashikaga/Mt. Mikamo (~10.1 deg alt, 262.9 deg az)
 * - night (19:45 JST): astronomical night with real Sano lunar azimuth (-22.3 deg sun alt)
 */
const PRESET_DATES = Object.freeze({
  day: new Date('2026-03-21T06:15:00.000Z'),
  dusk: new Date('2026-03-21T08:00:00.000Z'),
  night: new Date('2026-03-21T10:45:00.000Z'),
});

function normalizeModeKey(modeKey) {
  if (modeKey === 'sunset') return 'dusk';
  return modeKey;
}

function buildPresetFromEphemeris(id, ephemeris, overrides) {
  const lightDir = ephemeris.activeLightDir.clone().normalize();
  const skySunDir = (ephemeris.lightBody === 'sun' ? ephemeris.sunDir : ephemeris.activeLightDir)
    .clone()
    .normalize();
  const sunOffset = lightDir.clone().multiplyScalar(DEFAULT_SHADOW_LIGHT_DIST);

  return {
    id,
    clock: ephemeris.jstClock,
    sunOffset,
    sunDir: skySunDir,
    ephemeris,
    ...overrides,
  };
}

function buildPresets() {
  const dayEph = computeSanoSunMoonState(PRESET_DATES.day);
  const duskEph = computeSanoSunMoonState(PRESET_DATES.dusk);
  const nightEph = computeSanoSunMoonState(PRESET_DATES.night);

  const daySunColor = new THREE.Color('#fff7e8').lerp(new THREE.Color(dayEph.scattering.warmTintHex), 0.35);
  const duskSunColor = new THREE.Color('#ff9a4a').lerp(new THREE.Color(duskEph.scattering.warmTintHex), 0.38);
  const nightSunColor = new THREE.Color('#c2d8fc').lerp(
    new THREE.Color(nightEph.scattering.warmTintHex),
    0.45,
  );

  return {
    day: buildPresetFromEphemeris('day', dayEph, {
      label: '昼',
      nightMix: 0.0,
      duskMix: 0.0,
      skyTop: new THREE.Color('#1b5db8'),
      skyMid: new THREE.Color('#4c93e5'),
      skyHorizon: new THREE.Color('#cde3fa'),
      skyGround: new THREE.Color('#8e897f'),
      hazeColor: new THREE.Color('#e5f1ff'),
      fogColor: new THREE.Color('#d4e6f7'),
      fogDensity: 0.00026,
      hemiSky: new THREE.Color('#d8ebff'),
      hemiGround: new THREE.Color('#6c655c'),
      hemiIntensity: 1.24,
      sunColor: daySunColor,
      sunDiscColor: new THREE.Color('#fffdf5'),
      sunIntensity: 2.48,
      sunDiscSize: 0.9988,
      sunHaloPower: 22.0,
      sunGlowStrength: 0.24,
      cloudColor: new THREE.Color('#ffffff'),
      cloudMid: new THREE.Color('#e8f1fb'),
      cloudShade: new THREE.Color('#b6cce4'),
      cloudOpacity: 0.0,
      cloudCoverage: 0.0,
      fillIntensity: 0.16,
      envIntensity: 0.98,
    }),
    dusk: buildPresetFromEphemeris('dusk', duskEph, {
      label: '夕',
      nightMix: 0.52,
      duskMix: 1.0,
      skyTop: new THREE.Color('#233860'),
      skyMid: new THREE.Color('#725574'),
      skyHorizon: new THREE.Color('#ee9758'),
      skyGround: new THREE.Color('#4a3c37'),
      hazeColor: new THREE.Color('#ffab62'),
      fogColor: new THREE.Color('#c28564'),
      fogDensity: 0.00105,
      hemiSky: new THREE.Color('#a4b0cc'),
      hemiGround: new THREE.Color('#56443b'),
      hemiIntensity: 0.84,
      sunColor: duskSunColor,
      sunDiscColor: new THREE.Color('#ffd8a4'),
      sunIntensity: 1.78,
      sunDiscSize: 0.998,
      sunHaloPower: 13.0,
      sunGlowStrength: 0.64,
      cloudColor: new THREE.Color('#f8be90'),
      cloudMid: new THREE.Color('#cc8f84'),
      cloudShade: new THREE.Color('#6e546c'),
      cloudOpacity: 0.12,
      cloudCoverage: 0.18,
      fillIntensity: 0.68,
      envIntensity: 0.64,
    }),
    night: buildPresetFromEphemeris('night', nightEph, {
      label: '夜',
      nightMix: 1.0,
      duskMix: 0.0,
      skyTop: new THREE.Color('#0c1528'),
      skyMid: new THREE.Color('#1b2c4a'),
      skyHorizon: new THREE.Color('#344a6e'),
      skyGround: new THREE.Color('#463f4c'),
      hazeColor: new THREE.Color('#4f668c'),
      fogColor: new THREE.Color('#1f2e48'),
      fogDensity: 0.00118,
      hemiSky: new THREE.Color('#7e9ed4'),
      hemiGround: new THREE.Color('#5e524e'),
      hemiIntensity: 1.28,
      sunColor: nightSunColor,
      sunDiscColor: new THREE.Color('#edf4ff'),
      sunIntensity: 1.12,
      sunDiscSize: 0.9992,
      sunHaloPower: 42.0,
      sunGlowStrength: 0.34,
      cloudColor: new THREE.Color('#394c6d'),
      cloudMid: new THREE.Color('#2a3a58'),
      cloudShade: new THREE.Color('#19243a'),
      cloudOpacity: 0.0,
      cloudCoverage: 0.0,
      fillIntensity: 7.4,
      envIntensity: 0.64,
    }),
  };
}

const PRESETS = buildPresets();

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

  // Clear Tochigi blue sky in daytime (zero cloud blobs — crisp cerulean sky reflections on glass & steel)
  if (preset.id === 'day') {
    const hGlow = ctx.createLinearGradient(0, 88, 0, 129);
    hGlow.addColorStop(0.0, 'rgba(205, 227, 250, 0.0)');
    hGlow.addColorStop(1.0, 'rgba(229, 241, 255, 0.42)');
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, 88, w, 41);
  } else if (preset.id === 'dusk') {
    // Subtle soft horizontal twilight airglow band over Mt. Mikamo (no chunky ellipses)
    const dGlow = ctx.createLinearGradient(0, 82, 0, 130);
    dGlow.addColorStop(0.0, 'rgba(238, 151, 88, 0.0)');
    dGlow.addColorStop(0.65, 'rgba(255, 174, 110, 0.22)');
    dGlow.addColorStop(1.0, 'rgba(255, 146, 78, 0.42)');
    ctx.fillStyle = dGlow;
    ctx.fillRect(0, 82, w, 48);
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
      if (preset.id === 'day' || (Math.floor(x + ry) * 13) % 3 !== 0) {
        ctx.fillRect(x + 2, ry, Math.max(2, bw - 4), 2);
      }
    }
  }

  // Warm city window / neon / streetlight specks along dusk & night horizons
  if (preset.id === 'dusk' || preset.id === 'night') {
    const glowAlpha = preset.id === 'night' ? 0.9 : 0.48;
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
    const requestedHalf = Number.isFinite(options.shadowFrustumHalf)
      ? options.shadowFrustumHalf
      : DEFAULT_SHADOW_FRUSTUM_HALF;
    this._shadowFrustumHalf = Math.max(
      MIN_SHADOW_FRUSTUM_HALF,
      Math.min(requestedHalf, MAX_SHADOW_FRUSTUM_HALF),
    );
    this._shadowMapSize = Number.isFinite(options.shadowMapSize) ? options.shadowMapSize : 1536;
    this._shadowLightDistance = DEFAULT_SHADOW_LIGHT_DIST;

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

    // Fog (crisp clear Tochigi daytime visibility; zero murk)
    this.scene.fog = new THREE.FogExp2(`#${PRESETS.day.fogColor.getHexString()}`, PRESETS.day.fogDensity);

    // Clear Tochigi Sky Dome Shader (zero NaNs, skips cloud FBM when opacity <= 0.001, ACES + sRGB safe)
    const skyGeom = new THREE.SphereGeometry(2600, 32, 20);
    const initialSunDir = PRESETS.day.sunDir.clone().normalize();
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
          vec3 dir = vDir / max(length(vDir), 1e-5);
          float h = dir.y;
          float hClamped = clamp(h, 0.0, 1.0);

          // 3-stop atmospheric sky gradient (luminous horizon -> clear cerulean mid -> deep zenith blue)
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, hClamped));
          col = mix(col, uTopColor, smoothstep(0.15, 0.72, hClamped));

          // Soft directional Rayleigh/Mie glow near horizon toward sun/moon
          vec3 sunDir = uSunDir / max(length(uSunDir), 1e-5);
          float sunDotRaw = dot(dir, sunDir);
          float sunDot = max(sunDotRaw, 0.0);
          float horizonBand = pow(max(1.0 - hClamped, 0.0), 4.2);
          col = mix(col, uHazeColor, horizonBand * (0.16 + 0.28 * pow(sunDot, 2.2)));

          // Skip cloud FBM completely for clear Tochigi day/night skies (zero cloud blobs, faster SwiftShader)
          float cloudOcclusion = 0.0;
          if (uCloudOpacity > 0.001 && h > 0.015) {
            vec2 cloudUv = dir.xz / (max(dir.y, 0.04) + 0.18) * 0.52;
            vec2 uvHigh = cloudUv * 1.45 + vec2(uTime * 0.0022, -uTime * 0.0008);
            float highShape = skyFbm(uvHigh + vec2(3.7, -1.9));
            float edgeLow = mix(0.68, 0.44, clamp(uCloudCoverage, 0.0, 1.0));
            float highMask = smoothstep(edgeLow, edgeLow + 0.26, highShape);
            float horizonFade = smoothstep(0.02, 0.16, dir.y);
            float zenithOpen = 1.0 - smoothstep(0.68, 1.0, h) * 0.4;
            float wispAlpha = highMask * horizonFade * zenithOpen * clamp(uCloudOpacity, 0.0, 1.0);
            vec3 wispCol = mix(uCloudMid, uCloudColor, clamp(0.45 + 0.55 * pow(sunDot, 2.4), 0.0, 1.0));
            col = mix(col, wispCol, wispAlpha);
            cloudOcclusion = wispAlpha * 0.5;
          }

          // Crisp solar/lunar halo + disc
          float safeHaloPow = max(uSunHaloPower, 0.5);
          float haloWide = pow(sunDot, safeHaloPow) * uSunGlowStrength;
          float haloTight = pow(sunDot, safeHaloPow * 6.0) * (uSunGlowStrength * 0.85) * (1.0 - cloudOcclusion * 0.35);
          float disc = smoothstep(uSunDiscSize - 0.0012, uSunDiscSize + 0.0005, sunDotRaw) * (1.0 - cloudOcclusion * 0.55);
          float vis = smoothstep(-0.04, 0.04, h);
          col += uSunColor * (haloWide + haloTight + disc * 1.15) * vis;

          // Subtle darkening below mathematical horizon
          col = mix(col * 0.88, col, smoothstep(-0.08, 0.02, h));
          col = clamp(col, vec3(0.0), vec3(6.0));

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
      PRESETS.day.hemiIntensity,
    );
    this.scene.add(this.hemiLight);

    // Tight texel-snapped directional shadow frustum following the player
    this.dirLight = new THREE.DirectionalLight(PRESETS.day.sunColor, PRESETS.day.sunIntensity);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(this._shadowMapSize, this._shadowMapSize);
    this.dirLight.shadow.camera.near = 6;
    this.dirLight.shadow.camera.far = 190;
    const d = this._shadowFrustumHalf;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this._updateShadowBias();
    this.dirLight.shadow.camera.updateProjectionMatrix();
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    // Warm streetlamp fill light near protagonist at dusk/night
    this.streetFillLight = new THREE.PointLight('#ffbe73', PRESETS.day.fillIntensity, 22, 1.6);
    this.scene.add(this.streetFillLight);

    this._sunOffset = PRESETS.day.sunOffset.clone();
    this._skySunDir = PRESETS.day.sunDir.clone().normalize();
    this._sunDirScratch = new THREE.Vector3();
    this._lightFwdScratch = new THREE.Vector3();
    this._lightRightScratch = new THREE.Vector3();
    this._lightUpScratch = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
    this._playerPosScratch = new THREE.Vector3();
    this._snapTargetScratch = new THREE.Vector3();

    this.dirLight.target.position.set(0, 0, 0);
    this.dirLight.position.copy(this._sunOffset);
    this.dirLight.target.updateMatrixWorld();
    this.dirLight.updateMatrixWorld();

    this._syncClockDom(PRESETS.day);
  }

  get sunLight() {
    return this.dirLight;
  }

  getShadowTexelSize() {
    return (this._shadowFrustumHalf * 2.0) / Math.max(1, this._shadowMapSize);
  }

  _updateShadowBias() {
    const texelSize = this.getShadowTexelSize();
    this.dirLight.shadow.bias = -0.00028;
    this.dirLight.shadow.normalBias = Number(
      THREE.MathUtils.clamp(texelSize * 0.65, 0.015, 0.032).toFixed(4),
    );
    this.dirLight.shadow.radius = 1.6;
  }

  _syncClockDom(preset) {
    if (typeof document === 'undefined' || !preset?.clock) return;
    const clockEl = document.getElementById('hud-clock');
    if (clockEl) {
      clockEl.textContent = preset.clock;
    }
  }

  _applyImmediate(preset) {
    this.nightMix = preset.nightMix;
    this.duskMix = preset.duskMix ?? 0.0;
    if (this.sharedUniforms?.uNightMix) {
      this.sharedUniforms.uNightMix.value = this.nightMix;
    }

    this.skyUniforms.uTopColor.value.copy(preset.skyTop);
    this.skyUniforms.uMidColor.value.copy(preset.skyMid);
    this.skyUniforms.uHorizonColor.value.copy(preset.skyHorizon);
    this.skyUniforms.uHazeColor.value.copy(preset.hazeColor);
    this.skyUniforms.uSunColor.value.copy(preset.sunDiscColor);
    this.skyUniforms.uSunDiscSize.value = preset.sunDiscSize;
    this.skyUniforms.uSunHaloPower.value = preset.sunHaloPower;
    this.skyUniforms.uSunGlowStrength.value = preset.sunGlowStrength;
    this.skyUniforms.uCloudColor.value.copy(preset.cloudColor);
    this.skyUniforms.uCloudMid.value.copy(preset.cloudMid);
    this.skyUniforms.uCloudShade.value.copy(preset.cloudShade);
    this.skyUniforms.uCloudOpacity.value = preset.cloudOpacity;
    this.skyUniforms.uCloudCoverage.value = preset.cloudCoverage;

    if (this.scene.fog) {
      this.scene.fog.color.copy(preset.fogColor);
      this.scene.fog.density = preset.fogDensity;
    }
    if (this.scene.environment) {
      this.scene.environmentIntensity = preset.envIntensity;
    }

    this.hemiLight.color.copy(preset.hemiSky);
    this.hemiLight.groundColor.copy(preset.hemiGround);
    this.hemiLight.intensity = preset.hemiIntensity;

    this.dirLight.color.copy(preset.sunColor);
    this.dirLight.intensity = preset.sunIntensity;
    this._sunOffset.copy(preset.sunOffset);
    this._skySunDir.copy(preset.sunDir).normalize();
    this.skyUniforms.uSunDir.value.copy(this._skySunDir);
    this.streetFillLight.intensity = preset.fillIntensity;

    this.dirLight.position.copy(this.dirLight.target.position).add(this._sunOffset);
    this.dirLight.target.updateMatrixWorld();
    this.dirLight.updateMatrixWorld();
  }

  setMode(modeKey, options = {}) {
    const normalized = normalizeModeKey(modeKey);
    if (!PRESETS[normalized]) return this.targetPreset ?? PRESETS[this.currentPresetKey];
    this.currentPresetKey = normalized;
    this.targetPreset = PRESETS[normalized];
    if (this._envTargets[normalized]) {
      this.scene.environment = this._envTargets[normalized].texture;
    }
    if (options?.immediate) {
      this._applyImmediate(this.targetPreset);
    }
    this._syncClockDom(this.targetPreset);
    return this.targetPreset;
  }

  setPreset(modeKey, options = {}) {
    return this.setMode(modeKey, options);
  }

  /**
   * Set atmosphere by preset key ('day' | 'dusk' | 'sunset' | 'night')
   * or compute a live Sano City astronomical state for a Date / ISO timestamp.
   */
  setTimeOfDay(modeOrDate, referenceDate = null, options = {}) {
    if (typeof modeOrDate === 'string') {
      const normalized = normalizeModeKey(modeOrDate);
      if (PRESETS[normalized]) {
        return this.setMode(normalized, options);
      }
    }

    const eph = computeSanoSunMoonState(modeOrDate, referenceDate);
    const nMix = eph.nightMix;
    const dMix = eph.duskMix;
    const baseKey = nMix >= 0.72 ? 'night' : dMix >= 0.35 ? 'dusk' : 'day';
    const base = PRESETS[baseKey];

    const customSkyTop = PRESETS.day.skyTop
      .clone()
      .lerp(PRESETS.dusk.skyTop, dMix)
      .lerp(PRESETS.night.skyTop, nMix);
    const customSkyMid = PRESETS.day.skyMid
      .clone()
      .lerp(PRESETS.dusk.skyMid, dMix)
      .lerp(PRESETS.night.skyMid, nMix);
    const customSkyHorizon = PRESETS.day.skyHorizon
      .clone()
      .lerp(PRESETS.dusk.skyHorizon, dMix)
      .lerp(PRESETS.night.skyHorizon, nMix);
    const customHaze = PRESETS.day.hazeColor
      .clone()
      .lerp(PRESETS.dusk.hazeColor, dMix)
      .lerp(PRESETS.night.hazeColor, nMix);
    const customFog = PRESETS.day.fogColor
      .clone()
      .lerp(PRESETS.dusk.fogColor, dMix)
      .lerp(PRESETS.night.fogColor, nMix);

    const customPreset = buildPresetFromEphemeris(baseKey, eph, {
      label: base.label,
      nightMix: nMix,
      duskMix: dMix,
      skyTop: customSkyTop,
      skyMid: customSkyMid,
      skyHorizon: customSkyHorizon,
      skyGround: base.skyGround.clone(),
      hazeColor: customHaze,
      fogColor: customFog,
      fogDensity: THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(PRESETS.day.fogDensity, PRESETS.dusk.fogDensity, dMix),
        PRESETS.night.fogDensity,
        nMix,
      ),
      hemiSky: PRESETS.day.hemiSky.clone().lerp(PRESETS.dusk.hemiSky, dMix).lerp(PRESETS.night.hemiSky, nMix),
      hemiGround: PRESETS.day.hemiGround
        .clone()
        .lerp(PRESETS.dusk.hemiGround, dMix)
        .lerp(PRESETS.night.hemiGround, nMix),
      hemiIntensity: THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(PRESETS.day.hemiIntensity, PRESETS.dusk.hemiIntensity, dMix),
        PRESETS.night.hemiIntensity,
        nMix,
      ),
      sunColor: new THREE.Color(eph.scattering.warmTintHex),
      sunDiscColor: base.sunDiscColor.clone(),
      sunIntensity: THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(PRESETS.day.sunIntensity, PRESETS.dusk.sunIntensity, dMix),
        PRESETS.night.sunIntensity,
        nMix,
      ),
      sunDiscSize: base.sunDiscSize,
      sunHaloPower: base.sunHaloPower,
      sunGlowStrength: THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(PRESETS.day.sunGlowStrength, PRESETS.dusk.sunGlowStrength, dMix),
        PRESETS.night.sunGlowStrength,
        nMix,
      ),
      cloudColor: base.cloudColor.clone(),
      cloudMid: base.cloudMid.clone(),
      cloudShade: base.cloudShade.clone(),
      cloudOpacity: base.cloudOpacity,
      cloudCoverage: base.cloudCoverage,
      fillIntensity: THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(PRESETS.day.fillIntensity, PRESETS.dusk.fillIntensity, dMix),
        PRESETS.night.fillIntensity,
        nMix,
      ),
      envIntensity: THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(PRESETS.day.envIntensity, PRESETS.dusk.envIntensity, dMix),
        PRESETS.night.envIntensity,
        nMix,
      ),
    });

    this.currentPresetKey = baseKey;
    this.targetPreset = customPreset;
    if (this._envTargets[baseKey]) {
      this.scene.environment = this._envTargets[baseKey].texture;
    }
    if (options?.immediate) {
      this._applyImmediate(customPreset);
    }
    this._syncClockDom(customPreset);
    return customPreset;
  }

  cycleMode() {
    const order = ['day', 'dusk', 'night'];
    const next = order[(order.indexOf(this.currentPresetKey) + 1) % order.length];
    return this.setMode(next);
  }

  getCurrentPreset() {
    return this.targetPreset ?? PRESETS[this.currentPresetKey];
  }

  getEphemerisState() {
    return this.targetPreset?.ephemeris ?? PRESETS[this.currentPresetKey]?.ephemeris ?? null;
  }

  setShadowsEnabled(enabled) {
    this.dirLight.castShadow = enabled;
  }

  setShadowMapSize(size) {
    const nextSize = size >= 2048 ? 2048 : size <= 1024 ? 1024 : 1536;
    if (this._shadowMapSize === nextSize) return;
    this._shadowMapSize = nextSize;
    this.dirLight.shadow.mapSize.set(nextSize, nextSize);
    this._updateShadowBias();
    this.dirLight.shadow.camera.updateProjectionMatrix();
    if (this.dirLight.shadow.map) {
      this.dirLight.shadow.map.dispose();
      this.dirLight.shadow.map = null;
    }
  }

  update(dt, playerPos) {
    const tgt = this.targetPreset;
    const safeDt = Math.max(0, Number.isFinite(dt) ? dt : 0);
    const alpha = 1.0 - Math.exp(-safeDt * 3.8);

    this.nightMix = THREE.MathUtils.lerp(this.nightMix, tgt.nightMix, alpha);
    this.duskMix = THREE.MathUtils.lerp(this.duskMix, tgt.duskMix ?? 0.0, alpha);
    if (this.sharedUniforms?.uNightMix) {
      this.sharedUniforms.uNightMix.value = this.nightMix;
    }

    this.skyUniforms.uTopColor.value.lerp(tgt.skyTop, alpha);
    this.skyUniforms.uMidColor.value.lerp(tgt.skyMid, alpha);
    this.skyUniforms.uHorizonColor.value.lerp(tgt.skyHorizon, alpha);
    this.skyUniforms.uHazeColor.value.lerp(tgt.hazeColor, alpha);
    this.skyUniforms.uSunColor.value.lerp(tgt.sunDiscColor, alpha);
    this.skyUniforms.uSunDiscSize.value = THREE.MathUtils.lerp(
      this.skyUniforms.uSunDiscSize.value,
      tgt.sunDiscSize,
      alpha,
    );
    this.skyUniforms.uSunHaloPower.value = THREE.MathUtils.lerp(
      this.skyUniforms.uSunHaloPower.value,
      tgt.sunHaloPower,
      alpha,
    );
    this.skyUniforms.uSunGlowStrength.value = THREE.MathUtils.lerp(
      this.skyUniforms.uSunGlowStrength.value,
      tgt.sunGlowStrength,
      alpha,
    );
    this.skyUniforms.uCloudColor.value.lerp(tgt.cloudColor, alpha);
    this.skyUniforms.uCloudMid.value.lerp(tgt.cloudMid, alpha);
    this.skyUniforms.uCloudShade.value.lerp(tgt.cloudShade, alpha);
    this.skyUniforms.uCloudOpacity.value = THREE.MathUtils.lerp(
      this.skyUniforms.uCloudOpacity.value,
      tgt.cloudOpacity,
      alpha,
    );
    this.skyUniforms.uCloudCoverage.value = THREE.MathUtils.lerp(
      this.skyUniforms.uCloudCoverage.value,
      tgt.cloudCoverage,
      alpha,
    );

    if (this.scene.fog) {
      this.scene.fog.color.lerp(tgt.fogColor, alpha);
      this.scene.fog.density = THREE.MathUtils.lerp(this.scene.fog.density, tgt.fogDensity, alpha);
    }

    if (this.scene.environment) {
      this.scene.environmentIntensity = THREE.MathUtils.lerp(
        this.scene.environmentIntensity,
        tgt.envIntensity,
        alpha,
      );
    }

    this.hemiLight.color.lerp(tgt.hemiSky, alpha);
    this.hemiLight.groundColor.lerp(tgt.hemiGround, alpha);
    this.hemiLight.intensity = THREE.MathUtils.lerp(this.hemiLight.intensity, tgt.hemiIntensity, alpha);

    this.dirLight.color.lerp(tgt.sunColor, alpha);
    this.dirLight.intensity = THREE.MathUtils.lerp(this.dirLight.intensity, tgt.sunIntensity, alpha);
    this._sunOffset.lerp(tgt.sunOffset, alpha);
    if (this._sunOffset.lengthSq() > 1e-6) {
      this._sunDirScratch.copy(this._sunOffset).normalize();
    } else {
      this._sunDirScratch.copy(tgt.sunDir).normalize();
    }

    this._skySunDir.lerp(tgt.sunDir, alpha);
    if (this._skySunDir.lengthSq() > 1e-6) {
      this._skySunDir.normalize();
    } else {
      this._skySunDir.copy(this._sunDirScratch);
    }
    this.skyUniforms.uSunDir.value.copy(this._skySunDir);

    this.streetFillLight.intensity = THREE.MathUtils.lerp(
      this.streetFillLight.intensity,
      tgt.fillIntensity,
      alpha,
    );

    if (playerPos) {
      const px = playerPos.x ?? 0;
      const py = playerPos.y ?? 0;
      const pz = playerPos.z ?? 0;
      this.skyMesh.position.set(px, 0, pz);

      // Tight 3-axis light-space texel-grid snapping so foreground tree & sidewalk shadows never shimmer or crawl
      const texelSize = this.getShadowTexelSize();
      this._lightFwdScratch.copy(this._sunDirScratch).negate();
      this._lightRightScratch.crossVectors(this._worldUp, this._lightFwdScratch);
      if (this._lightRightScratch.lengthSq() < 1e-5) {
        this._lightRightScratch.set(1, 0, 0);
      } else {
        this._lightRightScratch.normalize();
      }
      this._lightUpScratch.crossVectors(this._lightFwdScratch, this._lightRightScratch).normalize();

      this._playerPosScratch.set(px, py, pz);
      const rx = Math.round(this._playerPosScratch.dot(this._lightRightScratch) / texelSize) * texelSize;
      const uy = Math.round(this._playerPosScratch.dot(this._lightUpScratch) / texelSize) * texelSize;
      const fz = Math.round(this._playerPosScratch.dot(this._lightFwdScratch) / texelSize) * texelSize;

      this._snapTargetScratch
        .set(0, 0, 0)
        .addScaledVector(this._lightRightScratch, rx)
        .addScaledVector(this._lightUpScratch, uy)
        .addScaledVector(this._lightFwdScratch, fz);

      this.dirLight.target.position.copy(this._snapTargetScratch);
      this.dirLight.position.copy(this._snapTargetScratch).add(this._sunOffset);
      this.dirLight.target.updateMatrixWorld();
      this.dirLight.updateMatrixWorld();

      this.streetFillLight.position.set(px, py + 4.4, pz);
    }
  }

  dispose() {
    for (const rt of Object.values(this._envTargets)) {
      rt.dispose();
    }
    this._envTargets = {};
    if (this.dirLight?.shadow?.map) {
      this.dirLight.shadow.map.dispose();
      this.dirLight.shadow.map = null;
    }
    this.skyMesh?.geometry?.dispose?.();
    this.skyMesh?.material?.dispose?.();
  }
}

export function createAtmosphere(scene, sharedUniforms, renderer = null, options = {}) {
  return new AtmosphereSystem(scene, sharedUniforms, renderer, options);
}
