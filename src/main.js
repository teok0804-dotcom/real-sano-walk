import * as THREE from 'three';
import { TerrainSystem } from './world/terrain.js';
import { createWorldMaterials } from './world/materials.js';
import { CityChunkManager } from './world/cityManager.js';
import { SanoLandmarks } from './world/landmarks.js';
import { StreetPropsAndLife } from './world/propsAndLife.js';
import { AtmosphereSystem } from './world/atmosphere.js';
import { CharacterController } from './player/characterController.js';
import { ProceduralAudioSystem } from './audio/audio.js';
import { MinimapRenderer } from './ui/minimap.js';
import { HudController } from './ui/hud.js';

async function bootRealSanoWalk() {
  const progressWrap = document.getElementById('boot-progress');
  const progressBar = document.getElementById('boot-progress-bar');
  const setProgress = (pct) => {
    if (progressBar) progressBar.style.width = `${pct}%`;
  };

  const canvas = document.getElementById('game-canvas');
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || window.innerWidth < 768;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isMobile,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.25, 3200);

  let currentQuality = 'medium';
  let pixelRatioCap = isMobile ? 1.35 : 1.75;
  const getMaxAllowedPixelRatio = () => Math.min(window.devicePixelRatio || 1, pixelRatioCap);
  let effectivePixelRatio = getMaxAllowedPixelRatio();
  const applyRendererSize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    const maxPr = getMaxAllowedPixelRatio();
    effectivePixelRatio = currentQuality === 'medium'
      ? THREE.MathUtils.clamp(effectivePixelRatio, 0.85, maxPr)
      : maxPr;
    renderer.setPixelRatio(effectivePixelRatio);
    renderer.setSize(w, h, false);
  };
  const handleResize = () => {
    effectivePixelRatio = getMaxAllowedPixelRatio();
    applyRendererSize();
  };
  handleResize();
  window.addEventListener('resize', handleResize);
  window.visualViewport?.addEventListener('resize', handleResize);

  setProgress(25);

  // Fetch core metadata, DEM terrain, and 2D minimap vectors in parallel
  const [metaRes, terrainRes, minimapRes] = await Promise.all([
    fetch('data/meta.json'),
    fetch('data/terrain.json'),
    fetch('data/minimap.json'),
  ]);
  const [meta, terrainData, minimapData] = await Promise.all([
    metaRes.json(),
    terrainRes.json(),
    minimapRes.json(),
  ]);

  setProgress(55);

  // Initialize World Systems
  const materials = createWorldMaterials();
  const atmosphere = new AtmosphereSystem(scene, materials.sharedUniforms, renderer);
  const terrain = new TerrainSystem(terrainData);
  scene.add(terrain.buildGroundMesh(materials.groundMaterial));
  scene.add(terrain.buildMountainBackdrop());

  const cityManager = new CityChunkManager(scene, terrain, materials, meta);
  if (isMobile) cityManager.setViewRadius(2);

  const landmarks = new SanoLandmarks(scene, terrain, cityManager, meta);
  const propsAndLife = new StreetPropsAndLife(scene, terrain, materials, meta);
  const audio = new ProceduralAudioSystem();

  // Initialize Character at Sano Station South Exit Plaza (first destination)
  const character = new CharacterController(scene, camera, terrain, cityManager, audio);
  const spawn = meta.destinations[0];
  await cityManager.loadInitialAround(spawn.x, spawn.z);
  character.teleportTo(spawn.x, spawn.z, spawn.yaw ?? 0);

  setProgress(90);

  // Initialize Top-Left Minimap & Dual-Thumb Mobile HUD
  const minimap = new MinimapRenderer(
    document.getElementById('minimap-canvas'),
    document.getElementById('minimap-location'),
    minimapData,
    meta.destinations
  );

  // Adaptive resolution governor state (rolling 1.5s frame-time window in 'medium' mode)
  let govAccumSec = 0;
  let govFrames = 0;
  let govLastFps = 60;
  const resetGovernor = () => {
    govAccumSec = 0;
    govFrames = 0;
  };

  const hud = new HudController({
    canvas,
    character,
    atmosphere,
    cityManager,
    propsAndLife,
    audio,
    minimap,
    meta,
    onQualityChange: (quality) => {
      currentQuality = quality;
      if (quality === 'low') {
        pixelRatioCap = 0.85;
        atmosphere.setShadowsEnabled(false);
        cityManager.setViewRadius(1);
      } else if (quality === 'medium') {
        pixelRatioCap = isMobile ? 1.35 : 1.5;
        atmosphere.setShadowsEnabled(true);
        cityManager.setViewRadius(2);
      } else {
        pixelRatioCap = 2.0;
        atmosphere.setShadowsEnabled(true);
        cityManager.setViewRadius(3);
      }
      resetGovernor();
      handleResize();
      cityManager.updateStreaming(character.position.x, character.position.z);
    },
  });

  // Expose lightweight debug handle for automated browser verification
  window.__SANO_WALK__ = {
    meta,
    character,
    atmosphere,
    cityManager,
    propsAndLife,
    hud,
    getRenderStats: () => ({
      quality: currentQuality,
      effectivePixelRatio: Number(effectivePixelRatio.toFixed(2)),
      pixelRatioCap,
      rollingFps: Number(govLastFps.toFixed(1)),
    }),
  };

  setProgress(100);
  setTimeout(() => {
    progressWrap?.classList.add('done');
  }, 180);

  // Main 60fps Game Loop
  const clock = new THREE.Clock();
  let streamTimer = 0;
  let lastPerfMs = performance.now();

  function animate() {
    requestAnimationFrame(animate);
    const nowMs = performance.now();
    const rawFrameSec = Math.min(Math.max((nowMs - lastPerfMs) * 0.001, 0), 0.25);
    lastPerfMs = nowMs;

    const dt = Math.min(clock.getDelta(), 0.05);
    materials.sharedUniforms.uTime.value += dt;

    character.update(dt, camera.aspect);
    atmosphere.update(dt, character.position);

    const nightMix = atmosphere.nightMix;
    materials.signageMaterial.emissiveIntensity = THREE.MathUtils.lerp(0.18, 0.92, nightMix);
    landmarks.update(dt, nightMix);
    propsAndLife.update(dt, nightMix, character.position);
    minimap.update(character.position, character.cameraYaw, character.characterYaw);

    streamTimer += dt;
    if (streamTimer > 0.45) {
      streamTimer = 0;
      cityManager.updateStreaming(character.position.x, character.position.z);
    }

    // Smooth adaptive pixel-ratio governor in 'medium' (auto) mode
    if (currentQuality === 'medium' && rawFrameSec > 0) {
      govAccumSec += rawFrameSec;
      govFrames += 1;
      if (govAccumSec >= 1.5) {
        const avgFps = govFrames / govAccumSec;
        govLastFps = avgFps;
        govAccumSec = 0;
        govFrames = 0;

        const maxPr = getMaxAllowedPixelRatio();
        let nextPr = effectivePixelRatio;
        if (avgFps < 48 && effectivePixelRatio > 0.85) {
          nextPr = Math.max(0.85, effectivePixelRatio - 0.10);
        } else if (avgFps >= 56 && effectivePixelRatio < maxPr) {
          nextPr = Math.min(maxPr, effectivePixelRatio + 0.08);
        }
        if (Math.abs(nextPr - effectivePixelRatio) >= 0.02) {
          effectivePixelRatio = nextPr;
          applyRendererSize();
        }
      }
    }

    renderer.render(scene, camera);
  }

  animate();
}

bootRealSanoWalk().catch((err) => {
  console.error('Failed to boot Real Sano Walk:', err);
});
