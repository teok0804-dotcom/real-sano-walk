import * as THREE from 'three';
import {
  computeBoundsTree,
  disposeBoundsTree,
  acceleratedRaycast,
} from 'three-mesh-bvh';
import { getGPUTier } from 'detect-gpu';
import Stats from 'stats-gl';
import GUI from 'lil-gui';

const SOFTWARE_RENDERER_RE = /SwiftShader|llvmpipe|Software|Basic Render/i;

// Module-level scratch objects for zero-allocation BVH downward raycasts
const _raycaster = new THREE.Raycaster();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3(0, -1, 0);
const _rayHits = [];
const _worldNormal = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();

let _bvhPatched = false;

/**
 * Patches `three-mesh-bvh` onto `THREE.BufferGeometry.prototype` and `THREE.Mesh.prototype`.
 * Idempotent: safe to call multiple times across modules or hot reloads.
 * @returns {boolean} True if newly patched, false if already patched.
 */
export function patchThreeMeshBVH() {
  if (_bvhPatched) return false;
  if (!THREE.BufferGeometry.prototype.computeBoundsTree) {
    THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
  }
  if (!THREE.BufferGeometry.prototype.disposeBoundsTree) {
    THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  }
  if (THREE.Mesh.prototype.raycast !== acceleratedRaycast) {
    THREE.Mesh.prototype.raycast = acceleratedRaycast;
  }
  _bvhPatched = true;
  return true;
}

/**
 * Builds BVH bounds trees on every eligible static Mesh inside a Three.js Group/Object3D.
 * Skips InstancedMesh, SkinnedMesh, Line, Points, and geometries lacking position attributes.
 *
 * @param {THREE.Object3D} group
 * @param {object} [options]
 * @param {boolean} [options.force=false] Rebuild even if boundsTree already exists.
 * @param {boolean} [options.indirect=false] Use indirect index buffer (safe for shared/unmodified buffers).
 * @param {number} [options.maxLeafTris=10] Max triangles per BVH leaf.
 * @param {boolean} [options.filterWalkable=false] Only index meshes with userData.walkable !== false.
 * @returns {{ meshesBuilt: number, meshesSkipped: number, trianglesIndexed: number, buildMs: number, walkMeshes: THREE.Mesh[] }}
 */
export function buildStaticGroupBVH(group, options = {}) {
  patchThreeMeshBVH();
  const {
    force = false,
    indirect = false,
    maxLeafTris = 10,
    filterWalkable = false,
  } = options;

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let meshesBuilt = 0;
  let meshesSkipped = 0;
  let trianglesIndexed = 0;
  const walkMeshes = [];
  const seenGeoms = new Set();

  if (!group || typeof group.traverse !== 'function') {
    return { meshesBuilt: 0, meshesSkipped: 0, trianglesIndexed: 0, buildMs: 0, walkMeshes };
  }

  group.updateMatrixWorld?.(true);

  group.traverse((obj) => {
    if (
      !obj.isMesh ||
      obj.isInstancedMesh ||
      obj.isSkinnedMesh ||
      !obj.geometry ||
      !obj.geometry.attributes?.position
    ) {
      return;
    }
    if (filterWalkable && obj.userData?.walkable === false) {
      meshesSkipped += 1;
      return;
    }

    const geom = obj.geometry;
    walkMeshes.push(obj);

    if (seenGeoms.has(geom)) {
      meshesSkipped += 1;
      return;
    }
    seenGeoms.add(geom);

    const posCount = geom.attributes.position.count;
    const triCount = geom.index ? Math.floor(geom.index.count / 3) : Math.floor(posCount / 3);
    if (triCount <= 0) {
      meshesSkipped += 1;
      return;
    }

    if (geom.boundsTree && !force) {
      meshesSkipped += 1;
      trianglesIndexed += triCount;
      return;
    }

    if (geom.boundsTree && force && typeof geom.disposeBoundsTree === 'function') {
      geom.disposeBoundsTree();
    }

    try {
      if (typeof geom.computeBoundsTree === 'function') {
        geom.computeBoundsTree({ indirect, maxLeafTris });
        meshesBuilt += 1;
        trianglesIndexed += triCount;
      } else {
        meshesSkipped += 1;
      }
    } catch {
      meshesSkipped += 1;
    }
  });

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    meshesBuilt,
    meshesSkipped,
    trianglesIndexed,
    buildMs: Number((t1 - t0).toFixed(2)),
    walkMeshes,
  };
}

