import * as THREE from 'three';
import { TerrainSystem } from './world/terrain.js';
import { createWorldMaterials } from './world/materials.js';
import { CityChunkManager } from './world/cityManager.js';
import { SanoStationPlaza } from './world/stationPlaza.js';
import { SanoLandmarks } from './world/landmarks.js';
import { EkimaeCorridorHeroes } from './world/corridorEkimae.js';
import { HonchoCorridorHeroes } from './world/corridorHoncho.js';
import { YorozuTonoCorridorHeroes } from './world/corridorYorozuTono.js';
import { ReiheishiCorridorHeroes } from './world/corridorReiheishi.js';
import { buildCorridorSouthAndTaisho } from './world/corridorSouthAndTaisho.js';
import { applyMicroWeatheringUniforms } from './world/csmFacadeEnhancer.js';
import { StreetPropsAndLife } from './world/propsAndLife.js';
import { AtmosphereSystem } from './world/atmosphere.js';
import { createPostProcessPipeline, detectSoftwareWebGL } from './world/postProcess.js';
import {
  buildStaticGroupBVH,
  classifyGPU,
  createDevTelemetryPanel,
  patchThreeMeshBVH,
} from './engine/perfAndBvh.js';
import { cityEvents, cityTelemetry } from './engine/fastChunkLoader.js';
import { createPatrolTourBot, isPatrolBotEnabled } from './engine/patrolTourBot.js';
import { CharacterController } from './player/characterController.js';
import { ProceduralAudioSystem } from './audio/audio.js';
import { MinimapRenderer } from './ui/minimap.js';
import { HudController } from './ui/hud.js';

const SUPPRESSED_GHOST_IDS = Object.freeze([
  // EKIMAE_SUPPRESSED_GHOST_IDS
  3305, 3929, 4074, 6131, 6234,
  // OOMACHI_SUPPRESS_IDS
  752, 1913, 3865, 5191, 6426,
  // Honcho & South/Taisho suppressed slivers/patios/canopies
  4213, 4628, 4704, 4504, 4892, 5558,
]);

