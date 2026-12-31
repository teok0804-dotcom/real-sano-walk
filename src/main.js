import * as THREE from 'three';
import { TerrainSystem } from './world/terrain.js';
import { createWorldMaterials } from './world/materials.js';
import { CityChunkManager } from './world/cityManager.js';
import { SanoStationPlaza } from './world/stationPlaza.js';
import { SanoLandmarks } from './world/landmarks.js';
import { EkimaeCorridorHeroes } from './world/corridorEkimae.js';
import { ReiheishiCorridorHeroes } from './world/corridorReiheishi.js';
import { StreetPropsAndLife } from './world/propsAndLife.js';
import { AtmosphereSystem } from './world/atmosphere.js';
import { createPostProcessPipeline, detectSoftwareWebGL } from './world/postProcess.js';
import { CharacterController } from './player/characterController.js';
import { ProceduralAudioSystem } from './audio/audio.js';
import { MinimapRenderer } from './ui/minimap.js';
import { HudController } from './ui/hud.js';

async function bootRealSanoWalk() {
  const urlParams = new URLSearchParams(window.location.search);
  const progressWrap = document.getElementById('boot-progress');
  const progressBar = document.getElementById('boot-progress-bar');
  const setProgress = (pct) => {
    if (progressBar) progressBar.style.width = `${pct}%`;
  };

  const canvas = document.getElementById('game-canvas');
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || window.innerWidth < 768;

  // Pre-detect software WebGL (SwiftShader / llvmpipe) before creating main WebGLRenderer
  // so 4x CPU MSAA is avoided on headless software rasterizers while kept on real GPUs.
  let isSoftwarePrecheck = false;
  try {
    const probeCanvas = document.createElement('canvas');
    const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (probeGl) {
      const dbg = probeGl.getExtension('WEBGL_debug_renderer_info');
      const rStr = `${probeGl.getParameter(probeGl.RENDERER) || ''} ${
        dbg ? probeGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '' : ''
      }`;
      isSoftwarePrecheck = /SwiftShader|llvmpipe|Software|Basic Render/i.test(rStr);
      probeGl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    // Ignore probe errors
  }

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isSoftwarePrecheck,
    powerPreference: 'high-performance',
  });
  const isSoftwareRenderer = isSoftwarePrecheck || detectSoftwareWebGL(renderer);

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = isSoftwareRenderer ? THREE.BasicShadowMap : THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const qFov = Number(urlParams.get('fov'));
  const initialFov = Number.isFinite(qFov) && qFov >= 28 && qFov <= 95 ? qFov : 56;
  const camera = new THREE.PerspectiveCamera(initialFov, window.innerWidth / window.innerHeight, 0.35, 2800);

  let currentQuality = 'medium';
  let pixelRatioCap = isSoftwareRenderer ? 0.72 : isMobile ? 1.35 : 1.5;
  const getMaxAllowedPixelRatio = () => Math.min(window.devicePixelRatio || 1, pixelRatioCap);
  let effectivePixelRatio = getMaxAllowedPixelRatio();
  let postProcess = null;
  const applyRendererSize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    const maxPr = getMaxAllowedPixelRatio();
    effectivePixelRatio =
      currentQuality === 'medium' && !isSoftwareRenderer
        ? THREE.MathUtils.clamp(effectivePixelRatio, 0.85, maxPr)
        : maxPr;
    renderer.setPixelRatio(effectivePixelRatio);
    renderer.setSize(w, h, false);
    if (postProcess) {
      postProcess.setSize(w, h, effectivePixelRatio);
    }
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
  const atmosphere = new AtmosphereSystem(scene, materials.sharedUniforms, renderer, {
    shadowMapSize: isSoftwareRenderer ? 1024 : 1536,
    shadowFrustumHalf: isSoftwareRenderer ? 30 : 35,
  });
  atmosphere.setShadowsEnabled(true);
  const qTod = urlParams.get('tod');
  if (qTod === 'day' || qTod === 'dusk' || qTod === 'night') {
    atmosphere.setPreset?.(qTod);
  }

  const terrain = new TerrainSystem(terrainData);
  scene.add(terrain.buildGroundMesh(materials.groundMaterial));
  scene.add(terrain.buildMountainBackdrop());

  postProcess = createPostProcessPipeline(renderer, scene, camera, currentQuality, {
    isSoftwareRenderer,
  });
  postProcess.setSize(window.innerWidth, window.innerHeight, effectivePixelRatio);

  const cityManager = new CityChunkManager(scene, terrain, materials, meta);
  const qVr = Number(urlParams.get('vr'));
  const allowOverrideVr = !isSoftwareRenderer || urlParams.get('forceVr') === '1';
  cityManager.setViewRadius(
    allowOverrideVr && Number.isFinite(qVr) && qVr >= 1 && qVr <= 3
      ? Math.round(qVr)
      : isSoftwareRenderer
        ? 1
        : 2
  );

  meta.pois = minimapData.pois || [];
  // Register all custom hero building IDs BEFORE loadInitialAround so zero generic boxes overlap
  const stationPlaza = new SanoStationPlaza(scene, terrain, cityManager, meta);
  const landmarks = new SanoLandmarks(scene, terrain, cityManager, meta);
  const ekimaeHeroes = new EkimaeCorridorHeroes(scene, terrain, cityManager, meta);
  const reiheishiHeroes = new ReiheishiCorridorHeroes(scene, terrain, cityManager, meta);
  const propsAndLife = new StreetPropsAndLife(scene, terrain, materials, meta);
  cityManager.onChunkLoaded = (key, data) => propsAndLife.onChunkLoaded(key, data);
  cityManager.onChunkUnloaded = (key) => propsAndLife.onChunkUnloaded(key);
  const audio = new ProceduralAudioSystem();

  // Initialize Character at Sano Station South Exit Plaza (or optional URL camera query params)
  const character = new CharacterController(scene, camera, terrain, cityManager, audio);
  const spawn = meta.destinations[0];
  const qX = urlParams.has('x') ? Number(urlParams.get('x')) : NaN;
  const qZ = urlParams.has('z') ? Number(urlParams.get('z')) : NaN;
  const qYaw = urlParams.has('yaw') ? Number(urlParams.get('yaw')) : NaN;
  const qPitch = urlParams.has('pitch') ? Number(urlParams.get('pitch')) : NaN;
  const qMode = urlParams.get('mode');
  const startX = Number.isFinite(qX) ? qX : spawn.x;
  const startZ = Number.isFinite(qZ) ? qZ : spawn.z;
  const startYaw = Number.isFinite(qYaw) ? qYaw : (spawn.yaw ?? 0);
  const startPitch = Number.isFinite(qPitch) ? qPitch : null;

  await cityManager.loadInitialAround(startX, startZ);
  if (qMode === 'first' || qMode === 'third') {
    character.setCameraMode(qMode);
  }
  character.teleportTo(startX, startZ, startYaw, startPitch);

  setProgress(90);

  // Initialize Top-Left Minimap & Dual-Thumb Mobile HUD
  const minimap = new MinimapRenderer(
    document.getElementById('minimap-canvas'),
    document.getElementById('minimap-location'),
    minimapData,
    meta.destinations
  );

  // Adaptive resolution governor & GTAO circuit-breaker state (rolling 1.5s window)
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
      if (isSoftwareRenderer) {
        // Software WebGL (SwiftShader/llvmpipe): single-pass rendering + fast 1-tap BasicShadowMap
        pixelRatioCap = quality === 'low' ? 0.65 : quality === 'high' ? 0.82 : 0.72;
        renderer.shadowMap.enabled = quality !== 'low';
        renderer.shadowMap.type = THREE.BasicShadowMap;
        atmosphere.setShadowMapSize(1024);
        atmosphere.setShadowsEnabled(quality !== 'low');
        cityManager.setViewRadius(quality === 'high' ? 2 : 1);
      } else if (quality === 'low') {
        pixelRatioCap = 0.85;
        renderer.shadowMap.enabled = false;
        atmosphere.setShadowsEnabled(false);
        cityManager.setViewRadius(1);
      } else if (quality === 'medium') {
        pixelRatioCap = isMobile ? 1.35 : 1.5;
        renderer.shadowMap.enabled = true;
        atmosphere.setShadowMapSize(1536);
        atmosphere.setShadowsEnabled(true);
        cityManager.setViewRadius(2);
      } else {
        pixelRatioCap = 2.0;
        renderer.shadowMap.enabled = true;
        atmosphere.setShadowMapSize(2048);
        atmosphere.setShadowsEnabled(true);
        cityManager.setViewRadius(3);
      }
      postProcess?.setQuality(quality);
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
    postProcess,
    cityManager,
    stationPlaza,
    landmarks,
    ekimaeHeroes,
    reiheishiHeroes,
    propsAndLife,
    hud,
    getRenderStats: () => ({
      quality: currentQuality,
      isSoftwareRenderer,
      isComposerActive: Boolean(postProcess?.isComposerActive),
      gtaoEnabled: Boolean(postProcess?.isGtaoEnabled),
      shadowMapEnabled: Boolean(renderer.shadowMap.enabled),
      drawCalls: renderer.info?.render?.calls ?? 0,
      triangles: renderer.info?.render?.triangles ?? 0,
      loadedChunks: cityManager.loadedChunks.size,
      queuedChunks: cityManager._streamingQueue?.length ?? 0,
      effectivePixelRatio: Number(effectivePixelRatio.toFixed(2)),
      pixelRatioCap,
      rollingFps: Number(govLastFps.toFixed(1)),
    }),
  };

  setProgress(100);
  setTimeout(() => {
    progressWrap?.classList.add('done');
  }, 180);

  // Main 60fps Game Loop with compositor-friendly frame pacing
  const clock = new THREE.Clock();
  let streamTimer = 0;
  let lastPerfMs = performance.now();
  let softwareFrameCount = 0;
  let lastUserActivityMs = performance.now();
  if (isSoftwareRenderer) {
    const bumpActivity = () => {
      lastUserActivityMs = performance.now();
    };
    window.addEventListener('keydown', bumpActivity, { passive: true });
    window.addEventListener('keyup', bumpActivity, { passive: true });
    window.addEventListener('pointerdown', bumpActivity, { passive: true });
    window.addEventListener('pointermove', bumpActivity, { passive: true });
    window.addEventListener('click', bumpActivity, { passive: true });
  }

  const scheduleNextFrame = (rawFrameSec) => {
    if (isSoftwareRenderer) {
      softwareFrameCount += 1;
      const idleMs = performance.now() - lastUserActivityMs;
      const queueBusy = (cityManager._streamingQueue?.length ?? 0) > 0 && softwareFrameCount <= 16;
      const delayMs = softwareFrameCount <= 4 || queueBusy || idleMs < 650 ? 95 : 420;
      setTimeout(() => requestAnimationFrame(animate), delayMs);
    } else if (rawFrameSec > 0.065) {
      setTimeout(() => requestAnimationFrame(animate), 18);
    } else {
      requestAnimationFrame(animate);
    }
  };

  function animate() {
    if (document.hidden) {
      lastPerfMs = performance.now();
      clock.getDelta();
      setTimeout(animate, 350);
      return;
    }
    const nowMs = performance.now();
    const rawFrameSec = Math.min(Math.max((nowMs - lastPerfMs) * 0.001, 0), 0.25);
    lastPerfMs = nowMs;

    const dt = Math.min(clock.getDelta(), 0.05);
    materials.sharedUniforms.uTime.value += dt;

    character.update(dt, camera.aspect);
    atmosphere.update(dt, character.position);

    const nightMix = atmosphere.nightMix;
    const duskMix = atmosphere.duskMix;
    materials.signageMaterial.emissiveIntensity = THREE.MathUtils.lerp(0.18, 0.92, nightMix);
    stationPlaza.update(dt, nightMix, character.position);
    landmarks.update(dt, nightMix, character.position);
    ekimaeHeroes.update(dt, nightMix, character.position);
    reiheishiHeroes.update(dt, nightMix, character.position);
    propsAndLife.update(dt, nightMix, character.position);
    minimap.update(character.position, character.cameraYaw, character.characterYaw);

    streamTimer += dt;
    if (streamTimer > 0.45) {
      streamTimer = 0;
      cityManager.updateStreaming(character.position.x, character.position.z);
    }
    cityManager.tickStreamingQueue();

    // Rolling FPS governor ('medium' DPR scaling) & 'high' GTAO safety circuit-breaker
    if (rawFrameSec > 0 && (currentQuality === 'medium' || currentQuality === 'high')) {
      govAccumSec += rawFrameSec;
      govFrames += 1;
      if (govAccumSec >= 1.5) {
        const avgFps = govFrames / govAccumSec;
        const windowSec = govAccumSec;
        govLastFps = avgFps;
        govAccumSec = 0;
        govFrames = 0;

        if (currentQuality === 'high') {
          postProcess.checkSafety(avgFps, windowSec);
        } else if (!isSoftwareRenderer) {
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
    }

    postProcess.update(nightMix, duskMix, dt);
    postProcess.render();
    scheduleNextFrame(rawFrameSec);
  }

  requestAnimationFrame(animate);
}

bootRealSanoWalk().catch((err) => {
  console.error('Failed to boot Real Sano Walk:', err);
});
