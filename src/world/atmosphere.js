import * as THREE from 'three';

const PRESETS = {
  day: {
    id: 'day',
    label: '昼',
    clock: '16:20',
    nightMix: 0.0,
    skyTop: new THREE.Color('#6f8fb5'),
    skyMid: new THREE.Color('#9ab4cf'),
    skyHorizon: new THREE.Color('#d4dce3'),
    skyGround: new THREE.Color('#6f6a63'),
    hazeColor: new THREE.Color('#f0dfc8'),
    fogColor: new THREE.Color('#cbd5de'),
    fogDensity: 0.00165,
    hemiSky: new THREE.Color('#dce8f5'),
    hemiGround: new THREE.Color('#6b665f'),
    hemiIntensity: 0.95,
    sunColor: new THREE.Color('#fff1d6'),
    sunDiscColor: new THREE.Color('#fff7e6'),
    sunIntensity: 1.95,
    sunOffset: new THREE.Vector3(-48, 62, 34),
    sunDiscSize: 0.9985,
    sunHaloPower: 18.0,
    sunGlowStrength: 0.42,
    cloudColor: new THREE.Color('#f3f5f8'),
    cloudShade: new THREE.Color('#b6c2cf'),
    cloudOpacity: 0.42,
    fillIntensity: 0.14,
    envIntensity: 0.65,
  },
  dusk: {
    id: 'dusk',
    label: '夕',
    clock: '17:25',
    nightMix: 0.52,
    skyTop: new THREE.Color('#2b3e62'),
    skyMid: new THREE.Color('#6e5874'),
    skyHorizon: new THREE.Color('#e69460'),
    skyGround: new THREE.Color('#473a36'),
    hazeColor: new THREE.Color('#ffaa66'),
    fogColor: new THREE.Color('#bc7f60'),
    fogDensity: 0.00195,
    hemiSky: new THREE.Color('#9aaac8'),
    hemiGround: new THREE.Color('#4d3e38'),
    hemiIntensity: 0.72,
    sunColor: new THREE.Color('#ff9a4f'),
    sunDiscColor: new THREE.Color('#ffd39e'),
    sunIntensity: 1.45,
    sunOffset: new THREE.Vector3(-75, 24, 28),
    sunDiscSize: 0.9978,
    sunHaloPower: 11.0,
    sunGlowStrength: 0.72,
    cloudColor: new THREE.Color('#f7b589'),
    cloudShade: new THREE.Color('#675166'),
    cloudOpacity: 0.52,
    fillIntensity: 0.55,
    envIntensity: 0.55,
  },
  night: {
    id: 'night',
    label: '夜',
    clock: '19:45',
    nightMix: 1.0,
    skyTop: new THREE.Color('#0d1629'),
    skyMid: new THREE.Color('#1c2b47'),
    skyHorizon: new THREE.Color('#2f4263'),
    skyGround: new THREE.Color('#3f3b4a'),
    hazeColor: new THREE.Color('#4a5f85'),
    fogColor: new THREE.Color('#1e2c44'),
    fogDensity: 0.00195,
    hemiSky: new THREE.Color('#7090c4'),
    hemiGround: new THREE.Color('#4c4756'),
    hemiIntensity: 1.12,
    sunColor: new THREE.Color('#b8d1fa'),
    sunDiscColor: new THREE.Color('#e8f1ff'),
    sunIntensity: 0.98,
    sunOffset: new THREE.Vector3(35, 58, -40),
    sunDiscSize: 0.9992,
    sunHaloPower: 42.0,
    sunGlowStrength: 0.36,
    cloudColor: new THREE.Color('#334463'),
    cloudShade: new THREE.Color('#162034'),
    cloudOpacity: 0.24,
    fillIntensity: 6.5,
    envIntensity: 0.56,
  },
};

/**
 * Generates a lightweight equirectangular urban sky+horizon+ground environment texture
 * tailored for fast mobile PMREM pre-filtering (no runtime cubemap overhead).
 */
