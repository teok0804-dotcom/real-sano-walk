import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  CSM_SHADER_VERSION,
  DEFAULT_WEATHERING_VALUES,
  applyMicroWeatheringUniforms,
  createInteriorParallaxWindowMaterial,
  createMicroWeatheringUniforms,
  createWeatheredFacadeMaterial,
  disposeEnhancedMaterial,
} from '../src/world/csmFacadeEnhancer.js';

function simulateStandardCompile(material) {
  const shader = {
    uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader, null);
  return shader;
}

function countBraces(src) {
  let open = 0;
  let close = 0;
  for (let i = 0; i < src.length; i += 1) {
    if (src[i] === '{') open += 1;
    else if (src[i] === '}') close += 1;
  }
  return { open, close };
}

function assertSwiftShaderSafeGlsl(glsl) {
  // No derivative ops inside architectural facade/window code
  expect(glsl).not.toMatch(/\bdFdx\s*\(/);
  expect(glsl).not.toMatch(/\bdFdy\s*\(/);
  // No dynamic loops in fragment shader
  expect(glsl).not.toMatch(/\bfor\s*\(/);
  expect(glsl).not.toMatch(/\bwhile\s*\(/);

  // Every literal smoothstep(edge0, edge1, ...) must satisfy edge0 < edge1
  const smoothstepRegex = /smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g;
  let match;
  while ((match = smoothstepRegex.exec(glsl)) !== null) {
    const edge0 = Number(match[1]);
    const edge1 = Number(match[2]);
    expect(edge0).toBeLessThan(edge1);
  }
}

describe('csmFacadeEnhancer (three-custom-shader-material/vanilla)', () => {
  it('exports a valid shader version and default weathering table', () => {
    expect(typeof CSM_SHADER_VERSION).toBe('string');
    expect(CSM_SHADER_VERSION.length).toBeGreaterThan(0);
    expect(DEFAULT_WEATHERING_VALUES.uNightMix).toBe(0.0);
    expect(DEFAULT_WEATHERING_VALUES.uWetness).toBe(0.0);
    expect(DEFAULT_WEATHERING_VALUES.uMortarDepth).toBeGreaterThan(0);
    expect(DEFAULT_WEATHERING_VALUES.uRainStreakStrength).toBeGreaterThan(0);
  });

  it('creates micro-weathering uniforms preserving live wrapper references', () => {
    const sharedNight = { value: 0.25 };
    const sharedTime = { value: 12.5 };
    const u = createMicroWeatheringUniforms({
      uNightMix: sharedNight,
      uTime: sharedTime,
      uWetness: 0.7,
    });

    expect(u.uNightMix).toBe(sharedNight);
    expect(u.uTime).toBe(sharedTime);
    expect(u.uWetness.value).toBe(0.7);
    expect(u.uMortarDepth.value).toBe(DEFAULT_WEATHERING_VALUES.uMortarDepth);

    sharedNight.value = 0.9;
    expect(u.uNightMix.value).toBe(0.9);
  });

  it('instantiates interior parallax window CSM material extending MeshStandardMaterial', () => {
    const shared = {
      uNightMix: { value: 0.1 },
      uTime: { value: 0.0 },
      uWetness: { value: 0.2 },
    };

    const mat = createInteriorParallaxWindowMaterial({
      name: 'EkimaeWindow',
      sharedUniforms: shared,
      roomGrid: [4, 3],
      roomDepth: 1.6,
      litRatio: 0.55,
      mullionColor: '#262b33',
      curtainAmount: 0.5,
      useWorldSpaceUv: true,
    });

    expect(mat.type).toBe('MeshStandardMaterial');
    expect(mat.isMaterial).toBe(true);
    expect(mat.name).toBe('EkimaeWindow');
    expect(mat.userData.csmType).toBe('interior-parallax-window');
    expect(mat.uniforms.uRoomGrid.value).toBeInstanceOf(THREE.Vector2);
    expect(mat.uniforms.uRoomGrid.value.x).toBe(4);
    expect(mat.uniforms.uRoomGrid.value.y).toBe(3);
    expect(mat.uniforms.uRoomDepth.value).toBe(1.6);
    expect(mat.uniforms.uUseWorldSpaceUv.value).toBe(1.0);
    expect(mat.uniforms.uMullionColor.value).toBeInstanceOf(THREE.Color);

    // Live sharedUniforms reference identity
    shared.uNightMix.value = 0.85;
    shared.uTime.value = 42.0;
    shared.uWetness.value = 0.9;
    expect(mat.uniforms.uNightMix.value).toBe(0.85);
    expect(mat.uniforms.uTime.value).toBe(42.0);
    expect(mat.uniforms.uWetness.value).toBe(0.9);

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 0.2), mat);
    expect(mesh.material).toBe(mat);

    const instanced = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), mat, 4);
    expect(instanced.count).toBe(4);

    instanced.geometry.dispose();
    mesh.geometry.dispose();
    disposeEnhancedMaterial(mat);
  });

  it('compiles parallax window shader cleanly against Three.js 0.172 ShaderLib.standard', () => {
    const shared = {
      uNightMix: { value: 0.0 },
      uTime: { value: 1.0 },
      uWetness: { value: 0.5 },
    };

    const mat = createInteriorParallaxWindowMaterial({ sharedUniforms: shared });
    const compiled = simulateStandardCompile(mat);

    expect(compiled.vertexShader).toContain('vCsmWorldPos');
    expect(compiled.vertexShader).toContain('vCsmWorldNormal');
    expect(compiled.vertexShader).toContain('USE_INSTANCING');
    expect(compiled.fragmentShader).toContain('csm_DiffuseColor');
    expect(compiled.fragmentShader).toContain('csm_Emissive');
    expect(compiled.fragmentShader).toContain('csm_Roughness');
    expect(compiled.fragmentShader).toContain('csm_AO');
    expect(compiled.fragmentShader).toContain('rayTS');

    const vBraces = countBraces(compiled.vertexShader);
    const fBraces = countBraces(compiled.fragmentShader);
    expect(vBraces.open).toBe(vBraces.close);
    expect(fBraces.open).toBe(fBraces.close);

    assertSwiftShaderSafeGlsl(mat.fragmentShader);
    assertSwiftShaderSafeGlsl(mat.vertexShader);

    // Uniforms stay live-linked after CSM onBeforeCompile spread
    shared.uNightMix.value = 0.77;
    expect(compiled.uniforms.uNightMix.value).toBe(0.77);
    expect(mat.uniforms.uNightMix.value).toBe(0.77);

    // Program cache key stays stable across calls
    const key1 = mat.customProgramCacheKey();
    const key2 = mat.customProgramCacheKey();
    expect(key1).toBe(key2);
    expect(key1).toContain('csm-parallax-window');

    disposeEnhancedMaterial(mat);
  });

  it('instantiates and compiles weathered facade CSM material with distinct cache key', () => {
    const windowMat = createInteriorParallaxWindowMaterial();
    const wallMat = createWeatheredFacadeMaterial({
      name: 'SanoConcreteWall',
      color: 0xd0cec8,
      roughness: 0.86,
      mortarScale: [1.0, 2.5],
      mortarDepth: 0.45,
      rainStreakStrength: 0.35,
      baseDampHeight: 1.6,
      roofLineHeight: 11.0,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    expect(wallMat.type).toBe('MeshStandardMaterial');
    expect(wallMat.userData.csmType).toBe('weathered-facade');
    expect(wallMat.vertexColors).toBe(true);
    expect(wallMat.polygonOffset).toBe(true);
    expect(wallMat.customProgramCacheKey()).toContain('csm-weathered-facade');
    expect(wallMat.customProgramCacheKey()).not.toBe(windowMat.customProgramCacheKey());

    const compiled = simulateStandardCompile(wallMat);
    const vBraces = countBraces(compiled.vertexShader);
    const fBraces = countBraces(compiled.fragmentShader);
    expect(vBraces.open).toBe(vBraces.close);
    expect(fBraces.open).toBe(fBraces.close);
    assertSwiftShaderSafeGlsl(wallMat.fragmentShader);
    assertSwiftShaderSafeGlsl(wallMat.vertexShader);

    // Clone produces an independent valid CSM material
    const cloned = wallMat.clone();
    expect(cloned.type).toBe('MeshStandardMaterial');
    expect(cloned.uniforms).toBeDefined();

    disposeEnhancedMaterial(cloned);
    disposeEnhancedMaterial(wallMat);
    disposeEnhancedMaterial(windowMat);
  });

  it('applyMicroWeatheringUniforms supports raw updates, live wrappers, standard materials, and safe null handling', () => {
    // Null/undefined safe
    expect(applyMicroWeatheringUniforms(null, { uWetness: 0.5 })).toBeNull();
    expect(applyMicroWeatheringUniforms(undefined, { uWetness: 0.5 })).toBeUndefined();

    // Update CSM material with raw values without replacing wrapper identity
    const mat = createWeatheredFacadeMaterial();
    const origMortarColor = mat.uniforms.uMortarColor;
    const origMortarScale = mat.uniforms.uMortarScale;

    applyMicroWeatheringUniforms(mat, {
      uWetness: 0.62,
      uMortarDepth: 0.55,
      uMortarColor: '#3a3d42',
      uMortarScale: [1.5, 3.0],
    });

    expect(mat.uniforms.uWetness.value).toBeCloseTo(0.62);
    expect(mat.uniforms.uMortarDepth.value).toBeCloseTo(0.55);
    expect(mat.uniforms.uMortarColor).toBe(origMortarColor);
    expect(mat.uniforms.uMortarScale).toBe(origMortarScale);
    expect(mat.uniforms.uMortarScale.value.x).toBeCloseTo(1.5);
    expect(mat.uniforms.uMortarScale.value.y).toBeCloseTo(3.0);
    expect(mat.userData.csmWeatheringApplied).toBe(true);

    // Attach non-destructive hook to a plain MeshStandardMaterial
    const plain = new THREE.MeshStandardMaterial({ color: 0xaaaaaa });
    const existingHook = vi.fn();
    plain.onBeforeCompile = existingHook;

    const shared = { uNightMix: { value: 0.3 }, uWetness: { value: 0.8 } };
    applyMicroWeatheringUniforms(plain, shared, { attachHook: true });

    const shader = { uniforms: {} };
    plain.onBeforeCompile(shader, null);

    expect(existingHook).toHaveBeenCalledTimes(1);
    expect(shader.uniforms.uNightMix).toBe(shared.uNightMix);
    expect(shader.uniforms.uWetness).toBe(shared.uWetness);

    plain.dispose();
    disposeEnhancedMaterial(mat);
  });

  it('disposes enhanced materials and owned textures without touching shared textures', () => {
    const sharedAtlas = new THREE.Texture();
    const sharedDisposeSpy = vi.spyOn(sharedAtlas, 'dispose');

    const ownedTex = new THREE.Texture();
    const ownedDisposeSpy = vi.spyOn(ownedTex, 'dispose');

    const mat = createInteriorParallaxWindowMaterial({ map: sharedAtlas });
    const matDisposeSpy = vi.fn();
    mat.addEventListener('dispose', matDisposeSpy);

    mat.userData.csmOwnedTextures.push(ownedTex);

    disposeEnhancedMaterial(mat);

    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
    expect(ownedDisposeSpy).toHaveBeenCalledTimes(1);
    expect(sharedDisposeSpy).not.toHaveBeenCalled();

    // Clean up spy texture explicitly
    sharedAtlas.dispose();
    expect(sharedDisposeSpy).toHaveBeenCalledTimes(1);
  });
});