async function bootRealSanoWalk() {
  try {
    patchThreeMeshBVH();
  } catch {
    // Fallback cleanly to default Three.js raycasting if BVH patch fails
  }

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
  try {
    if (materials.buildingMaterial && materials.sharedUniforms) {
      applyMicroWeatheringUniforms(
        materials.buildingMaterial,
        {
          uNightMix: materials.sharedUniforms.uNightMix,
          uTime: materials.sharedUniforms.uTime,
          uWetness: 0.0,
          uWeatheringStrength: 0.65,
          uMortarDepth: 0.35,
          uRainStreakStrength: 0.24,
        },
        { attachHook: true },
      );
    }
  } catch (err) {
    console.warn('CSM facade enhancer fallback:', err);
  }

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
  const groundMesh = terrain.buildGroundMesh(materials.groundMaterial);
  scene.add(groundMesh);
  scene.add(terrain.buildMountainBackdrop());

  let bvhStats = null;
  try {
    bvhStats = buildStaticGroupBVH(groundMesh, { maxLeafTris: 16 });
  } catch {
    bvhStats = null;
  }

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
        : 2,
  );

  meta.pois = minimapData.pois || [];
  // Register all 7 custom corridor & landmark hero modules BEFORE loadInitialAround so zero generic boxes overlap
  const stationPlaza = new SanoStationPlaza(scene, terrain, cityManager, meta);
  const landmarks = new SanoLandmarks(scene, terrain, cityManager, meta);
  const ekimaeHeroes = new EkimaeCorridorHeroes(scene, terrain, cityManager, meta);
  const honchoHeroes = new HonchoCorridorHeroes(scene, terrain, cityManager, meta);
  const yorozuTonoHeroes = new YorozuTonoCorridorHeroes(scene, terrain, cityManager, meta);
  const reiheishiHeroes = new ReiheishiCorridorHeroes(scene, terrain, cityManager, meta);
  const southTaishoHeroes = buildCorridorSouthAndTaisho({ scene, cityManager, terrain });

  // Explicitly ensure all suppressed ghost/sliver/absorbed IDs drop both mesh AND footprint collider
  cityManager.registerCustomHeroIds(SUPPRESSED_GHOST_IDS, { keepFootprintCollider: false });

  const propsAndLife = new StreetPropsAndLife(scene, terrain, materials, meta);
  cityManager.onChunkLoaded = (key, data) => propsAndLife.onChunkLoaded(key, data);
  cityManager.onChunkUnloaded = (key) => propsAndLife.onChunkUnloaded(key);
  const audio = new ProceduralAudioSystem(meta);

  // Initialize Character at Sano Station South Exit Plaza (or optional URL camera / patrol bot params)
  const character = new CharacterController(scene, camera, terrain, cityManager, audio);
  const spawn = meta.destinations[0];
  const qX = urlParams.has('x') ? Number(urlParams.get('x')) : NaN;
  const qZ = urlParams.has('z') ? Number(urlParams.get('z')) : NaN;
  const qYaw = urlParams.has('yaw') ? Number(urlParams.get('yaw')) : NaN;
  const qPitch = urlParams.has('pitch') ? Number(urlParams.get('pitch')) : NaN;
  const qMode = urlParams.get('mode');
  let startX = Number.isFinite(qX) ? qX : spawn.x;
  let startZ = Number.isFinite(qZ) ? qZ : spawn.z;
  let startYaw = Number.isFinite(qYaw) ? qYaw : (spawn.yaw ?? 0);
  let startPitch = Number.isFinite(qPitch) ? qPitch : null;

  // Deterministic 1st-person patrol tour bot: active ONLY when ?bot=1 is present
  const patrolBot = isPatrolBotEnabled(window.location.search)
    ? createPatrolTourBot({ search: window.location.search, terrain })
    : null;
  let lastPatrolStopIndex = -1;
  if (patrolBot) {
    patrolBot.start();
    const s = patrolBot.getState();
    startX = s.x;
    startZ = s.z;
    startYaw = s.yaw;
    startPitch = s.pitch;
    lastPatrolStopIndex = s.stopIndex;
  }

  await cityManager.loadInitialAround(startX, startZ);
  if (qMode === 'first' || qMode === 'third') {
    character.setCameraMode(qMode);
  }
  if (patrolBot) {
    patrolBot.applyToCameraAndCharacter(character, camera);
  } else {
    character.teleportTo(startX, startZ, startYaw, startPitch);
  }

  setProgress(90);

  // Initialize Top-Left Minimap & Dual-Thumb Mobile HUD
  const minimap = new MinimapRenderer(
    document.getElementById('minimap-canvas'),
    document.getElementById('minimap-location'),
    minimapData,
    meta.destinations,
  );

  // Adaptive resolution governor & GTAO circuit-breaker state (rolling 1.5s window)
  let govAccumSec = 0;
  let govFrames = 0;
  let govLastFps = 60;
  const resetGovernor = () => {
    govAccumSec = 0;
    govFrames = 0;
  };

  const applyQuality = (quality) => {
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
  };

  // Opt-in local developer telemetry panel (default OFF; toggled in Settings, Shift+D, or ?debug=1)
  const devTelemetry = createDevTelemetryPanel({ autoInitFromQuery: false });
  devTelemetry.attachApp({
    renderer,
    scene,
    camera,
    character,
    atmosphere,
    cityManager,
    propsAndLife,
    meta,
    bvhStats,
    initialQuality: currentQuality,
    initialTimeOfDay: qTod || 'day',
    onQualityChange: applyQuality,
  });
  devTelemetry.enableKeyboardShortcut();
  devTelemetry.initFromUrlParams(window.location.search);

  classifyGPU({
    renderer,
    onClassified: (info) => {
      devTelemetry.setGPUInfo(info);
      cityTelemetry.setGpuTier(info);
    },
  }).catch(() => {});

  const hud = new HudController({
    canvas,
    character,
    atmosphere,
    cityManager,
    propsAndLife,
    audio,
    minimap,
    meta,
    devTelemetry,
    onTelemetryChange: (enabled) => {
      devTelemetry.setVisible(enabled);
      if (enabled) {
        devTelemetry.refreshTelemetry(govLastFps);
      }
    },
    onQualityChange: applyQuality,
  });

  let disposed = false;
  const disposeWorld = () => {
    if (disposed) return;
    disposed = true;
    patrolBot?.stop?.();
    window.removeEventListener('resize', handleResize);
    window.visualViewport?.removeEventListener('resize', handleResize);
    window.removeEventListener('beforeunload', disposeWorld);
    stationPlaza?.dispose?.();
    landmarks?.dispose?.();
    ekimaeHeroes?.dispose?.();
    honchoHeroes?.dispose?.();
    yorozuTonoHeroes?.dispose?.();
    reiheishiHeroes?.dispose?.();
    southTaishoHeroes?.dispose?.();
    devTelemetry?.dispose?.();
    cityManager?.dispose?.();
  };
  window.addEventListener('beforeunload', disposeWorld);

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
    honchoHeroes,
    yorozuTonoHeroes,
    reiheishiHeroes,
    southTaishoHeroes,
    propsAndLife,
    hud,
    devTelemetry,
    patrolBot,
    cityEvents,
    cityTelemetry,
    dispose: disposeWorld,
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

  // Main 60fps Game Loop with SwiftShader idle compositor breather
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
    window.addEventListener('pointerup', bumpActivity, { passive: true });
    window.addEventListener('touchstart', bumpActivity, { passive: true });
    window.addEventListener('touchmove', bumpActivity, { passive: true });
    window.addEventListener('wheel', bumpActivity, { passive: true });
    window.addEventListener('click', bumpActivity, { passive: true });
  }

  const scheduleNextFrame = () => {
    if (isSoftwareRenderer) {
      softwareFrameCount += 1;
      const idleMs = performance.now() - lastUserActivityMs;
      const isIdle = idleMs >= 650;
      const queueBusy = (cityManager._streamingQueue?.length ?? 0) > 0 && softwareFrameCount <= 16;
      if (isIdle && softwareFrameCount % 10 === 0) {
        // Explicit compositor breather so CDP Page.captureScreenshot never times out on heavy scenes (e.g. Daishi)
        setTimeout(() => requestAnimationFrame(animate), 160);
      } else if (isIdle) {
        const delayMs = patrolBot?.isActive() ? 16 : softwareFrameCount <= 4 || queueBusy ? 95 : 220;
        setTimeout(() => requestAnimationFrame(animate), delayMs);
      } else {
        requestAnimationFrame(animate);
      }
    } else {
      requestAnimationFrame(animate);
    }
  };

  function animate() {
    if (disposed) return;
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
    devTelemetry.beginFrame();
    materials.sharedUniforms.uTime.value += dt;

    if (patrolBot?.isActive()) {
      patrolBot.update(dt);
      patrolBot.applyToCameraAndCharacter(character, camera);
      const botState = patrolBot.getState();
      if (botState.stopIndex !== lastPatrolStopIndex) {
        lastPatrolStopIndex = botState.stopIndex;
        cityManager.updateStreaming(character.position.x, character.position.z);
      }
    } else {
      character.update(dt, camera.aspect);
    }
    atmosphere.update(dt, character.position);

    const nightMix = atmosphere.nightMix;
    const duskMix = atmosphere.duskMix;
    materials.signageMaterial.emissiveIntensity = THREE.MathUtils.lerp(0.18, 0.92, nightMix);
    stationPlaza.update(dt, nightMix, character.position);
    landmarks.update(dt, nightMix, character.position);
    ekimaeHeroes.update(dt, nightMix, character.position);
    honchoHeroes.update(dt, nightMix, character.position);
    yorozuTonoHeroes.update(dt, nightMix, character.position);
    reiheishiHeroes.update(dt, nightMix, character.position);
    southTaishoHeroes.update(dt, nightMix, character.position);
    propsAndLife.update(dt, nightMix, character.position);
    audio.updateAmbient?.(dt, character.position, nightMix);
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
            nextPr = Math.max(0.85, effectivePixelRatio - 0.1);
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
    if (devTelemetry.isVisible) {
      cityTelemetry.updateFrameTelemetry({
        fps: govLastFps,
        drawCalls: renderer.info?.render?.calls ?? 0,
        triangles: renderer.info?.render?.triangles ?? 0,
        loadedChunks: cityManager.loadedChunks.size,
        queuedChunks: cityManager._streamingQueue?.length ?? 0,
      });
    }
    devTelemetry.endFrame(dt, govLastFps);
    scheduleNextFrame();
  }

  requestAnimationFrame(animate);
}

bootRealSanoWalk().catch((err) => {
  console.error('Failed to boot Real Sano Walk:', err);
});