function createProceduralEnvCanvas(preset) {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Vertical gradient: zenith -> mid sky -> bright urban horizon -> ground bounce
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, `#${preset.skyTop.getHexString()}`);
  grad.addColorStop(0.28, `#${preset.skyMid.getHexString()}`);
  grad.addColorStop(0.49, `#${preset.skyHorizon.getHexString()}`);
  grad.addColorStop(0.51, preset.id === 'night' ? '#544c5e' : preset.id === 'dusk' ? '#6d5148' : '#9aa0a6');
  grad.addColorStop(0.62, `#${preset.skyGround.getHexString()}`);
  grad.addColorStop(1.0, preset.id === 'night' ? '#242430' : '#3a3834');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft cloud/sky brightness bands in upper hemisphere for crisp glass window reflections
  if (preset.id === 'day') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    for (let i = 0; i < 12; i++) {
      const cx = (i * 29 + 11) % w;
      const cy = 12 + (i % 4) * 9;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 24 + (i % 3) * 8, 4.5 + (i % 2) * 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Stylized urban skyline reflection band right on the horizon
  const buildingColor =
    preset.id === 'night'
      ? 'rgba(14, 18, 28, 0.90)'
      : preset.id === 'dusk'
        ? 'rgba(58, 45, 52, 0.65)'
        : 'rgba(128, 136, 148, 0.36)';
  ctx.fillStyle = buildingColor;
  for (let x = 0; x < w; x += 6) {
    const hash = Math.sin(x * 12.9898) * 43758.5453;
    const f = hash - Math.floor(hash);
    const bh = 3 + Math.floor(f * (preset.id === 'night' ? 11 : 8));
    ctx.fillRect(x, 64 - bh, 5, bh + 3);
  }

  // Subtle warm city window / streetlight specks on dusk & night horizons
  if (preset.id === 'dusk' || preset.id === 'night') {
    const glowAlpha = preset.id === 'night' ? 0.85 : 0.45;
    for (let i = 0; i < 56; i++) {
      const hx = (Math.sin(i * 41.7) * 0.5 + 0.5) * w;
      const hy = 58 + (Math.cos(i * 19.3) * 0.5 + 0.5) * 9;
      ctx.fillStyle =
        i % 3 === 0
          ? `rgba(180, 215, 255, ${glowAlpha * 0.55})`
          : `rgba(255, 198, 118, ${glowAlpha})`;
      ctx.fillRect(hx, hy, i % 5 === 0 ? 3 : 2, 2);
    }
  }

  // Directional solar / lunar reflection lobe matching preset sunOffset
  const sunDir = preset.sunOffset.clone().normalize();
  const u = (Math.atan2(sunDir.z, sunDir.x) / (Math.PI * 2) + 0.5) * w;
  const v = (0.5 - Math.asin(THREE.MathUtils.clamp(sunDir.y, -1, 1)) / Math.PI) * h;

  const haloR = preset.id === 'dusk' ? 46 : 36;
  const sunGrad = ctx.createRadialGradient(u, v, 1, u, v, haloR);
  if (preset.id === 'day') {
    sunGrad.addColorStop(0.0, 'rgba(255, 252, 238, 0.96)');
    sunGrad.addColorStop(0.2, 'rgba(255, 238, 200, 0.52)');
    sunGrad.addColorStop(1.0, 'rgba(255, 224, 180, 0.0)');
  } else if (preset.id === 'dusk') {
    sunGrad.addColorStop(0.0, 'rgba(255, 232, 180, 0.98)');
    sunGrad.addColorStop(0.25, 'rgba(255, 148, 76, 0.65)');
    sunGrad.addColorStop(1.0, 'rgba(235, 110, 62, 0.0)');
  } else {
    sunGrad.addColorStop(0.0, 'rgba(220, 236, 255, 0.80)');
    sunGrad.addColorStop(0.3, 'rgba(130, 168, 235, 0.25)');
    sunGrad.addColorStop(1.0, 'rgba(80, 110, 175, 0.0)');
  }
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal streetlamp sheen band on ground for car/metallic lower reflection
  if (preset.id !== 'day') {
    const gBand = ctx.createLinearGradient(0, 64, 0, 82);
    gBand.addColorStop(0.0, preset.id === 'night' ? 'rgba(255, 175, 92, 0.22)' : 'rgba(255, 142, 74, 0.26)');
    gBand.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = gBand;
    ctx.fillRect(0, 64, w, 18);
  }

  return canvas;
}