/**
 * Disposes BVH bounds trees attached to geometries inside a group.
 * @param {THREE.Object3D} group
 * @returns {number} Number of geometries disposed.
 */
export function disposeStaticGroupBVH(group) {
  let disposed = 0;
  if (!group || typeof group.traverse !== 'function') return disposed;
  const seen = new Set();
  group.traverse((obj) => {
    const geom = obj.geometry;
    if (!geom || seen.has(geom) || !geom.boundsTree) return;
    seen.add(geom);
    if (typeof geom.disposeBoundsTree === 'function') {
      geom.disposeBoundsTree();
      disposed += 1;
    }
  });
  return disposed;
}

/**
 * Fast BVH-accelerated downward raycast for millimeter-accurate plaza, step, and bridge grounding.
 * Uses pre-allocated module scratch objects (zero per-call heap allocations).
 *
 * @param {THREE.Object3D[] | THREE.Object3D} meshes Array of meshes/groups (or single Object3D).
 * @param {number} x World X coordinate.
 * @param {number} z World Z coordinate.
 * @param {number} [maxY=80] Upper ray start height.
 * @param {number} [minY=-20] Lower ray cutoff height.
 * @param {object} [outHit] Optional reusable object filled with `{ y, normalY, distance, object }`.
 * @returns {number | null} Highest surface Y inside `[minY, maxY]`, or `null` if no hit.
 */
export function raycastWalkSurfaceY(meshes, x, z, maxY = 80, minY = -20, outHit = null) {
  if (!meshes) return null;
  const isArray = Array.isArray(meshes);
  if (isArray && meshes.length === 0) return null;
  if (maxY <= minY) return null;

  _rayOrigin.set(x, maxY, z);
  _raycaster.set(_rayOrigin, _rayDir);
  _raycaster.near = 0;
  _raycaster.far = maxY - minY;
  _raycaster.firstHitOnly = true;

  _rayHits.length = 0;
  if (isArray) {
    _raycaster.intersectObjects(meshes, false, _rayHits);
  } else {
    _raycaster.intersectObject(meshes, true, _rayHits);
  }

  if (_rayHits.length === 0) return null;

  // Pick highest valid hit within [minY, maxY]
  let best = null;
  for (let i = 0; i < _rayHits.length; i++) {
    const h = _rayHits[i];
    const py = h.point.y;
    if (py >= minY && py <= maxY) {
      if (!best || py > best.point.y) best = h;
    }
  }
  if (!best) return null;

  if (outHit) {
    outHit.y = best.point.y;
    outHit.distance = best.distance;
    outHit.object = best.object;
    if (best.face?.normal && best.object?.matrixWorld) {
      _normalMatrix.getNormalMatrix(best.object.matrixWorld);
      _worldNormal.copy(best.face.normal).applyMatrix3(_normalMatrix).normalize();
      outHit.normalY = _worldNormal.y;
    } else {
      outHit.normalY = 1;
    }
  }

  const y = best.point.y;
  _rayHits.length = 0;
  return y;
}

/**
 * Synchronous WebGL renderer string check for software rasterizers (SwiftShader/llvmpipe).
 * Never blocks boot or triggers external network requests.
 *
 * @param {THREE.WebGLRenderer | WebGLRenderingContext | WebGL2RenderingContext | null} rendererOrGl
 * @returns {{ isSoftware: boolean, rendererString: string, unmaskedRenderer: string }}
 */
