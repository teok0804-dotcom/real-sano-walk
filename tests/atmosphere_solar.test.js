import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AtmosphereSystem, createAtmosphere } from '../src/world/atmosphere.js';
import { SANO_OBSERVER_COORDS, computeSanoSunMoonState } from '../src/world/solarEphemeris.js';

function makeFixture(options = {}) {
  const scene = new THREE.Scene();
  const sharedUniforms = {
    uNightMix: { value: 0.0 },
    uTime: { value: 0.0 },
  };
  const atmosphere = createAtmosphere(scene, sharedUniforms, null, options);
  return { scene, sharedUniforms, atmosphere };
}

function buildLightBasis(sunDir) {
  const fwd = sunDir.clone().normalize().negate();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd);
  if (right.lengthSq() < 1e-5) right.set(1, 0, 0);
  else right.normalize();
  const up = new THREE.Vector3().crossVectors(fwd, right).normalize();
  return { fwd, right, up };
}

describe('atmosphere solar ephemeris wiring (Sano City, Tochigi)', () => {
  it('creates AtmosphereSystem via createAtmosphere factory with backwards-compatible API', () => {
    const { scene, atmosphere } = makeFixture({ shadowFrustumHalf: 35, shadowMapSize: 1536 });

    expect(atmosphere).toBeInstanceOf(AtmosphereSystem);
    expect(atmosphere.sunLight).toBe(atmosphere.dirLight);
    expect(atmosphere.dirLight).toBeInstanceOf(THREE.DirectionalLight);
    expect(atmosphere.hemiLight).toBeInstanceOf(THREE.HemisphereLight);
    expect(atmosphere.streetFillLight).toBeInstanceOf(THREE.PointLight);
    expect(atmosphere.skyMesh).toBeInstanceOf(THREE.Mesh);
    expect(scene.children).toContain(atmosphere.skyMesh);
    expect(scene.children).toContain(atmosphere.dirLight);
    expect(scene.children).toContain(atmosphere.dirLight.target);
    expect(scene.fog).toBeInstanceOf(THREE.FogExp2);

    expect(typeof atmosphere.setMode).toBe('function');
    expect(typeof atmosphere.setPreset).toBe('function');
    expect(typeof atmosphere.setTimeOfDay).toBe('function');
    expect(typeof atmosphere.cycleMode).toBe('function');
    expect(typeof atmosphere.getCurrentPreset).toBe('function');
    expect(typeof atmosphere.getEphemerisState).toBe('function');
    expect(typeof atmosphere.getShadowTexelSize).toBe('function');
    expect(typeof atmosphere.setShadowsEnabled).toBe('function');
    expect(typeof atmosphere.setShadowMapSize).toBe('function');
    expect(typeof atmosphere.update).toBe('function');
    expect(typeof atmosphere.dispose).toBe('function');

    atmosphere.dispose();
  });

  it('derives astronomical Sano day/sunset/night unit vectors from astronomy-engine', () => {
    const { atmosphere } = makeFixture();

    // Day (15:15 JST, Vernal Equinox 2026) — clear Tochigi blue sky, WSW high afternoon sun
    const day = atmosphere.getCurrentPreset();
    expect(day.id).toBe('day');
    expect(day.label).toBe('昼');
    expect(day.clock).toBe('15:15');
    expect(day.ephemeris.source).toBe('astronomy-engine');
    expect(day.ephemeris.observer.latitude).toBeCloseTo(SANO_OBSERVER_COORDS.latitude, 4);
    expect(day.ephemeris.observer.longitude).toBeCloseTo(SANO_OBSERVER_COORDS.longitude, 4);
    expect(day.ephemeris.sunElevationDeg).toBeGreaterThan(25);
    expect(day.ephemeris.sunElevationDeg).toBeLessThan(38);
    expect(day.ephemeris.sunAzimuthDeg).toBeGreaterThan(230);
    expect(day.ephemeris.sunAzimuthDeg).toBeLessThan(260);
    expect(day.sunDir.length()).toBeCloseTo(1, 5);
    expect(day.sunDir.y).toBeGreaterThan(0.45);
    expect(day.sunDir.x).toBeLessThan(-0.7);
    expect(day.cloudOpacity).toBe(0);
    expect(day.cloudCoverage).toBe(0);
    expect(day.fogDensity).toBeLessThan(0.0004);
    expect(day.skyTop.b).toBeGreaterThan(day.skyTop.r);

    // Sunset alias maps cleanly to golden hour dusk (~17:00 JST looking west toward Ashikaga/Mt. Mikamo)
    const sunset = atmosphere.setTimeOfDay('sunset', null, { immediate: true });
    expect(sunset.id).toBe('dusk');
    expect(sunset.label).toBe('夕');
    expect(sunset.clock).toBe('17:00');
    expect(sunset.ephemeris.source).toBe('astronomy-engine');
    expect(sunset.ephemeris.sunElevationDeg).toBeGreaterThan(6);
    expect(sunset.ephemeris.sunElevationDeg).toBeLessThan(14);
    expect(sunset.ephemeris.sunAzimuthDeg).toBeGreaterThan(255);
    expect(sunset.ephemeris.sunAzimuthDeg).toBeLessThan(275);
    expect(sunset.sunDir.length()).toBeCloseTo(1, 5);
    expect(sunset.sunDir.x).toBeLessThan(-0.9);
    expect(sunset.ephemeris.goldenHourFactor).toBeGreaterThan(0.7);
    expect(atmosphere.duskMix).toBe(1.0);
    expect(atmosphere.skyUniforms.uSunDir.value.length()).toBeCloseTo(1, 5);

    // Night (19:45 JST) — astronomical night with Sano lunar azimuth + warm urban fill
    const night = atmosphere.setPreset('night', { immediate: true });
    expect(night.id).toBe('night');
    expect(night.label).toBe('夜');
    expect(night.clock).toBe('19:45');
    expect(night.ephemeris.sunElevationDeg).toBeLessThan(-18);
    expect(night.ephemeris.lightBody).toBe('moon');
    expect(night.sunDir.length()).toBeCloseTo(1, 5);
    expect(night.sunDir.y).toBeGreaterThan(0.35);
    expect(night.cloudOpacity).toBe(0);
    expect(atmosphere.nightMix).toBe(1.0);
    expect(atmosphere.streetFillLight.intensity).toBeGreaterThan(5.0);

    atmosphere.dispose();
  });

  it('smoothly transitions across day -> dusk -> night and supports custom Date ephemeris', () => {
    const { atmosphere, sharedUniforms } = makeFixture();
    const pos = new THREE.Vector3(10, 0, -20);

    atmosphere.setMode('dusk');
    atmosphere.update(0.15, pos);
    expect(atmosphere.duskMix).toBeGreaterThan(0);
    expect(atmosphere.duskMix).toBeLessThan(1);
    expect(sharedUniforms.uNightMix.value).toBeGreaterThan(0);

    // Advance enough for convergence
    for (let i = 0; i < 40; i += 1) {
      atmosphere.update(0.1, pos);
    }
    expect(atmosphere.duskMix).toBeCloseTo(1.0, 2);
    expect(atmosphere.nightMix).toBeCloseTo(0.52, 2);

    // cycleMode advances dusk -> night -> day
    expect(atmosphere.cycleMode().id).toBe('night');
    expect(atmosphere.cycleMode().id).toBe('day');

    // Custom summer solstice solar noon in Sano (2026-06-21 12:00 JST = 03:00 UTC)
    const noonUtc = new Date('2026-06-21T03:00:00.000Z');
    const custom = atmosphere.setTimeOfDay(noonUtc, null, { immediate: true });
    const expectedEph = computeSanoSunMoonState(noonUtc);
    expect(custom.ephemeris.sunElevationDeg).toBeCloseTo(expectedEph.sunElevationDeg, 3);
    expect(custom.ephemeris.sunElevationDeg).toBeGreaterThan(70);
    expect(
      atmosphere.dirLight.position.clone().sub(atmosphere.dirLight.target.position).normalize().y,
    ).toBeCloseTo(expectedEph.activeLightDir.y, 4);

    // Unknown mode string gracefully preserves current state
    const before = atmosphere.getCurrentPreset();
    const after = atmosphere.setMode('nonexistent');
    expect(after).toBe(before);

    atmosphere.dispose();
  });

  it('tightens shadow frustum and snaps target/light on exact light-space texel grid', () => {
    const { atmosphere } = makeFixture({ shadowFrustumHalf: 35, shadowMapSize: 1536 });
    const cam = atmosphere.dirLight.shadow.camera;

    // Clamped tighter than wide 35m caller request for sharper foreground tree/sidewalk shadows
    expect(cam.right).toBeLessThanOrEqual(26);
    expect(cam.right).toBeGreaterThanOrEqual(12);
    expect(cam.left).toBe(-cam.right);
    expect(cam.top).toBe(cam.right);
    expect(cam.bottom).toBe(-cam.right);

    const texel1536 = atmosphere.getShadowTexelSize();
    expect(texel1536).toBeCloseTo((cam.right * 2) / 1536, 6);
    expect(atmosphere.dirLight.shadow.bias).toBeLessThan(0);
    expect(atmosphere.dirLight.shadow.bias).toBeGreaterThan(-0.001);
    expect(atmosphere.dirLight.shadow.normalBias).toBeGreaterThan(0.01);
    expect(atmosphere.dirLight.shadow.normalBias).toBeLessThan(0.04);

    // Software fallback 1024 map stays lightweight with proportionally tuned normalBias
    const medBias = atmosphere.dirLight.shadow.normalBias;
    atmosphere.setShadowMapSize(1024);
    expect(atmosphere.dirLight.shadow.mapSize.x).toBe(1024);
    expect(atmosphere.dirLight.shadow.normalBias).toBeGreaterThanOrEqual(medBias);

    // Switch back to 2048 high quality
    atmosphere.setShadowMapSize(2048);
    expect(atmosphere.dirLight.shadow.mapSize.x).toBe(2048);
    expect(atmosphere.dirLight.shadow.normalBias).toBeLessThanOrEqual(medBias);

    const texel = atmosphere.getShadowTexelSize();
    const sunDir = atmosphere.getCurrentPreset().ephemeris.activeLightDir;
    const { fwd, right, up } = buildLightBasis(sunDir);

    // Initial update snaps onto exact integer texel coordinates in light space
    const p0 = new THREE.Vector3(12.345, 0.25, -27.891);
    atmosphere.update(0.0, p0);

    const t0 = atmosphere.dirLight.target.position.clone();
    const l0 = atmosphere.dirLight.position.clone();
    for (const axis of [right, up, fwd]) {
      const idx = t0.dot(axis) / texel;
      expect(Math.abs(idx - Math.round(idx))).toBeLessThan(1e-4);
    }

    // Light position shares exact right/up texel grid with target
    expect(l0.dot(right)).toBeCloseTo(t0.dot(right), 4);
    expect(l0.dot(up)).toBeCloseTo(t0.dot(up), 4);

    // Sub-texel jitter (< 0.25 * texel) must NOT shift target or light position (zero shadow crawling)
    const pJitter = p0
      .clone()
      .addScaledVector(right, texel * 0.2)
      .addScaledVector(up, -texel * 0.2);
    atmosphere.update(0.0, pJitter);
    expect(atmosphere.dirLight.target.position.distanceTo(t0)).toBeLessThan(1e-5);
    expect(atmosphere.dirLight.position.distanceTo(l0)).toBeLessThan(1e-5);

    // Plain object {x, y, z} works and multi-texel move shifts cleanly along the grid
    atmosphere.update(0.0, { x: p0.x + 7.5, y: p0.y, z: p0.z - 4.2 });
    const t1 = atmosphere.dirLight.target.position.clone();
    expect(t1.distanceTo(t0)).toBeGreaterThan(5);
    for (const axis of [right, up, fwd]) {
      const idx = t1.dot(axis) / texel;
      expect(Math.abs(idx - Math.round(idx))).toBeLessThan(1e-4);
    }

    // Shadow toggle preserves API
    atmosphere.setShadowsEnabled(false);
    expect(atmosphere.dirLight.castShadow).toBe(false);
    atmosphere.setShadowsEnabled(true);
    expect(atmosphere.dirLight.castShadow).toBe(true);

    atmosphere.dispose();
  });

  it('keeps sky dome ShaderMaterial NaN-safe and ACES/sRGB tonemapping compatible', () => {
    const { atmosphere } = makeFixture();
    const mat = atmosphere.skyMesh.material;

    expect(mat).toBeInstanceOf(THREE.ShaderMaterial);
    expect(mat.side).toBe(THREE.BackSide);
    expect(mat.depthWrite).toBe(false);
    expect(mat.fog).toBe(false);

    const frag = mat.fragmentShader;
    // Tonemapping + color space hooks present
    expect(frag).toContain('#include <tonemapping_fragment>');
    expect(frag).toContain('#include <colorspace_fragment>');

    // Balanced braces
    const openCount = (frag.match(/\{/g) || []).length;
    const closeCount = (frag.match(/\}/g) || []).length;
    expect(openCount).toBe(closeCount);

    // Safe normalizations (no bare normalize(vDir) / normalize(uSunDir))
    expect(frag).not.toMatch(/\bnormalize\s*\(\s*vDir\s*\)/);
    expect(frag).not.toMatch(/\bnormalize\s*\(\s*uSunDir\s*\)/);

    // Cloud loop gated by uCloudOpacity so clear Tochigi day sky skips FBM work
    expect(frag).toMatch(/uCloudOpacity\s*>\s*0\.001/);

    // No invalid literal smoothstep ranges
    const smoothstepRe = /smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g;
    let m;
    while ((m = smoothstepRe.exec(frag)) !== null) {
      expect(Number(m[1])).toBeLessThan(Number(m[2]));
    }

    // All sky uniforms stay finite across presets
    for (const key of ['day', 'dusk', 'night']) {
      atmosphere.setMode(key, { immediate: true });
      for (const uniform of Object.values(atmosphere.skyUniforms)) {
        const v = uniform.value;
        if (typeof v === 'number') {
          expect(Number.isFinite(v)).toBe(true);
        } else if (v instanceof THREE.Vector3) {
          expect(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)).toBe(true);
        } else if (v instanceof THREE.Color) {
          expect(Number.isFinite(v.r) && Number.isFinite(v.g) && Number.isFinite(v.b)).toBe(true);
        }
      }
    }

    atmosphere.dispose();
  });
});