export class AtmosphereSystem {
  constructor(scene, sharedUniforms, renderer = null) {
    this.scene = scene;
    this.sharedUniforms = sharedUniforms;
    this.renderer = renderer;

    this.currentPresetKey = 'day';
    this.targetPreset = PRESETS.day;
    this.nightMix = 0.0;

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

    // Enhanced Photographic Procedural Sky Dome (horizon haze, sun/moon disc & Mie halo, drifting cloud wisps)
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
      uCloudShade: { value: PRESETS.day.cloudShade.clone() },
      uCloudOpacity: { value: PRESETS.day.cloudOpacity },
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
        uniform vec3 uCloudShade;
        uniform float uCloudOpacity;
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

          // 3-stop atmospheric sky gradient
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, hClamped));
          col = mix(col, uTopColor, smoothstep(0.18, 0.82, hClamped));

          // Soft directional Mie haze near horizon toward sun/moon
          vec3 sunDir = normalize(uSunDir);
          float sunDot = max(dot(dir, sunDir), 0.0);
          float horizonBand = pow(1.0 - hClamped, 4.2);
          col = mix(col, uHazeColor, horizonBand * (0.18 + 0.34 * pow(sunDot, 2.2)));

          // Subtle soft drifting cloud wisps in upper sky dome
          if (h > 0.015) {
            vec2 cloudUv = dir.xz / (h + 0.16) * 0.68 + vec2(uTime * 0.0045, uTime * 0.0018);
            float n = skyFbm(cloudUv);
            float detail = skyFbm(cloudUv * 2.1 - vec2(uTime * 0.002, 0.0));
            float cloudMask = smoothstep(0.46, 0.78, n * 0.78 + detail * 0.22);
            float horizonFade = smoothstep(0.02, 0.22, h) * (1.0 - smoothstep(0.82, 1.0, h) * 0.35);
            float sunRim = pow(sunDot, 4.0) * 0.45;
            vec3 cCol = mix(uCloudShade, uCloudColor, clamp(0.45 + (1.0 - n) * 0.55 + sunRim, 0.0, 1.0));
            col = mix(col, cCol, cloudMask * horizonFade * uCloudOpacity);
          }

          // Soft solar/lunar halo + crisp disc glow
          float haloWide = pow(sunDot, uSunHaloPower) * uSunGlowStrength;
          float haloTight = pow(sunDot, uSunHaloPower * 8.0) * (uSunGlowStrength * 1.15);
          float disc = smoothstep(uSunDiscSize - 0.0012, uSunDiscSize + 0.0004, dot(dir, sunDir));
          float vis = smoothstep(-0.04, 0.04, h);
          col += uSunColor * (haloWide + haloTight + disc * 1.25) * vis;

          // Subtle darkening below mathematical horizon
          col = mix(col * 0.88, col, smoothstep(-0.08, 0.02, h));

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(skyGeom, skyMat);
    this.skyMesh.renderOrder = -10;
    this.scene.add(this.skyMesh);

    // Hemisphere ambient light
    this.hemiLight = new THREE.HemisphereLight(
      PRESETS.day.hemiSky,
      PRESETS.day.hemiGround,
      PRESETS.day.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    // Crisp local directional shadow light following player (1024x1024 shadow map for mobile 60fps!)
    this.dirLight = new THREE.DirectionalLight(PRESETS.day.sunColor, PRESETS.day.sunIntensity);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 5;
    this.dirLight.shadow.camera.far = 140;
    const d = 24;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0006;
    this.dirLight.shadow.normalBias = 0.028;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    // Warm streetlamp fill light near protagonist at dusk/night
    this.streetFillLight = new THREE.PointLight('#ffbe73', PRESETS.day.fillIntensity, 22, 1.6);
    this.scene.add(this.streetFillLight);

    this._sunOffset = PRESETS.day.sunOffset.clone();
    this._sunDirScratch = new THREE.Vector3();
  }

  setMode(modeKey) {
    if (!PRESETS[modeKey]) return PRESETS[this.currentPresetKey];
    this.currentPresetKey = modeKey;
    this.targetPreset = PRESETS[modeKey];
    if (this._envTargets[modeKey]) {
      this.scene.environment = this._envTargets[modeKey].texture;
    }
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

  update(dt, playerPos) {
    const tgt = this.targetPreset;
    const alpha = 1.0 - Math.exp(-dt * 3.8);

    this.nightMix = THREE.MathUtils.lerp(this.nightMix, tgt.nightMix, alpha);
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
    this.skyUniforms.uCloudShade.value.lerp(tgt.cloudShade, alpha);
    this.skyUniforms.uCloudOpacity.value = THREE.MathUtils.lerp(
      this.skyUniforms.uCloudOpacity.value,
      tgt.cloudOpacity,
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
      this.dirLight.target.position.copy(playerPos);
      this.dirLight.position.copy(playerPos).add(this._sunOffset);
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