export function probeSoftwareWebGL(rendererOrGl = null) {
  let gl = null;
  let ownsContext = false;
  try {
    if (rendererOrGl?.getContext) {
      gl = rendererOrGl.getContext();
    } else if (rendererOrGl?.getParameter) {
      gl = rendererOrGl;
    } else if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      gl = c.getContext('webgl2') || c.getContext('webgl');
      ownsContext = Boolean(gl);
    }

    if (!gl) {
      return { isSoftware: false, rendererString: '', unmaskedRenderer: '' };
    }

    const rendererString = String(gl.getParameter(gl.RENDERER) || '');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const unmaskedRenderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const combined = `${rendererString} ${unmaskedRenderer}`;
    const isSoftware = SOFTWARE_RENDERER_RE.test(combined);

    return { isSoftware, rendererString, unmaskedRenderer };
  } catch {
    return { isSoftware: false, rendererString: '', unmaskedRenderer: '' };
  } finally {
    if (ownsContext) {
      try {
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

function tierToRecommendedQuality(tier, isSoftware, isMobile) {
  if (isSoftware) return 'low';
  if (tier >= 3 && !isMobile) return 'high';
  if (tier >= 2) return 'medium';
  return 'low';
}

/**
 * Non-blocking GPU classification combining an instant WebGL software rasterizer probe
 * with `detect-gpu`'s `getGPUTier()` benchmark lookup (with safe timeout & offline fallback).
 *
 * @param {object} [options]
 * @param {THREE.WebGLRenderer} [options.renderer]
 * @param {WebGLRenderingContext|WebGL2RenderingContext} [options.glContext]
 * @param {number} [options.timeoutMs=2200] Max wait for detect-gpu benchmark fetch.
 * @param {string} [options.benchmarksURL] Optional self-hosted benchmarks directory.
 * @param {Function} [options.onClassified] Optional callback invoked once classification completes.
 * @returns {Promise<{ tier: number, type: string, isSoftware: boolean, isMobile: boolean, gpu: string, fps: number|null, recommendedQuality: 'low'|'medium'|'high', source: string }>}
 */
export async function classifyGPU(options = {}) {
  const {
    renderer = null,
    glContext = null,
    timeoutMs = 2200,
    benchmarksURL = undefined,
    onClassified = null,
  } = options;

  const isMobileFallback =
    typeof navigator !== 'undefined' && typeof window !== 'undefined'
      ? /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '') || window.innerWidth < 768
      : false;

  const probe = probeSoftwareWebGL(glContext || renderer);
  const label = (probe.unmaskedRenderer || probe.rendererString || '').trim();

  let result;
  if (probe.isSoftware) {
    result = {
      tier: 0,
      type: 'SOFTWARE_RENDERER',
      isSoftware: true,
      isMobile: isMobileFallback,
      gpu: label || 'SwiftShader / Software WebGL',
      fps: null,
      recommendedQuality: 'low',
      source: 'webgl-probe',
    };
  } else {
    const gl = glContext || renderer?.getContext?.() || undefined;
    const gpuOpts = {
      failIfMajorPerformanceCaveat: false,
      ...(gl ? { glContext: gl } : {}),
      ...(benchmarksURL ? { benchmarksURL } : {}),
    };

    try {
      let timerId = null;
      const tierInfo = await Promise.race([
        getGPUTier(gpuOpts),
        new Promise((_, reject) => {
          timerId = setTimeout(() => reject(new Error('detect-gpu timeout')), timeoutMs);
        }),
      ]);
      if (timerId) clearTimeout(timerId);

      const detectedGpu = String(tierInfo?.gpu || label || 'unknown');
      const isSw = SOFTWARE_RENDERER_RE.test(detectedGpu);
      if (tierInfo?.type === 'SSR' && !isSw) {
        throw new Error('detect-gpu SSR mode');
      }
      const isMobile = Boolean(tierInfo?.isMobile ?? isMobileFallback);
      const tier = isSw ? 0 : Number.isFinite(tierInfo?.tier) ? tierInfo.tier : isMobile ? 2 : 2;
      result = {
        tier,
        type: isSw ? 'SOFTWARE_RENDERER' : String(tierInfo?.type || 'BENCHMARK'),
        isSoftware: isSw,
        isMobile,
        gpu: detectedGpu,
        fps: Number.isFinite(tierInfo?.fps) ? tierInfo.fps : null,
        recommendedQuality: tierToRecommendedQuality(tier, isSw, isMobile),
        source: 'detect-gpu',
      };
    } catch {
      // Offline / blocked CDN / headless Node fallback without throwing or stalling boot
      const isLikelyHigh =
        !isMobileFallback &&
        /RTX|GTX\s*(16|20|30|40|50)|Radeon\s*RX|Apple\s*M[1-9]|Intel\s*Arc/i.test(label);
      const isLikelyLow = /Mali-4|Adreno\s*[234]|PowerVR|HD Graphics\s*[2345]00/i.test(label);
      const tier = isLikelyHigh ? 3 : isLikelyLow ? 1 : 2;
      result = {
        tier,
        type: 'FALLBACK',
        isSoftware: false,
        isMobile: isMobileFallback,
        gpu: label || 'unknown',
        fps: null,
        recommendedQuality: tierToRecommendedQuality(tier, false, isMobileFallback),
        source: 'webgl-heuristic',
      };
    }
  }

  if (typeof onClassified === 'function') {
    try {
      onClassified(result);
    } catch {
      // Guard listener errors
    }
  }
  return result;
}

/**
 * On-demand Developer Diagnostics Controller wrapping `stats-gl` + `lil-gui`.
 *
 * STRICT CLEAN-HUD GUARANTEE:
 * - 100% hidden (`display: none`, zero DOM clutter on screen) by default.
 * - Lazily constructs `stats-gl` & `lil-gui` ONLY when first toggled visible or when `?debug=1`.
 * - Zero per-frame cost when hidden.
 */
export class DevTelemetryPanel {
  /**
   * @param {object} [options]
   * @param {boolean} [options.autoInitFromQuery=false] Auto-show ONLY when `?debug=1`.
   * @param {string} [options.title='Sano Walk Dev Telemetry']
   */
  constructor(options = {}) {
    this.title = options.title || 'Sano Walk Dev Telemetry';
    this._visible = false;
    this._initialized = false;
    this._disposed = false;
    this._app = {};
    this._gpuInfo = null;
    this._bvhStats = null;

    this._root = null;
    this._stats = null;
    this._gui = null;
    this._telemetryTimer = 0;

    this._state = {
      fps: '0.0',
      drawCalls: 0,
      triangles: 0,
      chunks: '0',
      gpuTier: 'pending',
      isSoftware: 'no',
      bvhMeshes: 0,
      bvhTris: 0,
      crowdAgents: 0,
      pos: '0.0, 0.0, 0.0',
      yawDeg: '0°',
      quality: 'medium',
      timeOfDay: 'day',
      exposure: 1.04,
      shadows: true,
      viewRadius: 2,
      crowdLevel: 'low',
      destination: '',
    };

    this._controllers = {};
    this._boundKeydown = (e) => {
      // Shift + D toggles telemetry panel when not typing in an input
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.shiftKey && (e.key === 'D' || e.key === 'd')) {
        this.toggle();
      }
    };

    if (options.autoInitFromQuery && typeof window !== 'undefined') {
      this.initFromUrlParams(window.location.search);
    }
  }

  get isVisible() {
    return this._visible;
  }

  /**
   * Attaches live application subsystems so `lil-gui` controls bind directly.
   * Safe to call before or after panel is opened.
   * @param {object} ctx
   */
  attachApp(ctx = {}) {
    this._app = { ...this._app, ...ctx };
    if (ctx.gpuInfo) this.setGPUInfo(ctx.gpuInfo);
    if (ctx.bvhStats) this.setBVHStats(ctx.bvhStats);
    if (ctx.initialQuality) this._state.quality = ctx.initialQuality;
    if (ctx.initialTimeOfDay) this._state.timeOfDay = ctx.initialTimeOfDay;
    if (ctx.initialCrowdLevel) this._state.crowdLevel = ctx.initialCrowdLevel;
    if (ctx.renderer?.toneMappingExposure !== undefined) {
      this._state.exposure = ctx.renderer.toneMappingExposure;
    }
    if (ctx.renderer?.shadowMap) {
      this._state.shadows = Boolean(ctx.renderer.shadowMap.enabled);
    }
    if (ctx.cityManager?.viewRadius !== undefined) {
      this._state.viewRadius = ctx.cityManager.viewRadius;
    }
    if (this._initialized && this._stats && ctx.renderer && !this._stats.gl) {
      try {
        this._stats.init(ctx.renderer);
      } catch {
        // Ignore WebGL init edge cases
      }
    }
    return this;
  }

  setGPUInfo(info) {
    this._gpuInfo = info;
    if (!info) return;
    this._state.gpuTier = `T${info.tier} (${info.type || info.source || '?'})`;
    this._state.isSoftware = info.isSoftware ? 'YES (CPU)' : 'no (GPU)';
    this._controllers.gpuTier?.updateDisplay?.();
    this._controllers.isSoftware?.updateDisplay?.();
  }

  setBVHStats(stats) {
    this._bvhStats = stats;
    if (!stats) return;
    this._state.bvhMeshes = stats.meshesBuilt ?? 0;
    this._state.bvhTris = stats.trianglesIndexed ?? 0;
    this._controllers.bvhMeshes?.updateDisplay?.();
    this._controllers.bvhTris?.updateDisplay?.();
  }

  /**
   * Checks query string and activates diagnostics ONLY when `?debug=1` or `?debug=true`.
   * @param {string} search Query string (e.g. `window.location.search`).
   * @returns {boolean} Whether debug mode was activated.
   */
  initFromUrlParams(search = '') {
    try {
      const params = new URLSearchParams(search);
      const dbg = params.get('debug');
      if (dbg === '1' || dbg === 'true') {
        this.setVisible(true);
        return true;
      }
    } catch {
      // Ignore malformed query string
    }
    return false;
  }

  /**
   * Binds an optional toggle button inside `#settings-modal` (or any DOM element).
   * @param {HTMLElement | string | null} buttonOrSelector
   * @returns {() => void} Unbind cleanup function.
   */
  bindToggleButton(buttonOrSelector) {
    if (typeof document === 'undefined' || !buttonOrSelector) return () => {};
    const btn =
      typeof buttonOrSelector === 'string'
        ? document.querySelector(buttonOrSelector)
        : buttonOrSelector;
    if (!btn) return () => {};

    const syncLabel = () => {
      btn.setAttribute('aria-pressed', this._visible ? 'true' : 'false');
      btn.classList?.toggle('is-selected', this._visible);
    };
    const onClick = () => {
      this.toggle();
      syncLabel();
    };
    syncLabel();
    btn.addEventListener('click', onClick);
    return () => btn.removeEventListener('click', onClick);
  }

  enableKeyboardShortcut() {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._boundKeydown);
    }
    return this;
  }

  _ensureInitialized() {
    if (this._initialized || this._disposed || typeof document === 'undefined') return;
    this._initialized = true;

    const root = document.createElement('div');
    root.id = 'sano-dev-telemetry';
    root.setAttribute('aria-hidden', 'true');
    root.style.position = 'fixed';
    root.style.inset = '0';
    root.style.pointerEvents = 'none';
    root.style.zIndex = '9000';
    root.style.display = 'none';
    document.body.appendChild(root);
    this._root = root;

    // 1. stats-gl overlay (top-left offset below brand lockup, click-through)
    try {
      const stats = new Stats({
        trackGPU: false,
        trackHz: false,
        trackCPT: false,
        logsPerSecond: 4,
        graphsPerSecond: 15,
        samplesLog: 40,
        samplesGraph: 10,
        precision: 1,
        horizontal: true,
        minimal: true,
      });
      if (this._app.renderer) {
        stats.init(this._app.renderer);
      }
      const statsDom = stats.dom || stats.domElement;
      if (statsDom) {
        statsDom.style.position = 'fixed';
        statsDom.style.top = '10px';
        statsDom.style.left = '50%';
        statsDom.style.transform = 'translateX(-50%)';
        statsDom.style.pointerEvents = 'none';
        statsDom.style.zIndex = '9001';
        root.appendChild(statsDom);
      }
      this._stats = stats;
    } catch {
      this._stats = null;
    }

    // 2. lil-gui inspector (top-right docked, interactive)
    try {
      const guiWrap = document.createElement('div');
      guiWrap.style.position = 'fixed';
      guiWrap.style.top = '56px';
      guiWrap.style.right = '12px';
      guiWrap.style.pointerEvents = 'auto';
      guiWrap.style.zIndex = '9002';
      root.appendChild(guiWrap);

      const gui = new GUI({
        title: this.title,
        container: guiWrap,
        width: 268,
      });

      const fPerf = gui.addFolder('Performance & GPU');
      this._controllers.fps = fPerf.add(this._state, 'fps').name('FPS').disable();
      this._controllers.drawCalls = fPerf.add(this._state, 'drawCalls').name('Draw Calls').disable();
      this._controllers.triangles = fPerf.add(this._state, 'triangles').name('Triangles').disable();
      this._controllers.chunks = fPerf.add(this._state, 'chunks').name('Chunks (L/Q)').disable();
      this._controllers.gpuTier = fPerf.add(this._state, 'gpuTier').name('GPU Tier').disable();
      this._controllers.isSoftware = fPerf.add(this._state, 'isSoftware').name('Software GL').disable();
      this._controllers.bvhMeshes = fPerf.add(this._state, 'bvhMeshes').name('BVH Meshes').disable();
      this._controllers.bvhTris = fPerf.add(this._state, 'bvhTris').name('BVH Tris').disable();
      this._controllers.crowdAgents = fPerf.add(this._state, 'crowdAgents').name('Yuka Agents').disable();

      const fCam = gui.addFolder('Camera / Position');
      this._controllers.pos = fCam.add(this._state, 'pos').name('X, Y, Z').disable();
      this._controllers.yawDeg = fCam.add(this._state, 'yawDeg').name('Yaw').disable();

      const fCtrl = gui.addFolder('Live Controls');
      this._controllers.quality = fCtrl
        .add(this._state, 'quality', ['low', 'medium', 'high'])
        .name('Quality')
        .onChange((val) => {
          this._app.onQualityChange?.(val);
        });
      this._controllers.timeOfDay = fCtrl
        .add(this._state, 'timeOfDay', ['day', 'dusk', 'night'])
        .name('Time of Day')
        .onChange((val) => {
          this._app.atmosphere?.setPreset?.(val);
          this._app.onTimeChange?.(val);
        });
      this._controllers.exposure = fCtrl
        .add(this._state, 'exposure', 0.4, 2.0, 0.02)
        .name('Exposure')
        .onChange((val) => {
          if (this._app.renderer) this._app.renderer.toneMappingExposure = val;
        });
      this._controllers.shadows = fCtrl
        .add(this._state, 'shadows')
        .name('Shadows')
        .onChange((val) => {
          if (this._app.renderer?.shadowMap) this._app.renderer.shadowMap.enabled = val;
          this._app.atmosphere?.setShadowsEnabled?.(val);
        });
      this._controllers.viewRadius = fCtrl
        .add(this._state, 'viewRadius', 1, 3, 1)
        .name('Chunk Radius')
        .onChange((val) => {
          this._app.cityManager?.setViewRadius?.(val);
          if (this._app.character?.position) {
            this._app.cityManager?.updateStreaming?.(
              this._app.character.position.x,
              this._app.character.position.z
            );
          }
        });
      this._controllers.crowdLevel = fCtrl
        .add(this._state, 'crowdLevel', ['off', 'low', 'normal'])
        .name('Crowd')
        .onChange((val) => {
          this._app.propsAndLife?.setCrowdLevel?.(val);
          this._app.yukaCrowd?.setCrowdLevel?.(val);
          this._app.onCrowdChange?.(val);
        });

      const dests = this._app.meta?.destinations;
      if (Array.isArray(dests) && dests.length > 0) {
        const destNames = dests.map((d) => d.name || d.id);
        this._state.destination = destNames[0];
        fCtrl
          .add(this._state, 'destination', destNames)
          .name('Teleport')
          .onChange((name) => {
            const target = dests.find((d) => (d.name || d.id) === name);
            if (target && this._app.character?.teleportTo) {
              this._app.character.teleportTo(target.x, target.z, target.yaw ?? 0, null);
            }
          });
      }

      fCtrl.add({ hide: () => this.hide() }, 'hide').name('Hide Debug Panel');
      fPerf.open();
      fCtrl.open();
      this._gui = gui;
    } catch {
      this._gui = null;
    }
  }

  setVisible(visible) {
    const next = Boolean(visible);
    if (this._disposed) return false;
    this._visible = next;

    if (next) {
      this._ensureInitialized();
      if (this._root) {
        this._root.style.display = 'block';
        this._root.setAttribute('aria-hidden', 'false');
      }
      this._gui?.show?.();
      this.refreshTelemetry();
    } else if (this._root) {
      this._root.style.display = 'none';
      this._root.setAttribute('aria-hidden', 'true');
      this._gui?.hide?.();
    }
    return this._visible;
  }

  show() {
    return this.setVisible(true);
  }

  hide() {
    return this.setVisible(false);
  }

  toggle() {
    return this.setVisible(!this._visible);
  }

  /** Call right before frame update/render. Fast no-op when hidden. */
  beginFrame() {
    if (!this._visible || !this._stats) return;
    this._stats.begin?.();
  }

  /**
   * Call right after frame render. Fast no-op when hidden.
   * @param {number} [dt=0.016] Frame delta seconds.
   * @param {number} [rollingFps=null] Optional pre-computed rolling FPS.
   */
  endFrame(dt = 0.016, rollingFps = null) {
    if (!this._visible) return;
    this._stats?.end?.();
    this._stats?.update?.();
    this._telemetryTimer += dt;
    if (this._telemetryTimer >= 0.25) {
      this._telemetryTimer = 0;
      this.refreshTelemetry(rollingFps);
    }
  }

  /** Pulls latest values into read-only `lil-gui` controllers. */
  refreshTelemetry(rollingFps = null) {
    if (!this._visible || !this._initialized) return;
    const { renderer, cityManager, character, yukaCrowd } = this._app;

    if (rollingFps !== null && Number.isFinite(rollingFps)) {
      this._state.fps = rollingFps.toFixed(1);
    } else if (this._stats?.fps !== undefined && Number.isFinite(this._stats.fps)) {
      this._state.fps = Number(this._stats.fps).toFixed(1);
    }

    if (renderer?.info?.render) {
      this._state.drawCalls = renderer.info.render.calls ?? 0;
      this._state.triangles = renderer.info.render.triangles ?? 0;
    }

    if (cityManager) {
      const loaded = cityManager.loadedChunks?.size ?? 0;
      const queued = cityManager._streamingQueue?.length ?? 0;
      this._state.chunks = `${loaded} / ${queued}`;
    }

    if (yukaCrowd?.getStats) {
      const cs = yukaCrowd.getStats();
      this._state.crowdAgents = (cs.activePedestrians ?? 0) + (cs.activeVehicles ?? 0);
    }

    if (character?.position) {
      const p = character.position;
      this._state.pos = `${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`;
    }
    if (Number.isFinite(character?.cameraYaw)) {
      const deg = ((character.cameraYaw * 180) / Math.PI + 360) % 360;
      this._state.yawDeg = `${deg.toFixed(0)}°`;
    }

    this._controllers.fps?.updateDisplay?.();
    this._controllers.drawCalls?.updateDisplay?.();
    this._controllers.triangles?.updateDisplay?.();
    this._controllers.chunks?.updateDisplay?.();
    this._controllers.crowdAgents?.updateDisplay?.();
    this._controllers.pos?.updateDisplay?.();
    this._controllers.yawDeg?.updateDisplay?.();
  }

  dispose() {
    this._disposed = true;
    this._visible = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._boundKeydown);
    }
    try {
      this._gui?.destroy?.();
    } catch {
      // Ignore destroy errors
    }
    try {
      this._stats?.dispose?.();
    } catch {
      // Ignore stats dispose errors
    }
    this._gui = null;
    this._stats = null;
    if (this._root?.parentNode) {
      this._root.parentNode.removeChild(this._root);
    }
    this._root = null;
    this._controllers = {};
    this._initialized = false;
  }
}

export function createDevTelemetryPanel(options = {}) {
  return new DevTelemetryPanel(options);
}
