import * as THREE from 'three';

const STYLE_ID = {
  residential: 0,
  shophouse: 1,
  cultural_retail: 1,
  commercial: 2,
  office: 2,
  hotel: 2,
  temple: 3,
  civic_modern: 4,
  station: 4,
  canopy: 4,
};

const WALL_PALETTES = {
  residential: ['#dfd9cf', '#d1cabf', '#e5dfd4', '#c5c0b7', '#d8cbb9', '#bcc2c7'],
  shophouse: ['#dcd4c6', '#c9bfb0', '#e2dcd2', '#bdb3a6', '#d2c2ae'],
  cultural_retail: ['#ebe5d8', '#d6cbb8', '#cfc4b0'],
  commercial: ['#d0d5db', '#bfc6ce', '#e0e4e7', '#aeb7c0', '#d6d0c7'],
  office: ['#c8cfd7', '#b5bec9', '#dce2e8', '#a1acb8'],
  hotel: ['#d9d2c7', '#c8bfb2', '#e2ddd4'],
  temple: ['#efeae0', '#e6dfd1'],
  civic_modern: ['#dce2e8', '#c9d2dc'],
  station: ['#d5dde5', '#c2ccd6'],
  canopy: ['#aeb6bf'],
};

const ROOF_PALETTES = {
  gabled: ['#393e45', '#4a3d37', '#2f3d4c', '#43474d', '#54433a'],
  hipped: ['#383d44', '#473c36', '#313f4e', '#44484e'],
  pitched: ['#3b4048', '#4a3d37', '#2f3d4c', '#45484d', '#54433a'],
  temple: ['#2e3238', '#383d43'],
  flat: ['#7b8087', '#6d7279', '#878b90'],
  canopy: ['#848c96', '#6f7882'],
  shed: ['#78818a', '#636c74'],
};

const ZONE_SIGN_CELLS = {
  ramen_street: [0, 1, 2, 4, 5, 11, 7, 0, 1],
  yakuyoke: [3, 6, 10, 7, 0, 1, 3],
  ekimae: [0, 1, 4, 8, 9, 11, 12, 13, 14, 15],
};

function pickFromPalette(list, seed) {
  const idx = Math.floor(((seed || 0) * 9973) % list.length);
  return new THREE.Color(list[Math.abs(idx) % list.length]);
}

function parseColorSafe(hex, fallbackList, seed) {
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex.trim())) {
    return new THREE.Color(hex.trim());
  }
  return pickFromPalette(fallbackList, seed);
}

function closestPointOnSegment2D(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const l2 = vx * vx + vz * vz;
  if (l2 < 1e-8) return { x: ax, z: az, distSq: (px - ax) ** 2 + (pz - az) ** 2 };
  const t = THREE.MathUtils.clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1);
  const qx = ax + t * vx;
  const qz = az + t * vz;
  return { x: qx, z: qz, distSq: (px - qx) ** 2 + (pz - qz) ** 2 };
}

function pointInPoly2D(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distToPolyEdge2D(px, pz, pts) {
  let minD2 = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const r = closestPointOnSegment2D(px, pz, a[0], a[1], b[0], b[1]);
    if (r.distSq < minD2) minD2 = r.distSq;
  }
  return Math.sqrt(minD2);
}

/**
 * Computes an Oriented Bounding Box (OBB) aligned to `forcedYaw` (or the longest footprint edge).
 * Guarantees axis U is always the major (ridge) axis so hL >= hW.
 */
function computeBuildingOBB(pts, forcedYaw = null) {
  let yaw = Number.isFinite(forcedYaw) ? forcedYaw : null;
  if (yaw === null) {
    let maxLenSq = -1;
    let bestAngle = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const l2 = dx * dx + dz * dz;
      if (l2 > maxLenSq) {
        maxLenSq = l2;
        bestAngle = Math.atan2(dz, dx);
      }
    }
    yaw = bestAngle;
  }

  let ux = Math.cos(yaw);
  let uz = Math.sin(yaw);
  let vx = -uz;
  let vz = ux;

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of pts) {
    const pu = p[0] * ux + p[1] * uz;
    const pv = p[0] * vx + p[1] * vz;
    if (pu < minU) minU = pu;
    if (pu > maxU) maxU = pu;
    if (pv < minV) minV = pv;
    if (pv > maxV) maxV = pv;
  }

  let spanU = maxU - minU;
  let spanV = maxV - minV;

  // Ensure U is always the major (longer) ridge axis
  if (spanV > spanU) {
    const tx = ux;
    const tz = uz;
    ux = vx;
    uz = vz;
    vx = -tx;
    vz = -tz;
    const tMin = minU;
    const tMax = maxU;
    minU = minV;
    maxU = maxV;
    minV = -tMax;
    maxV = -tMin;
    const tmp = spanU;
    spanU = spanV;
    spanV = tmp;
  }

  const cU = (minU + maxU) * 0.5;
  const cV = (minV + maxV) * 0.5;
  const cx = cU * ux + cV * vx;
  const cz = cU * uz + cV * vz;

  return {
    cx,
    cz,
    ux,
    uz,
    vx,
    vz,
    hL: Math.max(0.8, spanU * 0.5),
    hW: Math.max(0.8, spanV * 0.5),
    obbArea: Math.max(1.0, spanU * spanV),
  };
}

function isWarmEkimaeRoad(name) {
  if (!name) return false;
  return /駅前通り|佐野停車場|佐野駅/.test(name);
}

export class CityChunkManager {
  constructor(scene, terrain, materials, meta) {
    this.scene = scene;
    this.terrain = terrain;
    this.materials = materials;
    this.meta = meta;
    this.chunkSize = meta.chunkSize || 200;

    this.chunkRegistry = new Map();
    for (const c of meta.chunks || []) {
      this.chunkRegistry.set(`${c.cx}_${c.cz}`, c);
    }

    this.chunkDataStore = new Map(); // key -> raw chunk JSON
    this._coreLoadedPromise = null;
    this._restLoadedPromise = null;
    this._poisLoadedPromise = null;
    this.loadedChunks = new Map(); // key -> { group, colliders }

    this.collisionCells = new Map(); // "gx_gz" -> Set of building collision entries
    this.customColliders = []; // Landmark AABB/circle colliders

    // Real Sano City Promotion POIs & Dynamic 2048x2048 Storefront Sign Atlas
    this.activePois = [];
    this.poisByChunk = new Map(); // "cx_cz" -> Array<poi>
    this.poisById = new Map();
    this.poiAtlas = null;

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'SanoCityChunks';
    this.scene.add(this.rootGroup);

    this.viewRadiusChunks = 2; // 5x5 chunks = 1km x 1km active around player
    this.lastCenterChunkKey = '';
    this._lastCenterCx = 0;
    this._lastCenterCz = 0;
    this._streamingQueue = [];
    this._streamingQueuedSet = new Set();
    this.onChunkLoaded = null;
    this.onChunkUnloaded = null;
  }

  /**
   * Public initialization hook (also automatically invoked by loadInitialAround).
   * Loads verified real Sano POIs from ./data/sano_pois.json and builds the dynamic
   * 2048x2048 storefront signboard atlas gracefully.
   */
  async init() {
    return this._ensurePoisLoaded();
  }

  async _ensurePoisLoaded() {
    if (!this._poisLoadedPromise) {
      this._poisLoadedPromise = fetch('data/sano_pois.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (!json || !Array.isArray(json.pois) || !json.pois.length) return;
          this.activePois = json.pois.filter((p) => p && p.status !== 'closed');
          this.poisByChunk.clear();
          this.poisById.clear();

          for (const poi of this.activePois) {
            if (!poi.id) continue;
            this.poisById.set(poi.id, poi);
            const px = Number.isFinite(poi.wx) ? poi.wx : poi.x;
            const pz = Number.isFinite(poi.wz) ? poi.wz : poi.z;
            if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
            const ck = `${Math.floor(px / this.chunkSize)}_${Math.floor(pz / this.chunkSize)}`;
            if (!this.poisByChunk.has(ck)) this.poisByChunk.set(ck, []);
            this.poisByChunk.get(ck).push(poi);
          }

          if (this.poiAtlas) this.poiAtlas.dispose();
          if (this.materials && typeof this.materials.createPoiSignAtlas === 'function') {
            this.poiAtlas = this.materials.createPoiSignAtlas(this.activePois);
          }

          // Rebuild any chunks that were already instantiated before POI atlas arrived
          if (this.loadedChunks.size > 0) {
            const keys = Array.from(this.loadedChunks.keys());
            for (const key of keys) {
              if (this.poisByChunk.has(key)) {
                this._unloadChunk(key, this.loadedChunks.get(key));
                this._instantiateChunk(key);
              }
            }
          }
        })
        .catch(() => {
          // Proceed gracefully with fallback signage atlas if sano_pois.json is absent
        });
    }
    return this._poisLoadedPromise;
  }

  setViewRadius(radiusChunks) {
    this.viewRadiusChunks = THREE.MathUtils.clamp(radiusChunks, 1, 3);
    this.lastCenterChunkKey = '';
  }

  addCustomBoxCollider(cx, cz, halfW, halfD, angle = 0) {
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const corners = [
      [-halfW, -halfD],
      [halfW, -halfD],
      [halfW, halfD],
      [-halfW, halfD],
    ].map(([lx, lz]) => [cx + lx * cosA - lz * sinA, cz + lx * sinA + lz * cosA]);
    const entry = {
      id: `custom_${this.customColliders.length}`,
      cx,
      cz,
      rBound: Math.hypot(halfW, halfD) + 1.5,
      pts: corners,
    };
    this.customColliders.push(entry);
    this._registerCollider(entry);
  }

  _registerCollider(bEntry) {
    const cellSize = 24;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of bEntry.pts) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    const gx0 = Math.floor((minX - 1) / cellSize);
    const gx1 = Math.floor((maxX + 1) / cellSize);
    const gz0 = Math.floor((minZ - 1) / cellSize);
    const gz1 = Math.floor((maxZ + 1) / cellSize);
    bEntry._cells = [];
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const ck = `${gx}_${gz}`;
        if (!this.collisionCells.has(ck)) this.collisionCells.set(ck, new Set());
        this.collisionCells.get(ck).add(bEntry);
        bEntry._cells.push(ck);
      }
    }
  }

  _unregisterCollider(bEntry) {
    if (!bEntry._cells) return;
    for (const ck of bEntry._cells) {
      const set = this.collisionCells.get(ck);
      if (set) set.delete(bEntry);
    }
    bEntry._cells = null;
  }

  /**
   * Push player capsule (px, pz, radius) smoothly out of building walls.
   */
  resolveCollision(px, pz, radius = 0.44) {
    const b = this.meta.bounds;
    let x = THREE.MathUtils.clamp(px, b.xMin + 12, b.xMax - 12);
    let z = THREE.MathUtils.clamp(pz, b.zMin + 12, b.zMax - 12);

    const cellSize = 24;
    const gx = Math.floor(x / cellSize);
    const gz = Math.floor(z / cellSize);
    const set = this.collisionCells.get(`${gx}_${gz}`);
    if (!set || set.size === 0) return { x, z, hit: false };

    let hitAny = false;
    const rSq = radius * radius;

    for (let iter = 0; iter < 2; iter++) {
      for (const col of set) {
        if (Math.abs(x - col.cx) > col.rBound || Math.abs(z - col.cz) > col.rBound) continue;
        const pts = col.pts;
        const inside = pointInPoly2D(x, z, pts);

        let bestDistSq = Infinity;
        let bestQx = x;
        let bestQz = z;
        for (let i = 0; i < pts.length; i++) {
          const p0 = pts[i];
          const p1 = pts[(i + 1) % pts.length];
          const res = closestPointOnSegment2D(x, z, p0[0], p0[1], p1[0], p1[1]);
          if (res.distSq < bestDistSq) {
            bestDistSq = res.distSq;
            bestQx = res.x;
            bestQz = res.z;
          }
        }

        if (inside) {
          let dx = bestQx - x;
          let dz = bestQz - z;
          const d = Math.hypot(dx, dz);
          if (d < 1e-5) {
            dx = x - col.cx;
            dz = z - col.cz;
            const cd = Math.hypot(dx, dz) + 1e-5;
            x = bestQx + (dx / cd) * (radius + 0.05);
            z = bestQz + (dz / cd) * (radius + 0.05);
          } else {
            x = bestQx + (dx / d) * (radius + 0.05);
            z = bestQz + (dz / d) * (radius + 0.05);
          }
          hitAny = true;
        } else if (bestDistSq < rSq) {
          const d = Math.sqrt(bestDistSq);
          if (d > 1e-5) {
            const push = radius - d;
            x += ((x - bestQx) / d) * push;
            z += ((z - bestQz) / d) * push;
          } else {
            const dx = x - col.cx;
            const dz = z - col.cz;
            const cd = Math.hypot(dx, dz) + 1e-5;
            x += (dx / cd) * radius;
            z += (dz / cd) * radius;
          }
          hitAny = true;
        }
      }
    }

    return { x, z, hit: hitAny };
  }

  /**
   * Returns nearest named street at world (x, z) from loaded chunk road data.
   */
  getStreetNameAt(x, z, maxDist = 26) {
    const cx0 = Math.floor(x / this.chunkSize);
    const cz0 = Math.floor(z / this.chunkSize);
    let bestName = null;
    let bestD2 = maxDist * maxDist;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const data = this.chunkDataStore.get(`${cx0 + dx}_${cz0 + dz}`);
        if (!data || !data.roads) continue;
        for (const r of data.roads) {
          if (!r.name || !r.pts || r.pts.length < 2) continue;
          for (let i = 0; i < r.pts.length - 1; i++) {
            const a = r.pts[i];
            const b = r.pts[i + 1];
            const res = closestPointOnSegment2D(x, z, a[0], a[1], b[0], b[1]);
            if (res.distSq < bestD2) {
              bestD2 = res.distSq;
              bestName = r.name;
            }
          }
        }
      }
    }
    return bestName;
  }

  async _ensureCoreBundle() {
    if (!this._coreLoadedPromise) {
      this._coreLoadedPromise = fetch('data/chunks_core.json')
        .then((r) => r.json())
        .then((obj) => {
          for (const [k, v] of Object.entries(obj)) {
            this.chunkDataStore.set(k, v);
          }
        });
    }
    return this._coreLoadedPromise;
  }

  async _ensureRestBundle() {
    if (!this._restLoadedPromise) {
      this._restLoadedPromise = fetch('data/chunks_rest.json')
        .then((r) => r.json())
        .then((obj) => {
          for (const [k, v] of Object.entries(obj)) {
            this.chunkDataStore.set(k, v);
          }
          this.lastCenterChunkKey = '';
        });
    }
    return this._restLoadedPromise;
  }

  async loadInitialAround(x, z) {
    await Promise.all([this._ensureCoreBundle(), this._ensurePoisLoaded()]);
    const cx0 = Math.floor(x / this.chunkSize);
    const cz0 = Math.floor(z / this.chunkSize);

    let needsOuter = false;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const key = `${cx0 + dx}_${cz0 + dz}`;
        if (this.chunkRegistry.has(key) && !this.chunkDataStore.has(key)) {
          needsOuter = true;
        }
      }
    }

    if (needsOuter) {
      await this._ensureRestBundle();
    } else {
      this._ensureRestBundle();
    }

    this.lastCenterChunkKey = '';
    this.updateStreaming(x, z, { syncMaxRadius: 1 });
  }

  _updateChunkShadowDistance(cx0, cz0) {
    for (const [key, entry] of this.loadedChunks.entries()) {
      const [kcx, kcz] = key.split('_').map(Number);
      const nearShadow = Math.abs(kcx - cx0) <= 1 && Math.abs(kcz - cz0) <= 1;
      if (entry.bMesh) entry.bMesh.castShadow = nearShadow;
      if (entry.shadowMeshes) {
        for (const m of entry.shadowMeshes) {
          m.castShadow = nearShadow;
        }
      }
    }
  }

  updateStreaming(x, z, options = {}) {
    const cx0 = Math.floor(x / this.chunkSize);
    const cz0 = Math.floor(z / this.chunkSize);
    const centerKey = `${cx0}_${cz0}_${this.viewRadiusChunks}_${this.chunkDataStore.size}`;
    if (centerKey === this.lastCenterChunkKey) return;
    this.lastCenterChunkKey = centerKey;
    this._lastCenterCx = cx0;
    this._lastCenterCz = cz0;

    const r = this.viewRadiusChunks;
    const syncMaxRadius = options.syncMaxRadius ?? 1;
    const syncCandidates = [];
    const queueCandidates = [];

    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const key = `${cx0 + dx}_${cz0 + dz}`;
        if (!this.chunkDataStore.has(key) || this.loadedChunks.has(key)) continue;
        const cheb = Math.max(Math.abs(dx), Math.abs(dz));
        const dist = dx * dx + dz * dz;
        if (cheb <= syncMaxRadius) {
          syncCandidates.push({ key, dist });
        } else {
          queueCandidates.push({ key, dist });
        }
      }
    }

    syncCandidates.sort((a, b) => a.dist - b.dist);
    for (const c of syncCandidates) {
      this._instantiateChunk(c.key);
    }

    queueCandidates.sort((a, b) => a.dist - b.dist);
    this._streamingQueue.length = 0;
    this._streamingQueuedSet.clear();
    for (const c of queueCandidates) {
      this._streamingQueue.push(c.key);
      this._streamingQueuedSet.add(c.key);
    }

    const unloadDist = r + 1;
    for (const [key, entry] of this.loadedChunks.entries()) {
      const [kcx, kcz] = key.split('_').map(Number);
      if (Math.abs(kcx - cx0) > unloadDist || Math.abs(kcz - cz0) > unloadDist) {
        this._unloadChunk(key, entry);
      }
    }

    this._updateChunkShadowDistance(cx0, cz0);
  }

  /**
   * Instantiates at most 1 queued outer chunk per animation frame to prevent frame hitches.
   */
  tickStreamingQueue() {
    while (this._streamingQueue.length > 0) {
      const key = this._streamingQueue.shift();
      this._streamingQueuedSet.delete(key);
      if (this.loadedChunks.has(key) || !this.chunkDataStore.has(key)) continue;
      const [kcx, kcz] = key.split('_').map(Number);
      if (
        Math.abs(kcx - this._lastCenterCx) > this.viewRadiusChunks ||
        Math.abs(kcz - this._lastCenterCz) > this.viewRadiusChunks
      ) {
        continue;
      }
      this._instantiateChunk(key);
      const entry = this.loadedChunks.get(key);
      if (entry) {
        const nearShadow =
          Math.abs(kcx - this._lastCenterCx) <= 1 && Math.abs(kcz - this._lastCenterCz) <= 1;
        if (entry.bMesh) entry.bMesh.castShadow = nearShadow;
        if (entry.shadowMeshes) {
          for (const m of entry.shadowMeshes) {
            m.castShadow = nearShadow;
          }
        }
      }
      return true;
    }
    return false;
  }

  _instantiateChunk(key) {
    if (this.loadedChunks.has(key)) return;
    const data = this.chunkDataStore.get(key);
    if (!data) return;
    const built = this._buildChunkMeshes(key, data);
    const [kcx, kcz] = key.split('_').map(Number);
    const nearShadow =
      Math.abs(kcx - this._lastCenterCx) <= 1 && Math.abs(kcz - this._lastCenterCz) <= 1;
    if (built.bMesh) built.bMesh.castShadow = nearShadow;
    if (built.shadowMeshes) {
      for (const m of built.shadowMeshes) {
        m.castShadow = nearShadow;
      }
    }
    this.rootGroup.add(built.group);
    this.loadedChunks.set(key, built);
    if (this.onChunkLoaded) this.onChunkLoaded(key, data);
  }

  _unloadChunk(key, entry) {
    if (this.onChunkUnloaded) this.onChunkUnloaded(key);
    for (const col of entry.colliders) {
      this._unregisterCollider(col);
    }
    entry.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
    this.rootGroup.remove(entry.group);
    this.loadedChunks.delete(key);
  }

  _buildChunkMeshes(key, data) {
    const group = new THREE.Group();
    group.name = `Chunk_${key}`;
    const colliders = [];
    const shadowMeshes = [];
    let bMesh = null;

    // 1. Merged buildings (walls, true Japanese pitched roofs w/ eaves & soffits, ridge caps, canopies, parapets, rooftop HVAC/tanks)
    const bGeom = this._buildMergedBuildingsGeometry(data.buildings || [], colliders);
    if (bGeom) {
      bMesh = new THREE.Mesh(bGeom, this.materials.buildingMaterial);
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      shadowMeshes.push(bMesh);
      group.add(bMesh);
    }

    // 2. Merged roads, 3D 14cm granite curbs + concrete L-gutters, sidewalks, and tactile yellow braille blocks
    //    Pass chunk key so neighbor chunk roads clip curbs/sidewalks/braille strips cleanly at cross-chunk intersections!
    const { roadGeom, sidewalkGeom, curbGeom, tactileGeom } = this._buildMergedRoadsGeometry(data.roads || [], key);
    if (roadGeom) {
      const rMesh = new THREE.Mesh(roadGeom, this.materials.roadMaterial);
      rMesh.receiveShadow = true;
      group.add(rMesh);
    }
    if (curbGeom) {
      const cMesh = new THREE.Mesh(curbGeom, this.materials.curbMaterial);
      cMesh.castShadow = true;
      cMesh.receiveShadow = true;
      shadowMeshes.push(cMesh);
      group.add(cMesh);
    }
    if (sidewalkGeom) {
      const swMesh = new THREE.Mesh(sidewalkGeom, this.materials.sidewalkMaterial);
      swMesh.receiveShadow = true;
      group.add(swMesh);
    }
    if (tactileGeom) {
      const tMesh = new THREE.Mesh(tactileGeom, this.materials.tactileMaterial);
      tMesh.receiveShadow = true;
      tMesh.userData.skipGtao = true;
      group.add(tMesh);
    }

    // 3. Asphalt Parking Lots (`parking[]`), stall lines, wheel stops, & P tariff boards
    const { parkGeom, parkSignGeom, parkPoleGeom } = this._buildMergedParkingGeometry(data.parking || []);
    if (parkGeom) {
      const pMesh = new THREE.Mesh(parkGeom, this.materials.parkingMaterial);
      pMesh.receiveShadow = true;
      group.add(pMesh);
    }
    if (parkSignGeom) {
      const psMesh = new THREE.Mesh(parkSignGeom, this.materials.parkingSignMaterial);
      psMesh.castShadow = true;
      shadowMeshes.push(psMesh);
      group.add(psMesh);
    }
    if (parkPoleGeom) {
      const ppMesh = new THREE.Mesh(parkPoleGeom, this.materials.metalDetailMaterial);
      ppMesh.castShadow = true;
      shadowMeshes.push(ppMesh);
      group.add(ppMesh);
    }

    // 4. 100% Real Sano City Promotion 3D Storefronts (sano_pois.json) — NO fictional fallback signs
    const heroIds = new Set();
    for (const b of data.buildings || []) {
      if (b.hero) heroIds.add(b.id);
    }
    const chunkPois = this.poisByChunk.get(key) || [];
    const { poiSignGeom, frameMetalGeom, fabricGeom, shopfrontGeom } = this._buildMergedStorefrontsAndSigns(
      data.signs || [],
      chunkPois,
      heroIds,
      key
    );
    if (poiSignGeom && this.poiAtlas) {
      const psMesh = new THREE.Mesh(poiSignGeom, this.poiAtlas.material);
      psMesh.castShadow = true;
      psMesh.receiveShadow = true;
      shadowMeshes.push(psMesh);
      group.add(psMesh);
    }
    if (shopfrontGeom && this.materials.shopfrontMaterial) {
      const sfMesh = new THREE.Mesh(shopfrontGeom, this.materials.shopfrontMaterial);
      sfMesh.receiveShadow = true;
      group.add(sfMesh);
    }
    if (frameMetalGeom) {
      const fmMesh = new THREE.Mesh(frameMetalGeom, this.materials.metalDetailMaterial);
      fmMesh.castShadow = true;
      fmMesh.receiveShadow = true;
      shadowMeshes.push(fmMesh);
      group.add(fmMesh);
    }
    if (fabricGeom) {
      const fbMesh = new THREE.Mesh(fabricGeom, this.materials.fabricSwayMaterial);
      fbMesh.castShadow = true;
      fbMesh.receiveShadow = true;
      fbMesh.userData.skipGtao = true;
      shadowMeshes.push(fbMesh);
      group.add(fbMesh);
    }

    for (const col of colliders) {
      this._registerCollider(col);
    }

    return { group, colliders, bMesh, shadowMeshes };
  }

  _buildMergedBuildingsGeometry(buildings, outColliders) {
    if (!buildings.length) return null;

    const positions = [];
    const normals = [];
    const colors = [];
    const wallUvs = [];
    const metas = [];
    const surfTypes = [];

    const pushVert = (x, y, z, nx, ny, nz, col, u, v, styleId, h, ao, seed, surfType = 0.0) => {
      positions.push(x, y, z);
      normals.push(nx, ny, nz);
      colors.push(col.r, col.g, col.b);
      wallUvs.push(u, v);
      metas.push(styleId, h, ao, seed);
      surfTypes.push(surfType);
    };

    const pushTriAuto = (ax, ay, az, bx, by, bz, cx, cy, cz, dnx, dny, dnz, col, ua, va, ub, vb, uc, vc, styleId, h, aoA, aoB, aoC, seed, surfType) => {
      const e1x = bx - ax;
      const e1y = by - ay;
      const e1z = bz - az;
      const e2x = cx - ax;
      const e2y = cy - ay;
      const e2z = cz - az;
      const gx = e1y * e2z - e1z * e2y;
      const gy = e1z * e2x - e1x * e2z;
      const gz = e1x * e2y - e1y * e2x;
      const dot = gx * dnx + gy * dny + gz * dnz;
      if (dot >= 0) {
        pushVert(ax, ay, az, dnx, dny, dnz, col, ua, va, styleId, h, aoA, seed, surfType);
        pushVert(bx, by, bz, dnx, dny, dnz, col, ub, vb, styleId, h, aoB, seed, surfType);
        pushVert(cx, cy, cz, dnx, dny, dnz, col, uc, vc, styleId, h, aoC, seed, surfType);
      } else {
        pushVert(ax, ay, az, dnx, dny, dnz, col, ua, va, styleId, h, aoA, seed, surfType);
        pushVert(cx, cy, cz, dnx, dny, dnz, col, uc, vc, styleId, h, aoC, seed, surfType);
        pushVert(bx, by, bz, dnx, dny, dnz, col, ub, vb, styleId, h, aoB, seed, surfType);
      }
    };

    const pushQuadAuto = (a, b, c, d, n, col, u0, v0, u1, v1, styleId, h, ao, seed, surfType) => {
      pushTriAuto(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], n[0], n[1], n[2], col, u0, v0, u1, v0, u1, v1, styleId, h, ao, ao, ao, seed, surfType);
      pushTriAuto(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], n[0], n[1], n[2], col, u0, v0, u1, v1, u0, v1, styleId, h, ao, ao, ao, seed, surfType);
    };

    const pushOBBBox = (obb, u0, u1, v0, v1, y0, y1, colTop, colSide, styleId, h, ao, seed, surfType = 4.0, louverSides = false) => {
      const pt = (u, v, y) => [obb.cx + obb.ux * u + obb.vx * v, y, obb.cz + obb.uz * u + obb.vz * v];
      const p000 = pt(u0, v0, y0);
      const p100 = pt(u1, v0, y0);
      const p110 = pt(u1, v1, y0);
      const p010 = pt(u0, v1, y0);
      const p001 = pt(u0, v0, y1);
      const p101 = pt(u1, v0, y1);
      const p111 = pt(u1, v1, y1);
      const p011 = pt(u0, v1, y1);

      const uOff = louverSides ? 100.0 : 0.0;
      const lenU = Math.abs(u1 - u0);
      const lenV = Math.abs(v1 - v0);
      const ht = Math.abs(y1 - y0);

      pushQuadAuto(p001, p101, p111, p011, [0, 1, 0], colTop, 0, 0, lenU, lenV, styleId, h, Math.min(1, ao + 0.08), seed, surfType);
      pushQuadAuto(p000, p100, p101, p001, [-obb.vx, 0, -obb.vz], colSide, uOff, 0, uOff + lenU, ht, styleId, h, ao, seed, surfType);
      pushQuadAuto(p110, p010, p011, p111, [obb.vx, 0, obb.vz], colSide, uOff, 0, uOff + lenU, ht, styleId, h, ao, seed, surfType);
      pushQuadAuto(p100, p110, p111, p101, [obb.ux, 0, obb.uz], colSide, 0, 0, lenV, ht, styleId, h, ao * 0.96, seed, surfType);
      pushQuadAuto(p010, p000, p001, p011, [-obb.ux, 0, -obb.uz], colSide, 0, 0, lenV, ht, styleId, h, ao * 0.96, seed, surfType);
    };

    // Sun direction for subtle baked bounce tinting matching late afternoon WSW lighting
    const sunDirX = -0.748;
    const sunDirZ = 0.664;
    const wallColBot = new THREE.Color();
    const wallColTop = new THREE.Color();
    const soffitCol = new THREE.Color();
    const fasciaCol = new THREE.Color();
    const ridgeCol = new THREE.Color();
    const parapetCol = new THREE.Color();
    const copingCol = new THREE.Color();
    const mechCol = new THREE.Color();
    const mechTopCol = new THREE.Color();
    const acCol = new THREE.Color('#c8cbc9');
    const postCol = new THREE.Color('#343940');

    for (const b of buildings) {
      const pts = b.pts;
      if (!pts || pts.length < 3) continue;

      let maxR = 0;
      let signedArea = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const pn = pts[(i + 1) % pts.length];
        signedArea += p[0] * pn[1] - pn[0] * p[1];
        const d = Math.hypot(p[0] - b.cx, p[1] - b.cz);
        if (d > maxR) maxR = d;
      }
      const absArea = Math.abs(signedArea) * 0.5;

      if (!b.hero) {
        outColliders.push({
          id: b.id,
          cx: b.cx,
          cz: b.cz,
          rBound: maxR + 2.0,
          pts,
        });
      }
      if (b.hero) continue;

      const styleName = b.style || 'residential';
      const styleId = STYLE_ID[styleName] ?? 0;
      const seed = b.seed ?? 0.5;
      const rawRoof = b.roof || (styleName === 'canopy' ? 'canopy' : 'flat');
      const levels = b.levels ?? Math.max(1, Math.round((b.h || 6.0) / 3.3));
      const h = b.h || levels * 3.3;

      // Consume ortho-calibrated roofHex & wallHex directly with subtle weathering shift
      const wallCol = parseColorSafe(b.wallHex, WALL_PALETTES[styleName] || WALL_PALETTES.residential, seed);
      const weather = 0.96 + (seed % 1) * 0.08;
      wallCol.multiplyScalar(weather);

      const roofFallbackKey = ROOF_PALETTES[rawRoof] ? rawRoof : 'flat';
      const roofCol = parseColorSafe(b.roofHex, ROOF_PALETTES[roofFallbackKey], seed + 0.37);
      roofCol.multiplyScalar(0.95 + ((seed * 7.3) % 1) * 0.10);

      const baseY = b.y - 0.35; // Sink 35cm into terrain so buildings never float on slopes
      const topY = b.y + h;
      const aoGround = b.ao ?? 0.74;
      const sunVis = b.sun ?? 0.76;
      const orientSign = signedArea >= 0 ? 1 : -1;

      const isCanopy = (rawRoof === 'canopy' || rawRoof === 'shed') && levels <= 1 && h <= 3.15;
      const isPitchedFamily =
        rawRoof === 'gabled' || rawRoof === 'hipped' || rawRoof === 'pitched' || rawRoof === 'temple';

      // --- CASE A: Thin-profile Carport / Awning Canopy (levels===1, h<=3.15m) ---
      if (isCanopy) {
        const obb = computeBuildingOBB(pts, b.roofYaw);
        const eave = Math.min(0.35, b.eave ?? 0.22);
        const eL = obb.hL + eave;
        const eW = obb.hW + eave;
        const slopeDrop = Math.min(0.32, obb.hW * 0.09);
        const roofThick = 0.12;
        const pt = (u, v, y) => [obb.cx + obb.ux * u + obb.vx * v, y, obb.cz + obb.uz * u + obb.vz * v];

        const p00 = pt(-eL, -eW, topY);
        const p10 = pt(eL, -eW, topY);
        const p11 = pt(eL, eW, topY - slopeDrop);
        const p01 = pt(-eL, eW, topY - slopeDrop);
        const b00 = pt(-eL, -eW, topY - roofThick);
        const b10 = pt(eL, -eW, topY - roofThick);
        const b11 = pt(eL, eW, topY - slopeDrop - roofThick);
        const b01 = pt(-eL, eW, topY - slopeDrop - roofThick);

        const sLen = Math.hypot(eW * 2, slopeDrop);
        const nSlope = [obb.vx * (slopeDrop / sLen), (eW * 2) / sLen, obb.vz * (slopeDrop / sLen)];
        soffitCol.copy(roofCol).multiplyScalar(0.55);
        fasciaCol.copy(roofCol).multiplyScalar(0.75);

        pushQuadAuto(p00, p10, p11, p01, nSlope, roofCol, 0, 0, eL * 2, sLen, styleId, h, 0.94, seed, 2.0);
        pushQuadAuto(b00, b01, b11, b10, [0, -1, 0], soffitCol, 0, 0, eL * 2, sLen, styleId, h, 0.62, seed, 4.0);
        pushQuadAuto(b00, b10, p10, p00, [-obb.vx, 0, -obb.vz], fasciaCol, 0, 0, eL * 2, roofThick, styleId, h, 0.78, seed, 4.0);
        pushQuadAuto(b11, b01, p01, p11, [obb.vx, 0, obb.vz], fasciaCol, 0, 0, eL * 2, roofThick, styleId, h, 0.78, seed, 4.0);
        pushQuadAuto(b10, b11, p11, p10, [obb.ux, 0, obb.uz], fasciaCol, 0, 0, eW * 2, roofThick, styleId, h, 0.74, seed, 4.0);
        pushQuadAuto(b01, b00, p00, p01, [-obb.ux, 0, -obb.uz], fasciaCol, 0, 0, eW * 2, roofThick, styleId, h, 0.74, seed, 4.0);

        // Slim dark steel corner support posts
        const pr = 0.085;
        const postInsetU = Math.max(0.25, obb.hL - 0.16);
        const postInsetV = Math.max(0.25, obb.hW - 0.16);
        for (const su of [-1, 1]) {
          for (const sv of [-1, 1]) {
            const topPost = sv < 0 ? topY - roofThick : topY - slopeDrop - roofThick;
            pushOBBBox(
              obb,
              su * postInsetU - pr,
              su * postInsetU + pr,
              sv * postInsetV - pr,
              sv * postInsetV + pr,
              baseY,
              topPost,
              postCol,
              postCol,
              styleId,
              h,
              0.78,
              seed,
              4.0
            );
          }
        }
        continue;
      }

      // Compute edge normals for wall extrusion & parapets
      let uAccum = 0;
      const edgeNormals = [];
      for (let i = 0; i < pts.length; i++) {
        const p0 = pts[i];
        const p1 = pts[(i + 1) % pts.length];
        const dx = p1[0] - p0[0];
        const dz = p1[1] - p0[1];
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.15) {
          edgeNormals.push([0, 0, 0]);
          continue;
        }
        const nx = (dz / segLen) * orientSign;
        const nz = (-dx / segLen) * orientSign;
        edgeNormals.push([nx, nz, segLen]);

        const sunFace = THREE.MathUtils.clamp((nx * sunDirX + nz * sunDirZ) * 0.5 + 0.5, 0.0, 1.0);
        const sunBoost = sunVis * (0.35 + 0.65 * sunFace);
        const aoBot = THREE.MathUtils.clamp(aoGround * (0.72 + 0.22 * sunVis), 0.24, 0.96);
        // Stronger eave/parapet shadow right below roofs
        const eaveWallAo = isPitchedFamily ? 0.72 : 0.92;
        const aoTop = THREE.MathUtils.clamp((aoGround + 0.20 + 0.14 * sunBoost) * eaveWallAo, 0.36, 1.0);

        const shadeCool = (1.0 - sunVis) * 0.09;
        wallColBot.setRGB(
          THREE.MathUtils.clamp(wallCol.r * (1.0 - shadeCool), 0, 1),
          THREE.MathUtils.clamp(wallCol.g * (1.0 - shadeCool * 0.45), 0, 1),
          THREE.MathUtils.clamp(wallCol.b * (1.0 + shadeCool * 0.45), 0, 1)
        );
        wallColTop.setRGB(
          THREE.MathUtils.clamp(wallCol.r * (1.0 + sunBoost * 0.095), 0, 1),
          THREE.MathUtils.clamp(wallCol.g * (1.0 + sunBoost * 0.04), 0, 1),
          THREE.MathUtils.clamp(wallCol.b * (1.0 - sunBoost * 0.045), 0, 1)
        );

        const u0 = uAccum;
        const u1 = uAccum + segLen;
        uAccum = u1;

        if (orientSign > 0) {
          pushVert(p1[0], baseY, p1[1], nx, 0, nz, wallColBot, u1, 0, styleId, h, aoBot, seed, 0.0);
          pushVert(p0[0], baseY, p0[1], nx, 0, nz, wallColBot, u0, 0, styleId, h, aoBot, seed, 0.0);
          pushVert(p0[0], topY, p0[1], nx, 0, nz, wallColTop, u0, h, styleId, h, aoTop, seed, 0.0);

          pushVert(p1[0], baseY, p1[1], nx, 0, nz, wallColBot, u1, 0, styleId, h, aoBot, seed, 0.0);
          pushVert(p0[0], topY, p0[1], nx, 0, nz, wallColTop, u0, h, styleId, h, aoTop, seed, 0.0);
          pushVert(p1[0], topY, p1[1], nx, 0, nz, wallColTop, u1, h, styleId, h, aoTop, seed, 0.0);
        } else {
          pushVert(p0[0], baseY, p0[1], nx, 0, nz, wallColBot, u0, 0, styleId, h, aoBot, seed, 0.0);
          pushVert(p1[0], baseY, p1[1], nx, 0, nz, wallColBot, u1, 0, styleId, h, aoBot, seed, 0.0);
          pushVert(p1[0], topY, p1[1], nx, 0, nz, wallColTop, u1, h, styleId, h, aoTop, seed, 0.0);

          pushVert(p0[0], baseY, p0[1], nx, 0, nz, wallColBot, u0, 0, styleId, h, aoBot, seed, 0.0);
          pushVert(p1[0], topY, p1[1], nx, 0, nz, wallColTop, u1, h, styleId, h, aoTop, seed, 0.0);
          pushVert(p0[0], topY, p0[1], nx, 0, nz, wallColTop, u0, h, styleId, h, aoTop, seed, 0.0);
        }

        // Authentic Japanese wall-mounted AC outdoor condenser box (室外機) on compact side walls
        if (segLen >= 4.4 && segLen <= 14.0 && styleId <= 1 && ((seed * 13 + i * 0.37) % 1) > 0.62) {
          const midX = (p0[0] + p1[0]) * 0.5 + nx * 0.16;
          const midZ = (p0[1] + p1[1]) * 0.5 + nz * 0.16;
          const acY = b.y + 0.28 + (((seed * 31 + i) % 1) > 0.55 && h > 5.4 ? 3.25 : 0.0);
          const acObb = {
            cx: midX,
            cz: midZ,
            ux: dx / segLen,
            uz: dz / segLen,
            vx: nx,
            vz: nz,
          };
          pushOBBBox(acObb, -0.40, 0.40, -0.15, 0.15, acY, acY + 0.62, acCol, acCol, styleId, h, aoBot, seed, 4.0, true);
        }
      }

      // --- CASE B: True Japanese Pitched Kawara Roofs (Gabled 切妻, Hipped 寄棟, Temple 入母屋) ---
      if (isPitchedFamily) {
        const obb = computeBuildingOBB(pts, b.roofYaw);
        const fillRatio = absArea / obb.obbArea;
        const canUseOBBRoof = pts.length <= 14 && fillRatio >= 0.54;

        let roofKind = rawRoof;
        if (roofKind === 'pitched') {
          roofKind = (seed * 17.3) % 1 < 0.58 ? 'gabled' : 'hipped';
        }
        const isTemple = roofKind === 'temple';
        const eave = b.eave ?? (isTemple ? 0.90 : 0.42 + ((seed * 11.7) % 1) * 0.22);
        const roofH = b.roofH ?? (isTemple ? Math.min(4.2, obb.hW * 0.72) : Math.min(3.15, Math.max(1.35, obb.hW * 0.52)));

        // Darkened soffit underside (0.42x AO) + fascia rim + ridge beam cap (棟瓦)
        soffitCol.copy(wallCol).multiplyScalar(0.42);
        fasciaCol.copy(roofCol).multiplyScalar(0.68);
        ridgeCol.copy(roofCol).multiplyScalar(0.56);

        const roofSurfType = styleId === 2 && !isTemple && (seed * 9.1) % 1 > 0.65 ? 2.0 : 1.0;

        if (canUseOBBRoof) {
          const eL = obb.hL + eave;
          const eW = obb.hW + eave;
          const fasciaThick = isTemple ? 0.24 : 0.16;
          const eaveBotY = topY - 0.10;
          const eaveTopY = eaveBotY + fasciaThick;
          const ridgeY = topY + roofH;
          const pt = (u, v, y) => [obb.cx + obb.ux * u + obb.vx * v, y, obb.cz + obb.uz * u + obb.vz * v];

          const roofBaseAo = THREE.MathUtils.clamp(0.84 + 0.14 * sunVis, 0.72, 0.98);
          const roofPeakAo = THREE.MathUtils.clamp(0.95 + 0.05 * sunVis, 0.88, 1.0);

          // 1. Overhanging darkened eave soffit underside ring (facing DOWN -Y, 0.42x AO!)
          const o00 = pt(-eL, -eW, eaveBotY);
          const o10 = pt(eL, -eW, eaveBotY);
          const o11 = pt(eL, eW, eaveBotY);
          const o01 = pt(-eL, eW, eaveBotY);
          const i00 = pt(-obb.hL, -obb.hW, eaveBotY);
          const i10 = pt(obb.hL, -obb.hW, eaveBotY);
          const i11 = pt(obb.hL, obb.hW, eaveBotY);
          const i01 = pt(-obb.hL, obb.hW, eaveBotY);

          pushQuadAuto(o00, o10, i10, i00, [0, -1, 0], soffitCol, 0, 0, eL * 2, eave, styleId, h, 0.50, seed, 4.0);
          pushQuadAuto(o11, o01, i01, i11, [0, -1, 0], soffitCol, 0, 0, eL * 2, eave, styleId, h, 0.50, seed, 4.0);
          pushQuadAuto(o10, o11, i11, i10, [0, -1, 0], soffitCol, 0, 0, eW * 2, eave, styleId, h, 0.50, seed, 4.0);
          pushQuadAuto(o01, o00, i00, i01, [0, -1, 0], soffitCol, 0, 0, eW * 2, eave, styleId, h, 0.50, seed, 4.0);

          // 2. Outer vertical eave fascia rim (破風 / 鼻隠し)
          const t00 = pt(-eL, -eW, eaveTopY);
          const t10 = pt(eL, -eW, eaveTopY);
          const t11 = pt(eL, eW, eaveTopY);
          const t01 = pt(-eL, eW, eaveTopY);
          pushQuadAuto(o00, o10, t10, t00, [-obb.vx, 0, -obb.vz], fasciaCol, 0, 0, eL * 2, fasciaThick, styleId, h, 0.72, seed, 4.0);
          pushQuadAuto(o11, o01, t01, t11, [obb.vx, 0, obb.vz], fasciaCol, 0, 0, eL * 2, fasciaThick, styleId, h, 0.72, seed, 4.0);
          pushQuadAuto(o10, o11, t11, t10, [obb.ux, 0, obb.uz], fasciaCol, 0, 0, eW * 2, fasciaThick, styleId, h, 0.70, seed, 4.0);
          pushQuadAuto(o01, o00, t00, t01, [-obb.ux, 0, -obb.uz], fasciaCol, 0, 0, eW * 2, fasciaThick, styleId, h, 0.70, seed, 4.0);

          let ridgeHL = eL;

          if (roofKind === 'gabled') {
            // Two pitched slopes descending cleanly from ridge (+/-eL) to eaves
            const rNeg = pt(-eL, 0, ridgeY);
            const rPos = pt(eL, 0, ridgeY);
            const sLen = Math.hypot(eW, ridgeY - eaveTopY);
            const ny = eW / sLen;
            const nv = (ridgeY - eaveTopY) / sLen;

            // +V slope
            pushTriAuto(t01[0], t01[1], t01[2], t11[0], t11[1], t11[2], rPos[0], rPos[1], rPos[2], obb.vx * nv, ny, obb.vz * nv, roofCol, 0, 0, eL * 2, 0, eL * 2, sLen, styleId, h, roofBaseAo, roofBaseAo, roofPeakAo, seed, roofSurfType);
            pushTriAuto(t01[0], t01[1], t01[2], rPos[0], rPos[1], rPos[2], rNeg[0], rNeg[1], rNeg[2], obb.vx * nv, ny, obb.vz * nv, roofCol, 0, 0, eL * 2, sLen, 0, sLen, styleId, h, roofBaseAo, roofPeakAo, roofPeakAo, seed, roofSurfType);
            // -V slope
            pushTriAuto(t10[0], t10[1], t10[2], t00[0], t00[1], t00[2], rNeg[0], rNeg[1], rNeg[2], -obb.vx * nv, ny, -obb.vz * nv, roofCol, 0, 0, eL * 2, 0, eL * 2, sLen, styleId, h, roofBaseAo, roofBaseAo, roofPeakAo, seed, roofSurfType);
            pushTriAuto(t10[0], t10[1], t10[2], rNeg[0], rNeg[1], rNeg[2], rPos[0], rPos[1], rPos[2], -obb.vx * nv, ny, -obb.vz * nv, roofCol, 0, 0, eL * 2, sLen, 0, sLen, styleId, h, roofBaseAo, roofPeakAo, roofPeakAo, seed, roofSurfType);

            // Solid gable wall triangles (妻壁) closing both ends at +/-hL
            const gwP0 = pt(obb.hL, -obb.hW, eaveTopY);
            const gwP1 = pt(obb.hL, obb.hW, eaveTopY);
            const gwPR = pt(obb.hL, 0, ridgeY - 0.08);
            pushTriAuto(gwP0[0], gwP0[1], gwP0[2], gwP1[0], gwP1[1], gwP1[2], gwPR[0], gwPR[1], gwPR[2], obb.ux, 0, obb.uz, wallCol, 0, 0, obb.hW * 2, 0, obb.hW, roofH, styleId, h, 0.72, 0.72, 0.85, seed, 4.0);

            const gwN0 = pt(-obb.hL, obb.hW, eaveTopY);
            const gwN1 = pt(-obb.hL, -obb.hW, eaveTopY);
            const gwNR = pt(-obb.hL, 0, ridgeY - 0.08);
            pushTriAuto(gwN0[0], gwN0[1], gwN0[2], gwN1[0], gwN1[1], gwN1[2], gwNR[0], gwNR[1], gwNR[2], -obb.ux, 0, -obb.uz, wallCol, 0, 0, obb.hW * 2, 0, obb.hW, roofH, styleId, h, 0.72, 0.72, 0.85, seed, 4.0);

            // Gable overhang undersides (closing gap from hL to eL)
            const gU0 = pt(eL, -eW, eaveTopY);
            const gU1 = pt(eL, eW, eaveTopY);
            pushTriAuto(gU0[0], gU0[1], gU0[2], gU1[0], gU1[1], gU1[2], rPos[0], rPos[1], rPos[2], obb.ux, 0, obb.uz, soffitCol, 0, 0, eW * 2, 0, eW, roofH, styleId, h, 0.56, 0.56, 0.64, seed, 4.0);
            const gD0 = pt(-eL, eW, eaveTopY);
            const gD1 = pt(-eL, -eW, eaveTopY);
            pushTriAuto(gD0[0], gD0[1], gD0[2], gD1[0], gD1[1], gD1[2], rNeg[0], rNeg[1], rNeg[2], -obb.ux, 0, -obb.uz, soffitCol, 0, 0, eW * 2, 0, eW, roofH, styleId, h, 0.56, 0.56, 0.64, seed, 4.0);
          } else {
            // Hipped (寄棟) or Temple (swept concave hipped 入母屋 feel)
            ridgeHL = Math.max(0.28, isTemple ? Math.max(0.55, eL - eW * 0.65) : Math.max(0.30, eL - eW * 0.86));
            const rNeg = pt(-ridgeHL, 0, ridgeY);
            const rPos = pt(ridgeHL, 0, ridgeY);

            const hipSLen = Math.hypot(eL - ridgeHL, ridgeY - eaveTopY);
            const hny = (eL - ridgeHL) / hipSLen;
            const hnu = (ridgeY - eaveTopY) / hipSLen;

            if (isTemple) {
              // 2-tier concave swept Japanese temple slope!
              const midY = eaveTopY + (ridgeY - eaveTopY) * 0.34;
              const mL = ridgeHL + (eL - ridgeHL) * 0.52;
              const mW = eW * 0.52;
              const m00 = pt(-mL, -mW, midY);
              const m10 = pt(mL, -mW, midY);
              const m11 = pt(mL, mW, midY);
              const m01 = pt(-mL, mW, midY);

              // Lower flared skirt
              pushQuadAuto(t01, t11, m11, m01, [obb.vx * 0.36, 0.93, obb.vz * 0.36], roofCol, 0, 0, eL * 2, eW * 0.55, styleId, h, roofBaseAo, seed, roofSurfType);
              pushQuadAuto(t10, t00, m00, m10, [-obb.vx * 0.36, 0.93, -obb.vz * 0.36], roofCol, 0, 0, eL * 2, eW * 0.55, styleId, h, roofBaseAo, seed, roofSurfType);
              pushQuadAuto(t11, t10, m10, m11, [obb.ux * 0.36, 0.93, obb.uz * 0.36], roofCol, 0, 0, eW * 2, eW * 0.55, styleId, h, roofBaseAo, seed, roofSurfType);
              pushQuadAuto(t00, t01, m01, m00, [-obb.ux * 0.36, 0.93, -obb.uz * 0.36], roofCol, 0, 0, eW * 2, eW * 0.55, styleId, h, roofBaseAo, seed, roofSurfType);

              // Upper steeper crown
              pushQuadAuto(m01, m11, rPos, rNeg, [obb.vx * 0.65, 0.76, obb.vz * 0.65], roofCol, 0, 0.55, eL * 2, eW * 1.4, styleId, h, roofPeakAo, seed, roofSurfType);
              pushQuadAuto(m10, m00, rNeg, rPos, [-obb.vx * 0.65, 0.76, -obb.vz * 0.65], roofCol, 0, 0.55, eL * 2, eW * 1.4, styleId, h, roofPeakAo, seed, roofSurfType);
              pushTriAuto(m11[0], m11[1], m11[2], m10[0], m10[1], m10[2], rPos[0], rPos[1], rPos[2], obb.ux * 0.65, 0.76, obb.uz * 0.65, roofCol, 0, 0.55, mW * 2, 0.55, mW, eW * 1.4, styleId, h, roofBaseAo, roofBaseAo, roofPeakAo, seed, roofSurfType);
              pushTriAuto(m00[0], m00[1], m00[2], m01[0], m01[1], m01[2], rNeg[0], rNeg[1], rNeg[2], -obb.ux * 0.65, 0.76, -obb.uz * 0.65, roofCol, 0, 0.55, mW * 2, 0.55, mW, eW * 1.4, styleId, h, roofBaseAo, roofBaseAo, roofPeakAo, seed, roofSurfType);
            } else {
              const sLen = Math.hypot(eW, ridgeY - eaveTopY);
              const ny = eW / sLen;
              const nv = (ridgeY - eaveTopY) / sLen;

              pushQuadAuto(t01, t11, rPos, rNeg, [obb.vx * nv, ny, obb.vz * nv], roofCol, 0, 0, eL * 2, sLen, styleId, h, roofBaseAo, seed, roofSurfType);
              pushQuadAuto(t10, t00, rNeg, rPos, [-obb.vx * nv, ny, -obb.vz * nv], roofCol, 0, 0, eL * 2, sLen, styleId, h, roofBaseAo, seed, roofSurfType);
              pushTriAuto(t11[0], t11[1], t11[2], t10[0], t10[1], t10[2], rPos[0], rPos[1], rPos[2], obb.ux * hnu, hny, obb.uz * hnu, roofCol, 0, 0, eW * 2, 0, eW, hipSLen, styleId, h, roofBaseAo, roofBaseAo, roofPeakAo, seed, roofSurfType);
              pushTriAuto(t00[0], t00[1], t00[2], t01[0], t01[1], t01[2], rNeg[0], rNeg[1], rNeg[2], -obb.ux * hnu, hny, -obb.uz * hnu, roofCol, 0, 0, eW * 2, 0, eW, hipSLen, styleId, h, roofBaseAo, roofBaseAo, roofPeakAo, seed, roofSurfType);
            }
          }

          // 3. 3D Ridge Beam Cap (棟瓦: 0.24m wide x 0.22m tall)
          const capOver = roofKind === 'gabled' ? 0.08 : 0.14;
          pushOBBBox(
            obb,
            -ridgeHL - capOver,
            ridgeHL + capOver,
            -0.12,
            0.12,
            ridgeY - 0.06,
            ridgeY + 0.16,
            ridgeCol,
            ridgeCol,
            styleId,
            h,
            0.92,
            seed,
            4.0
          );

          // Decorative gilded/dark onigawara finials on temple roof ridge ends
          if (isTemple) {
            const oniCol = new THREE.Color('#4d4638');
            pushOBBBox(obb, ridgeHL + 0.06, ridgeHL + 0.30, -0.18, 0.18, ridgeY - 0.04, ridgeY + 0.34, oniCol, oniCol, styleId, h, 0.96, seed, 4.0);
            pushOBBBox(obb, -ridgeHL - 0.30, -ridgeHL - 0.06, -0.18, 0.18, ridgeY - 0.04, ridgeY + 0.34, oniCol, oniCol, styleId, h, 0.96, seed, 4.0);
          }
        } else {
          // Complex polygon (>14 verts or L/U courtyard): stepped hipped cap w/ overhanging eaves + soffits
          const eaveOut = Math.min(0.48, eave);
          const eaveBotY = topY - 0.08;
          const eaveTopY = topY + 0.12;
          const capY = topY + Math.min(1.65, Math.max(1.0, maxR * 0.16));

          const outerPts = [];
          const innerCapPts = [];
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const prevN = edgeNormals[(i - 1 + pts.length) % pts.length];
            const currN = edgeNormals[i];
            const ax = prevN[2] >= 0.15 ? prevN[0] : currN[0];
            const az = prevN[2] >= 0.15 ? prevN[1] : currN[1];
            const bx = currN[2] >= 0.15 ? currN[0] : ax;
            const bz = currN[2] >= 0.15 ? currN[1] : az;
            let mx = ax + bx;
            let mz = az + bz;
            const ml = Math.hypot(mx, mz);
            if (ml > 0.2) {
              mx /= ml;
              mz /= ml;
              const sc = Math.min(eaveOut * 1.6, eaveOut / Math.max(0.55, mx * bx + mz * bz));
              outerPts.push([p[0] + mx * sc, p[1] + mz * sc]);
            } else {
              outerPts.push([p[0] + bx * eaveOut, p[1] + bz * eaveOut]);
            }
            // Pull cap contour 32% toward centroid for stepped hipped silhouette
            const dx = b.cx - p[0];
            const dz = b.cz - p[1];
            const dist = Math.hypot(dx, dz) || 1;
            const pull = Math.min(dist * 0.42, 2.2);
            innerCapPts.push([p[0] + (dx / dist) * pull, p[1] + (dz / dist) * pull]);
          }

          for (let i = 0; i < pts.length; i++) {
            const iN = (i + 1) % pts.length;
            const [nx, nz, segLen] = edgeNormals[i];
            if (segLen < 0.2) continue;
            const p0 = pts[i];
            const p1 = pts[iN];
            const o0 = outerPts[i];
            const o1 = outerPts[iN];
            const c0 = innerCapPts[i];
            const c1 = innerCapPts[iN];

            // Underside soffit
            pushQuadAuto([o0[0], eaveBotY, o0[1]], [o1[0], eaveBotY, o1[1]], [p1[0], eaveBotY, p1[1]], [p0[0], eaveBotY, p0[1]], [0, -1, 0], soffitCol, 0, 0, segLen, eaveOut, styleId, h, 0.50, seed, 4.0);
            // Outer fascia rim
            pushQuadAuto([o0[0], eaveBotY, o0[1]], [o1[0], eaveBotY, o1[1]], [o1[0], eaveTopY, o1[1]], [o0[0], eaveTopY, o0[1]], [nx, 0, nz], fasciaCol, 0, 0, segLen, 0.20, styleId, h, 0.72, seed, 4.0);
            // Sloped hipped mansard skirt
            const sN = [nx * 0.52, 0.85, nz * 0.52];
            pushQuadAuto([o0[0], eaveTopY, o0[1]], [o1[0], eaveTopY, o1[1]], [c1[0], capY, c1[1]], [c0[0], capY, c0[1]], sN, roofCol, 0, 0, segLen, 2.2, styleId, h, 0.88, seed, roofSurfType);
          }

          // Top flat crown cap inside stepped hipped skirt
          const contour = innerCapPts.map((p) => new THREE.Vector2(p[0], p[1]));
          const tris = THREE.ShapeUtils.triangulateShape(contour, []);
          for (const [ia, ib, ic] of tris) {
            const pa = innerCapPts[ia];
            const pb = innerCapPts[ib];
            const pc = innerCapPts[ic];
            pushTriAuto(pa[0], capY, pa[1], pb[0], capY, pb[1], pc[0], capY, pc[1], 0, 1, 0, roofCol, pa[0] * 0.25, pa[1] * 0.25, pb[0] * 0.25, pb[1] * 0.25, pc[0] * 0.25, pc[1] * 0.25, styleId, h, 0.90, 0.90, 0.90, seed, 3.0);
          }
        }
        continue;
      }

      // --- CASE C: Flat Commercial/Civic Roof + Concrete Parapets + 3D Rooftop Mechanicals ---
      const flatAo = THREE.MathUtils.clamp(0.86 + 0.14 * sunVis, 0.78, 1.0);
      const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      for (const [ia, ib, ic] of tris) {
        const pa = pts[ia];
        const pb = pts[ib];
        const pc = pts[ic];
        pushTriAuto(
          pa[0],
          topY,
          pa[1],
          pb[0],
          topY,
          pb[1],
          pc[0],
          topY,
          pc[1],
          0,
          1,
          0,
          roofCol,
          pa[0] * 0.25,
          pa[1] * 0.25,
          pb[0] * 0.25,
          pb[1] * 0.25,
          pc[0] * 0.25,
          pc[1] * 0.25,
          styleId,
          h,
          flatAo,
          flatAo,
          flatAo,
          seed,
          3.0
        );
      }

      // Concrete perimeter parapet (0.45m tall, 0.24m thick coping)
      if ((absArea >= 45 || styleId >= 2) && h >= 4.0 && pts.length <= 24) {
        const parapetH = Math.min(0.68, Math.max(0.45, h * 0.042));
        const parapetY = topY + parapetH;
        const lipW = 0.24;
        parapetCol.copy(wallCol).multiplyScalar(0.84);
        copingCol.copy(roofCol).multiplyScalar(0.76);
        const pAoTop = THREE.MathUtils.clamp(aoGround + 0.22 + 0.12 * sunVis, 0.58, 1.0);

        const innerPts = [];
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const prevN = edgeNormals[(i - 1 + pts.length) % pts.length];
          const currN = edgeNormals[i];
          const ax = prevN[2] >= 0.15 ? prevN[0] : currN[0];
          const az = prevN[2] >= 0.15 ? prevN[1] : currN[1];
          const bx = currN[2] >= 0.15 ? currN[0] : ax;
          const bz = currN[2] >= 0.15 ? currN[1] : az;
          let mx = -(ax + bx);
          let mz = -(az + bz);
          const ml = Math.hypot(mx, mz);
          if (ml > 0.2) {
            mx /= ml;
            mz /= ml;
            const scale = Math.min(lipW * 1.8, lipW / Math.max(0.5, -(mx * bx + mz * bz)));
            innerPts.push([p[0] + mx * scale, p[1] + mz * scale]);
          } else {
            innerPts.push([p[0] - bx * lipW, p[1] - bz * lipW]);
          }
        }

        for (let i = 0; i < pts.length; i++) {
          const [nx, nz, segLen] = edgeNormals[i];
          if (segLen < 0.75) continue;
          const iNext = (i + 1) % pts.length;
          const p0 = pts[i];
          const p1 = pts[iNext];
          const ip0 = innerPts[i];
          const ip1 = innerPts[iNext];

          pushQuadAuto([p0[0], topY, p0[1]], [p1[0], topY, p1[1]], [p1[0], parapetY, p1[1]], [p0[0], parapetY, p0[1]], [nx, 0, nz], parapetCol, 0, 0, segLen, parapetH, styleId, h, pAoTop, seed, 4.0);
          pushQuadAuto([p0[0], parapetY, p0[1]], [p1[0], parapetY, p1[1]], [ip1[0], parapetY, ip1[1]], [ip0[0], parapetY, ip0[1]], [0, 1, 0], copingCol, 0, 0, segLen, lipW, styleId, h, 0.94, seed, 4.0);
          pushQuadAuto([ip1[0], topY, ip1[1]], [ip0[0], topY, ip0[1]], [ip0[0], parapetY, ip0[1]], [ip1[0], parapetY, ip1[1]], [-nx, 0, -nz], parapetCol, 0, 0, segLen, parapetH, styleId, h, 0.72, seed, 4.0);
        }
      }

      // 3D Merged Rooftop Mechanicals (elevator penthouses 塔屋, grey louvered HVAC chillers, FRP water tanks)
      if (absArea >= 45 && h >= 5.2) {
        const obb = computeBuildingOBB(pts, b.roofYaw);
        const rtProps = Array.isArray(b.rtProps) && b.rtProps.length
          ? b.rtProps
          : this._synthesizeRooftopProps(obb, absArea, h, seed);

        for (const prop of rtProps) {
          const px = b.cx + (prop.ox || 0);
          const pz = b.cz + (prop.oz || 0);
          if (!pointInPoly2D(px, pz, pts) || distToPolyEdge2D(px, pz, pts) < 0.85) continue;

          const pObb = {
            cx: px,
            cz: pz,
            ux: obb.ux,
            uz: obb.uz,
            vx: obb.vx,
            vz: obb.vz,
          };

          if (prop.t === 'penthouse') {
            const hw = (prop.w || 2.8) * 0.5;
            const hd = (prop.d || 2.4) * 0.5;
            const ph = prop.h || 2.55;
            mechCol.copy(wallCol).multiplyScalar(0.90);
            mechTopCol.copy(roofCol).multiplyScalar(0.84);
            pushOBBBox(pObb, -hw, hw, -hd, hd, topY, topY + ph, mechTopCol, mechCol, styleId, h, 0.88, seed, 4.0);
            pushOBBBox(pObb, -hw - 0.12, hw + 0.12, -hd - 0.12, hd + 0.12, topY + ph, topY + ph + 0.14, copingCol, copingCol, styleId, h, 0.94, seed, 4.0);
          } else if (prop.t === 'hvac') {
            const hw = (prop.w || 1.6) * 0.5;
            const hd = (prop.d || 1.1) * 0.5;
            const hh = prop.h || 0.95;
            mechCol.set('#8f98a2');
            mechTopCol.set('#737c86');
            pushOBBBox(pObb, -hw, hw, -hd, hd, topY + 0.08, topY + 0.08 + hh, mechTopCol, mechCol, styleId, h, 0.84, seed, 4.0, true);
          } else if (prop.t === 'tank') {
            const r = prop.r || 0.78;
            const th = prop.h || 1.65;
            const baseTankY = topY + 0.45;
            mechCol.set('#d8d4c8'); // Classic pale ivory-beige Japanese FRP rooftop tank
            mechTopCol.set('#c4c0b4');
            // Support legs frame
            pushOBBBox(pObb, -r * 0.75, r * 0.75, -r * 0.75, r * 0.75, topY, baseTankY, postCol, postCol, styleId, h, 0.70, seed, 4.0);
            // 8-sided cylindrical water tank
            const segs = 8;
            for (let k = 0; k < segs; k++) {
              const a0 = (k / segs) * Math.PI * 2;
              const a1 = ((k + 1) / segs) * Math.PI * 2;
              const x0 = px + Math.cos(a0) * r;
              const z0 = pz + Math.sin(a0) * r;
              const x1 = px + Math.cos(a1) * r;
              const z1 = pz + Math.sin(a1) * r;
              const am = (a0 + a1) * 0.5;
              pushQuadAuto([x0, baseTankY, z0], [x1, baseTankY, z1], [x1, baseTankY + th, z1], [x0, baseTankY + th, z0], [Math.cos(am), 0, Math.sin(am)], mechCol, 0, 0, 0.6, th, styleId, h, 0.90, seed, 4.0);
              pushTriAuto(px, baseTankY + th + 0.14, pz, x0, baseTankY + th, z0, x1, baseTankY + th, z1, 0, 1, 0, mechTopCol, 0, 0, 1, 0, 1, 1, styleId, h, 0.95, 0.95, 0.95, seed, 4.0);
            }
          }
        }
      }
    }

    if (!positions.length) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.setAttribute('aWallUv', new THREE.Float32BufferAttribute(wallUvs, 2));
    geom.setAttribute('aBldgMeta', new THREE.Float32BufferAttribute(metas, 4));
    geom.setAttribute('aSurfType', new THREE.Float32BufferAttribute(surfTypes, 1));
    return geom;
  }

  _synthesizeRooftopProps(obb, area, h, seed) {
    const props = [];
    if (area >= 85 && h >= 8.5) {
      props.push({
        t: 'penthouse',
        ox: (obb.ux * (obb.hL * 0.36) + obb.vx * (obb.hW * 0.25)) * (seed > 0.5 ? 1 : -1),
        oz: (obb.uz * (obb.hL * 0.36) + obb.vz * (obb.hW * 0.25)) * (seed > 0.5 ? 1 : -1),
        w: Math.min(3.4, obb.hL * 0.6),
        d: Math.min(2.8, obb.hW * 0.6),
        h: 2.35 + (seed % 1) * 0.7,
      });
    }
    const hvacCount = area >= 120 ? 2 : 1;
    for (let i = 0; i < hvacCount; i++) {
      const sgn = i === 0 ? -1 : 1;
      props.push({
        t: 'hvac',
        ox: obb.ux * (sgn * obb.hL * 0.28) - obb.vx * (obb.hW * 0.28),
        oz: obb.uz * (sgn * obb.hL * 0.28) - obb.vz * (obb.hW * 0.28),
        w: 1.55,
        d: 1.05,
        h: 0.92,
      });
    }
    if (area >= 130 && h >= 10.0 && ((seed * 19.1) % 1) > 0.38) {
      props.push({
        t: 'tank',
        ox: -obb.ux * (obb.hL * 0.35) + obb.vx * (obb.hW * 0.32),
        oz: -obb.uz * (obb.hL * 0.35) + obb.vz * (obb.hW * 0.32),
        r: 0.76,
        h: 1.55,
      });
    }
    return props;
  }

  _buildMergedRoadsGeometry(roads, chunkKey = null) {
    if (!roads.length) return { roadGeom: null, sidewalkGeom: null, curbGeom: null, tactileGeom: null };

    // Collect road polyline segments from this chunk + neighboring chunks (within 25m margin)
    // so cross-chunk T-junctions & crossings (like z=28 佐野駅入口) clip curbs/sidewalks cleanly!
    let chunkMinX = Infinity;
    let chunkMaxX = -Infinity;
    let chunkMinZ = Infinity;
    let chunkMaxZ = -Infinity;
    for (const r of roads) {
      const pts = r.pts;
      if (!pts || pts.length < 2) continue;
      for (const p of pts) {
        if (p[0] < chunkMinX) chunkMinX = p[0];
        if (p[0] > chunkMaxX) chunkMaxX = p[0];
        if (p[1] < chunkMinZ) chunkMinZ = p[1];
        if (p[1] > chunkMaxZ) chunkMaxZ = p[1];
      }
    }
    const padX0 = chunkMinX - 28.0;
    const padX1 = chunkMaxX + 28.0;
    const padZ0 = chunkMinZ - 28.0;
    const padZ1 = chunkMaxZ + 28.0;

    const allNeighborRoads = [...roads];
    if (chunkKey && this.chunkDataStore) {
      const parts = chunkKey.split('_');
      const cx0 = Number(parts[0]);
      const cz0 = Number(parts[1]);
      if (Number.isFinite(cx0) && Number.isFinite(cz0)) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nData = this.chunkDataStore.get(`${cx0 + dx}_${cz0 + dz}`);
            if (nData && nData.roads && nData.roads.length) {
              for (const nr of nData.roads) {
                allNeighborRoads.push(nr);
              }
            }
          }
        }
      }
    }

    const otherSegs = [];
    for (const nr of allNeighborRoads) {
      const pts = nr.pts;
      if (!pts || pts.length < 2) continue;
      const nFullW = nr.width || 5.0;
      const nHasSw = nr.hasSidewalk ?? (nFullW >= 8.2);
      const nSwW = nHasSw ? (nr.swWidth || (nFullW >= 11.5 ? 2.35 : 1.85)) : 0.0;
      const nHalfRoad = Math.max(1.5, (nFullW - nSwW * 2) * 0.5);
      const lastSegIdx = pts.length - 2;
      for (let i = 0; i <= lastSegIdx; i++) {
        const ax = pts[i][0];
        const az = pts[i][1];
        const bx = pts[i + 1][0];
        const bz = pts[i + 1][1];
        const minX = Math.min(ax, bx) - nHalfRoad - 1.2;
        const maxX = Math.max(ax, bx) + nHalfRoad + 1.2;
        const minZ = Math.min(az, bz) - nHalfRoad - 1.2;
        const maxZ = Math.max(az, bz) + nHalfRoad + 1.2;
        const lMinX = Math.min(ax, bx) - nHalfRoad - 6.5;
        const lMaxX = Math.max(ax, bx) + nHalfRoad + 6.5;
        const lMinZ = Math.min(az, bz) - nHalfRoad - 6.5;
        const lMaxZ = Math.max(az, bz) + nHalfRoad + 6.5;
        if (lMaxX < padX0 || lMinX > padX1 || lMaxZ < padZ0 || lMinZ > padZ1) continue;
        const sdx = bx - ax;
        const sdz = bz - az;
        const sl = Math.hypot(sdx, sdz);
        if (sl < 0.05) continue;
        otherSegs.push({
          roadObj: nr,
          ax,
          az,
          bx,
          bz,
          dx: sdx / sl,
          dz: sdz / sl,
          halfRoad: nHalfRoad,
          isEndpoint: i === 0 || i === lastSegIdx,
          minX,
          maxX,
          minZ,
          maxZ,
          lMinX,
          lMaxX,
          lMinZ,
          lMaxZ,
        });
      }
    }

    const COS_18 = Math.cos((18 * Math.PI) / 180); // ~0.9511
    const COS_10 = Math.cos((10 * Math.PI) / 180); // ~0.9848
    const isCurbInsideOtherRoad = (px, pz, rtx, rtz, selfRoad) => {
      for (let k = 0; k < otherSegs.length; k++) {
        const seg = otherSegs[k];
        if (seg.roadObj === selfRoad) continue;
        if (px < seg.minX || px > seg.maxX || pz < seg.minZ || pz > seg.maxZ) continue;
        const absDot = Math.abs(rtx * seg.dx + rtz * seg.dz);
        // Only test intersecting directions (> 18°), or endpoint T-junctions / deep carriageway crossings (> 10°)
        if (absDot >= COS_18) {
          if (absDot >= COS_10 || !seg.isEndpoint) continue;
        }
        const cp = closestPointOnSegment2D(px, pz, seg.ax, seg.az, seg.bx, seg.bz);
        const clipR = absDot < COS_18 ? seg.halfRoad + 0.55 : seg.halfRoad * 0.85;
        if (cp.distSq <= clipR * clipR) {
          return true;
        }
      }
      return false;
    };

    // Mask longitudinal markings (centerline, lane dividers, shoulder lines) cleanly inside intersections & behind stop lines
    const computeLineMask = (px, pz, rtx, rtz, selfRoad) => {
      let minMask = 1.0;
      for (let k = 0; k < otherSegs.length; k++) {
        const seg = otherSegs[k];
        if (seg.roadObj === selfRoad) continue;
        if (px < seg.lMinX || px > seg.lMaxX || pz < seg.lMinZ || pz > seg.lMaxZ) continue;
        const absDot = Math.abs(rtx * seg.dx + rtz * seg.dz);
        if (absDot >= COS_18) continue;
        const cp = closestPointOnSegment2D(px, pz, seg.ax, seg.az, seg.bx, seg.bz);
        const clearDist = seg.halfRoad + 5.2;
        const fullDist = seg.halfRoad + 6.2;
        if (cp.distSq <= clearDist * clearDist) {
          return 0.0;
        }
        if (cp.distSq < fullDist * fullDist) {
          const d = Math.sqrt(cp.distSq);
          const m = d - clearDist;
          if (m < minMask) minMask = m;
        }
      }
      return minMask;
    };

    const rPos = [];
    const rNorm = [];
    const rUv = [];
    const rMeta = [];

    const swPos = [];
    const swNorm = [];
    const swUv = [];
    const swCol = [];

    const cPos = [];
    const cNorm = [];
    const cUv = [];
    const cCol = [];

    const tPos = [];
    const tNorm = [];
    const tUv = [];

    const pushRoadTri = (p0, p1, p2, uv0, uv1, uv2, lanes, centerType, roadW, metaW0, metaW1, metaW2) => {
      const crossY = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
      if (crossY >= 0) {
        rPos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
        rUv.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
        rMeta.push(lanes, centerType, roadW, metaW0, lanes, centerType, roadW, metaW1, lanes, centerType, roadW, metaW2);
      } else {
        rPos.push(p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p1[0], p1[1], p1[2]);
        rUv.push(uv0[0], uv0[1], uv2[0], uv2[1], uv1[0], uv1[1]);
        rMeta.push(lanes, centerType, roadW, metaW0, lanes, centerType, roadW, metaW2, lanes, centerType, roadW, metaW1);
      }
      for (let k = 0; k < 3; k++) {
        rNorm.push(0, 1, 0);
      }
    };

    const pushRoadQuad = (rx0, y0, rz0, lx0, lx1, y1, lz0, lz1, rx1, rz1, v0, v1, lanes, centerType, roadW, metaW0, metaW1) => {
      const pR0 = [rx0, y0, rz0];
      const pR1 = [rx1, y1, rz1];
      const pL0 = [lx0, y0, lz0];
      const pL1 = [lx1, y1, lz1];
      const uvR0 = [0, v0];
      const uvR1 = [0, v1];
      const uvL0 = [1, v0];
      const uvL1 = [1, v1];
      // Guarantee CCW +Y winding per triangle while preserving u: 0 (r) -> 1 (l), v: v0 -> v1, and per-end lineMask
      pushRoadTri(pR0, pR1, pL0, uvR0, uvR1, uvL0, lanes, centerType, roadW, metaW0, metaW1, metaW0);
      pushRoadTri(pL0, pR1, pL1, uvL0, uvR1, uvL1, lanes, centerType, roadW, metaW0, metaW1, metaW1);
    };

    const pushUpTri = (pos, norm, uv, colArr, p0, p1, p2, uv0, uv1, uv2, c0, c1, c2) => {
      const crossY = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
      if (crossY >= 0) {
        pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
        uv.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
        if (colArr && c0 && c1 && c2) {
          colArr.push(c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, c2.r, c2.g, c2.b);
        }
      } else {
        pos.push(p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p1[0], p1[1], p1[2]);
        uv.push(uv0[0], uv0[1], uv2[0], uv2[1], uv1[0], uv1[1]);
        if (colArr && c0 && c1 && c2) {
          colArr.push(c0.r, c0.g, c0.b, c2.r, c2.g, c2.b, c1.r, c1.g, c1.b);
        }
      }
      norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    };

    const pushUpQuadGrad = (pos, norm, uv, colArr, a, b, c, d, u0, v0, u1, v1, colU0, colU1) => {
      const uvA = [u0, v0];
      const uvB = [u1, v0];
      const uvC = [u1, v1];
      const uvD = [u0, v1];
      // Guarantee CCW +Y winding per triangle while preserving exact (u, v) and vertex AO colors
      pushUpTri(pos, norm, uv, colArr, a, d, b, uvA, uvD, uvB, colU0, colU0, colU1);
      pushUpTri(pos, norm, uv, colArr, b, d, c, uvB, uvD, uvC, colU1, colU0, colU1);
    };

    const pushUpQuad = (pos, norm, uv, colArr, a, b, c, d, u0, v0, u1, v1, col) => {
      pushUpQuadGrad(pos, norm, uv, colArr, a, b, c, d, u0, v0, u1, v1, col, col);
    };

    const pushCurbFace = (aBot, bBot, bTop, aTop, nx, nz, u0, u1, botCol, topCol) => {
      const e1x = bBot[0] - aBot[0];
      const e1y = bBot[1] - aBot[1];
      const e1z = bBot[2] - aBot[2];
      const e2x = bTop[0] - aBot[0];
      const e2y = bTop[1] - aBot[1];
      const e2z = bTop[2] - aBot[2];
      const dot = (e1y * e2z - e1z * e2y) * nx + (e1x * e2y - e1y * e2x) * nz;
      if (dot >= 0) {
        cPos.push(...aBot, ...bBot, ...bTop, ...aBot, ...bTop, ...aTop);
        cCol.push(botCol.r, botCol.g, botCol.b, botCol.r, botCol.g, botCol.b, topCol.r, topCol.g, topCol.b);
        cCol.push(botCol.r, botCol.g, botCol.b, topCol.r, topCol.g, topCol.b, topCol.r, topCol.g, topCol.b);
        cUv.push(u0, 0, u1, 0, u1, 0.14, u0, 0, u1, 0.14, u0, 0.14);
      } else {
        cPos.push(...aBot, ...bTop, ...bBot, ...aBot, ...aTop, ...bTop);
        cCol.push(botCol.r, botCol.g, botCol.b, topCol.r, topCol.g, topCol.b, botCol.r, botCol.g, botCol.b);
        cCol.push(botCol.r, botCol.g, botCol.b, topCol.r, topCol.g, topCol.b, topCol.r, topCol.g, topCol.b);
        cUv.push(u0, 0, u1, 0.14, u1, 0, u0, 0, u0, 0.14, u1, 0.14);
      }
      for (let k = 0; k < 6; k++) cNorm.push(nx, 0, nz);
    };

    const ekimaePaverCol = new THREE.Color('#d2c9bc'); // Warm beige-grey Ekimae granite pavers
    const stdPaverCol = new THREE.Color('#bcbec4');    // Standard Japanese urban concrete/granite sidewalk
    const ekimaeWallAoCol = new THREE.Color('#978f84');
    const stdWallAoCol = new THREE.Color('#868990');
    const gutterCol = new THREE.Color('#74787f');      // Concrete L-gutter apron (L型側溝)
    const gutterEdgeCol = new THREE.Color('#35383e');  // Crisp dark crease where L-gutter meets curb face
    const curbBotCol = new THREE.Color('#2c2f35');     // Deep gutter contact AO at base of 14cm curb
    const curbTopCol = new THREE.Color('#aeb2b8');     // Crisp beveled granite curbstone top
    const curbFaceTopCol = new THREE.Color('#a0a4ab');

    for (const r of roads) {
      const pts = r.pts;
      if (!pts || pts.length < 2) continue;
      const fullW = r.width || 5.0;
      const lanes = r.lanes ?? (fullW >= 11.5 ? 4 : fullW >= 5.8 ? 2 : 1);
      const hasSidewalk = r.hasSidewalk ?? (fullW >= 8.2);
      const swW = hasSidewalk ? (r.swWidth || (fullW >= 11.5 ? 2.35 : 1.85)) : 0.0;
      const halfRoad = Math.max(1.5, (fullW - swW * 2) * 0.5);
      const roadW = halfRoad * 2;

      let centerType = 1; // white dashed default for 2-lane
      const cLine = r.centerLine;
      if (lanes >= 4 || fullW >= 11.5) centerType = 3;
      else if (cLine === 'none' || lanes === 1 || fullW < 5.8) centerType = 0;
      else if (cLine === 'yellow_solid' || (!cLine && r.cat === '都道府県道' && fullW >= 9.0)) centerType = 2;

      const yBias = 0.025 + Math.min(0.038, fullW * 0.002);
      const isEkimae = isWarmEkimaeRoad(r.name);
      const swTint = isEkimae ? ekimaePaverCol : stdPaverCol;
      const swWallAo = isEkimae ? ekimaeWallAoCol : stdWallAoCol;

      // Subdivide segments into ~2.5m sub-steps for crisp intersection curb clipping & slope hugging
      const subPts = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const dist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const steps = Math.max(1, Math.ceil(dist / 2.5));
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          subPts.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
        }
      }

      const miters = [];
      for (let i = 0; i < subPts.length; i++) {
        const pPrev = subPts[Math.max(0, i - 1)];
        const pNext = subPts[Math.min(subPts.length - 1, i + 1)];
        let tx = pNext[0] - pPrev[0];
        let tz = pNext[1] - pPrev[1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        miters.push([-tz, tx]);
      }

      // Track per-side curb emission state to seal clipped curb ends at intersections & road terminals
      const prevEmitted = [false, false];
      const prevEndCap = [null, null];

      let vDist = 0;
      for (let i = 0; i < subPts.length - 1; i++) {
        const p0 = subPts[i];
        const p1 = subPts[i + 1];
        const m0 = miters[i];
        const m1 = miters[i + 1];
        const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        if (segLen < 0.05) continue;
        const rtx = (p1[0] - p0[0]) / segLen;
        const rtz = (p1[1] - p0[1]) / segLen;

        const y0 = this.terrain.getHeightAt(p0[0], p0[1]) + yBias;
        const y1 = this.terrain.getHeightAt(p1[0], p1[1]) + yBias;

        const off = (p, m, d) => [p[0] + m[0] * d, p[1] + m[1] * d];
        const l0 = off(p0, m0, halfRoad);
        const r0 = off(p0, m0, -halfRoad);
        const l1 = off(p1, m1, halfRoad);
        const r1 = off(p1, m1, -halfRoad);

        const v0 = vDist;
        const v1 = vDist + segLen;
        vDist = v1;

        const hasSwNum = hasSidewalk ? 1.0 : 0.0;
        const lineMask0 = computeLineMask(p0[0], p0[1], rtx, rtz, r);
        const lineMask1 = computeLineMask(p1[0], p1[1], rtx, rtz, r);
        const metaW0 = hasSwNum * 2.0 + lineMask0;
        const metaW1 = hasSwNum * 2.0 + lineMask1;
        pushRoadQuad(r0[0], y0, r0[1], l0[0], l1[0], y1, l0[1], l1[1], r1[0], r1[1], v0, v1, lanes, centerType, roadW, metaW0, metaW1);

        if (hasSidewalk) {
          const curbH = 0.14;
          const curbTopW = 0.18;
          const gutterW = 0.42;
          const swY0 = y0 + curbH;
          const swY1 = y1 + curbH;

          // Build symmetric left (+1) and right (-1) 3D curb + L-gutter + granite paver deck + tactile strip
          for (let sIdx = 0; sIdx < 2; sIdx++) {
            const side = sIdx === 0 ? 1 : -1;
            const cEdge0 = off(p0, m0, side * halfRoad);
            const cEdge1 = off(p1, m1, side * halfRoad);
            const cmx = 0.5 * (cEdge0[0] + cEdge1[0]);
            const cmz = 0.5 * (cEdge0[1] + cEdge1[1]);

            // Clip curbs, L-gutters, sidewalks & yellow braille strips cleanly at intersecting carriageways!
            const isClipped = isCurbInsideOtherRoad(cmx, cmz, rtx, rtz, r);
            if (isClipped) {
              // Seal the terminating curb end of the previously emitted sub-step
              if (prevEmitted[sIdx] && prevEndCap[sIdx]) {
                const cap = prevEndCap[sIdx];
                pushCurbFace(
                  [cap.cEdge[0], cap.y, cap.cEdge[1]],
                  [cap.cIn[0], cap.y, cap.cIn[1]],
                  [cap.cIn[0], cap.swY + 0.003, cap.cIn[1]],
                  [cap.cEdge[0], cap.swY + 0.003, cap.cEdge[1]],
                  cap.rtx,
                  cap.rtz,
                  0,
                  curbTopW,
                  curbBotCol,
                  curbFaceTopCol
                );
              }
              prevEmitted[sIdx] = false;
              prevEndCap[sIdx] = null;
              continue;
            }

            const gIn0 = off(p0, m0, side * Math.max(0.6, halfRoad - gutterW));
            const gIn1 = off(p1, m1, side * Math.max(0.6, halfRoad - gutterW));
            const cIn0 = off(p0, m0, side * (halfRoad + curbTopW));
            const cIn1 = off(p1, m1, side * (halfRoad + curbTopW));
            const sOut0 = off(p0, m0, side * (halfRoad + swW));
            const sOut1 = off(p1, m1, side * (halfRoad + swW));

            // Seal the starting curb end when entering from road start or after a clipped intersection opening
            if (!prevEmitted[sIdx]) {
              pushCurbFace(
                [cEdge0[0], y0, cEdge0[1]],
                [cIn0[0], y0, cIn0[1]],
                [cIn0[0], swY0 + 0.003, cIn0[1]],
                [cEdge0[0], swY0 + 0.003, cEdge0[1]],
                -rtx,
                -rtz,
                0,
                curbTopW,
                curbBotCol,
                curbFaceTopCol
              );
            }
            prevEmitted[sIdx] = true;
            prevEndCap[sIdx] = { cEdge: cEdge1, cIn: cIn1, y: y1, swY: swY1, rtx, rtz };

            // 1. Concrete L-gutter apron (L型側溝) tucked at carriageway edge (+1.4cm) with dark curb contact crease
            if (side > 0) {
              pushUpQuadGrad(cPos, cNorm, cUv, cCol, [gIn0[0], y0 + 0.014, gIn0[1]], [cEdge0[0], y0 + 0.014, cEdge0[1]], [cEdge1[0], y1 + 0.014, cEdge1[1]], [gIn1[0], y1 + 0.014, gIn1[1]], 0, v0, 1, v1, gutterCol, gutterEdgeCol);
            } else {
              pushUpQuadGrad(cPos, cNorm, cUv, cCol, [cEdge0[0], y0 + 0.014, cEdge0[1]], [gIn0[0], y0 + 0.014, gIn0[1]], [gIn1[0], y1 + 0.014, gIn1[1]], [cEdge1[0], y1 + 0.014, cEdge1[1]], 0, v0, 1, v1, gutterEdgeCol, gutterCol);
            }

            // 2. Vertical 14cm granite curb face (縁石) facing toward carriageway center
            const fnx = -(m0[0] + m1[0]) * 0.5 * side;
            const fnz = -(m0[1] + m1[1]) * 0.5 * side;
            const fl = Math.hypot(fnx, fnz) || 1;
            pushCurbFace(
              [cEdge0[0], y0, cEdge0[1]],
              [cEdge1[0], y1, cEdge1[1]],
              [cEdge1[0], swY1, cEdge1[1]],
              [cEdge0[0], swY0, cEdge0[1]],
              fnx / fl,
              fnz / fl,
              v0,
              v1,
              curbBotCol,
              curbFaceTopCol
            );

            // 3. Beveled 0.18m granite curbstone top
            if (side > 0) {
              pushUpQuad(cPos, cNorm, cUv, cCol, [cEdge0[0], swY0 + 0.003, cEdge0[1]], [cIn0[0], swY0 + 0.003, cIn0[1]], [cIn1[0], swY1 + 0.003, cIn1[1]], [cEdge1[0], swY1 + 0.003, cEdge1[1]], 0, v0, 1, v1, curbTopCol);
            } else {
              pushUpQuad(cPos, cNorm, cUv, cCol, [cIn0[0], swY0 + 0.003, cIn0[1]], [cEdge0[0], swY0 + 0.003, cEdge0[1]], [cEdge1[0], swY1 + 0.003, cEdge1[1]], [cIn1[0], swY1 + 0.003, cIn1[1]], 0, v0, 1, v1, curbTopCol);
            }

            // 4. Main granite interlocking paver sidewalk deck (subtle building-edge AO at sOut)
            if (side > 0) {
              pushUpQuadGrad(swPos, swNorm, swUv, swCol, [cIn0[0], swY0, cIn0[1]], [sOut0[0], swY0, sOut0[1]], [sOut1[0], swY1, sOut1[1]], [cIn1[0], swY1, cIn1[1]], 0, v0 * 0.2, 1, v1 * 0.2, swTint, swWallAo);
            } else {
              pushUpQuadGrad(swPos, swNorm, swUv, swCol, [sOut0[0], swY0, sOut0[1]], [cIn0[0], swY0, cIn0[1]], [cIn1[0], swY1, cIn1[1]], [sOut1[0], swY1, sOut1[1]], 0, v0 * 0.2, 1, v1 * 0.2, swWallAo, swTint);
            }

            // 5. Vivid tactile yellow braille block guidance strip (点字ブロック, 0.38m wide at swY + 0.014m)
            if (swW >= 1.15) {
              const tacW = 0.38;
              const tacInset = Math.max(0.42, Math.min(0.68, swW - 0.58));
              const tA0 = off(p0, m0, side * (halfRoad + tacInset));
              const tB0 = off(p0, m0, side * (halfRoad + tacInset + tacW));
              const tA1 = off(p1, m1, side * (halfRoad + tacInset));
              const tB1 = off(p1, m1, side * (halfRoad + tacInset + tacW));
              const tv0 = v0 / tacW;
              const tv1 = v1 / tacW;
              if (side > 0) {
                pushUpQuad(tPos, tNorm, tUv, null, [tA0[0], swY0 + 0.014, tA0[1]], [tB0[0], swY0 + 0.014, tB0[1]], [tB1[0], swY1 + 0.014, tB1[1]], [tA1[0], swY1 + 0.014, tA1[1]], 0, tv0, 1, tv1, null);
              } else {
                pushUpQuad(tPos, tNorm, tUv, null, [tB0[0], swY0 + 0.014, tB0[1]], [tA0[0], swY0 + 0.014, tA0[1]], [tA1[0], swY1 + 0.014, tA1[1]], [tB1[0], swY1 + 0.014, tB1[1]], 0, tv0, 1, tv1, null);
              }
            }
          }
        }
      }

      // Seal terminal curb ends at the end of the road polyline
      if (hasSidewalk) {
        const curbTopW = 0.18;
        for (let sIdx = 0; sIdx < 2; sIdx++) {
          if (prevEmitted[sIdx] && prevEndCap[sIdx]) {
            const cap = prevEndCap[sIdx];
            pushCurbFace(
              [cap.cEdge[0], cap.y, cap.cEdge[1]],
              [cap.cIn[0], cap.y, cap.cIn[1]],
              [cap.cIn[0], cap.swY + 0.003, cap.cIn[1]],
              [cap.cEdge[0], cap.swY + 0.003, cap.cEdge[1]],
              cap.rtx,
              cap.rtz,
              0,
              curbTopW,
              curbBotCol,
              curbFaceTopCol
            );
          }
        }
      }
    }

    let roadGeom = null;
    if (rPos.length) {
      roadGeom = new THREE.BufferGeometry();
      roadGeom.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
      roadGeom.setAttribute('normal', new THREE.Float32BufferAttribute(rNorm, 3));
      roadGeom.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
      roadGeom.setAttribute('aRoadMeta', new THREE.Float32BufferAttribute(rMeta, 4));
    }

    let sidewalkGeom = null;
    if (swPos.length) {
      sidewalkGeom = new THREE.BufferGeometry();
      sidewalkGeom.setAttribute('position', new THREE.Float32BufferAttribute(swPos, 3));
      sidewalkGeom.setAttribute('normal', new THREE.Float32BufferAttribute(swNorm, 3));
      sidewalkGeom.setAttribute('uv', new THREE.Float32BufferAttribute(swUv, 2));
      sidewalkGeom.setAttribute('color', new THREE.Float32BufferAttribute(swCol, 3));
    }

    let curbGeom = null;
    if (cPos.length) {
      curbGeom = new THREE.BufferGeometry();
      curbGeom.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
      curbGeom.setAttribute('normal', new THREE.Float32BufferAttribute(cNorm, 3));
      curbGeom.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
      curbGeom.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
    }

    let tactileGeom = null;
    if (tPos.length) {
      tactileGeom = new THREE.BufferGeometry();
      tactileGeom.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
      tactileGeom.setAttribute('normal', new THREE.Float32BufferAttribute(tNorm, 3));
      tactileGeom.setAttribute('uv', new THREE.Float32BufferAttribute(tUv, 2));
    }

    return { roadGeom, sidewalkGeom, curbGeom, tactileGeom };
  }

  _buildMergedParkingGeometry(parkingLots) {
    if (!parkingLots.length) return { parkGeom: null, parkSignGeom: null, parkPoleGeom: null };

    const pPos = [];
    const pNorm = [];
    const pCol = [];
    const pUv = [];

    const sPos = [];
    const sNorm = [];
    const sUv = [];

    const plPos = [];
    const plNorm = [];
    const plCol = [];

    const asphaltCol = new THREE.Color('#30343a');
    const stripeCol = new THREE.Color('#e8eaee');
    const stopCol = new THREE.Color('#c2c6ca');
    const borderCol = new THREE.Color('#90959c');
    const poleCol = new THREE.Color('#343941');

    const pushBox = (pos, norm, colArr, cx, y0, cz, ux, uz, hw, hd, ht, col) => {
      const vx = -uz;
      const vz = ux;
      const pt = (lu, lv, y) => [cx + ux * lu + vx * lv, y, cz + uz * lu + vz * lv];
      const q = (a, b, c, d, nx, ny, nz) => {
        const e1x = b[0] - a[0];
        const e1y = b[1] - a[1];
        const e1z = b[2] - a[2];
        const e2x = c[0] - a[0];
        const e2y = c[1] - a[1];
        const e2z = c[2] - a[2];
        const dot = (e1y * e2z - e1z * e2y) * nx + (e1z * e2x - e1x * e2z) * ny + (e1x * e2y - e1y * e2x) * nz;
        if (dot >= 0) {
          pos.push(...a, ...b, ...c, ...a, ...c, ...d);
        } else {
          pos.push(...a, ...c, ...b, ...a, ...d, ...c);
        }
        for (let k = 0; k < 6; k++) {
          norm.push(nx, ny, nz);
          colArr.push(col.r, col.g, col.b);
        }
      };
      const y1 = y0 + ht;
      q(pt(-hw, -hd, y1), pt(-hw, hd, y1), pt(hw, hd, y1), pt(hw, -hd, y1), 0, 1, 0);
      q(pt(-hw, -hd, y0), pt(-hw, -hd, y1), pt(hw, -hd, y1), pt(hw, -hd, y0), -vx, 0, -vz);
      q(pt(hw, hd, y0), pt(hw, hd, y1), pt(-hw, hd, y1), pt(-hw, hd, y0), vx, 0, vz);
      q(pt(hw, -hd, y0), pt(hw, -hd, y1), pt(hw, hd, y1), pt(hw, hd, y0), ux, 0, uz);
      q(pt(-hw, hd, y0), pt(-hw, hd, y1), pt(-hw, -hd, y1), pt(-hw, -hd, y0), -ux, 0, -uz);
    };

    for (const lot of parkingLots) {
      const pts = lot.pts;
      if (!pts || pts.length < 3) continue;

      const obb = computeBuildingOBB(pts, lot.yaw);
      const yBase = (Number.isFinite(lot.y) ? lot.y : this.terrain.getHeightAt(obb.cx, obb.cz)) + 0.028;

      // 1. Dark weathered asphalt parking surface (guarantee CCW +Y winding)
      const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      for (const [ia, ib, ic] of tris) {
        const pa = pts[ia];
        const pb = pts[ib];
        const pc = pts[ic];
        const crossY = (pb[1] - pa[1]) * (pc[0] - pa[0]) - (pb[0] - pa[0]) * (pc[1] - pa[1]);
        const p2 = crossY >= 0 ? pb : pc;
        const p3 = crossY >= 0 ? pc : pb;
        pPos.push(pa[0], yBase, pa[1], p2[0], yBase, p2[1], p3[0], yBase, p3[1]);
        for (let k = 0; k < 3; k++) {
          pNorm.push(0, 1, 0);
          pCol.push(asphaltCol.r, asphaltCol.g, asphaltCol.b);
        }
        pUv.push(pa[0] * 0.25, pa[1] * 0.25, p2[0] * 0.25, p2[1] * 0.25, p3[0] * 0.25, p3[1] * 0.25);
      }

      // 2. Subtle perimeter concrete curb border
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const segLen = Math.hypot(dx, dz);
        if (segLen < 1.2) continue;
        pushBox(pPos, pNorm, pCol, (a[0] + b[0]) * 0.5, yBase, (a[1] + b[1]) * 0.5, dx / segLen, dz / segLen, segLen * 0.5, 0.08, 0.08, borderCol);
        for (let k = 0; k < 30; k++) pUv.push(0, 0);
      }

      // 3. White 2.5m x 5.0m parking stall lines + concrete wheel stops (車止め)
      if (lot.stalls !== false && obb.hL >= 2.8 && obb.hW >= 3.0) {
        const stallW = 2.5;
        const stallD = 5.0;
        const lineY = yBase + 0.015;
        const maxU = obb.hL - 1.2;
        const bayRows = obb.hW >= 6.8 ? [-obb.hW + stallD * 0.5 + 0.8, obb.hW - stallD * 0.5 - 0.8] : [0];

        for (let rowIdx = 0; rowIdx < bayRows.length; rowIdx++) {
          const rv = bayRows[rowIdx];
          const backSign = bayRows.length === 2 ? (rowIdx === 0 ? -1 : 1) : -1;
          for (let lu = -maxU; lu <= maxU; lu += stallW) {
            const mx = obb.cx + obb.ux * lu + obb.vx * rv;
            const mz = obb.cz + obb.uz * lu + obb.vz * rv;
            if (!pointInPoly2D(mx, mz, pts) || distToPolyEdge2D(mx, mz, pts) < 1.4) continue;

            // Left stall dividing line
            const lx = mx - obb.ux * (stallW * 0.5);
            const lz = mz - obb.uz * (stallW * 0.5);
            if (pointInPoly2D(lx, lz, pts)) {
              pushBox(pPos, pNorm, pCol, lx, lineY, lz, obb.vx, obb.vz, stallD * 0.48, 0.06, 0.008, stripeCol);
              for (let k = 0; k < 30; k++) pUv.push(0, 0);
            }

            // Two concrete wheel stops (車止め) 0.85m inside stall back
            const stopV = rv + backSign * (stallD * 0.5 - 0.85);
            const sx = obb.cx + obb.ux * lu + obb.vx * stopV;
            const sz = obb.cz + obb.uz * lu + obb.vz * stopV;
            if (pointInPoly2D(sx, sz, pts) && distToPolyEdge2D(sx, sz, pts) >= 0.8) {
              for (const ws of [-0.55, 0.55]) {
                pushBox(pPos, pNorm, pCol, sx + obb.ux * ws, yBase, sz + obb.uz * ws, obb.ux, obb.uz, 0.28, 0.075, 0.11, stopCol);
                for (let k = 0; k < 30; k++) pUv.push(0, 0);
              }
            }
          }
        }
      }

      // 4. Compact Japanese "P コインパーキング / 駐車場" tariff board at street edge
      const sp = pts[0];
      const spN = pts[1];
      const sdx = spN[0] - sp[0];
      const sdz = spN[1] - sp[1];
      const sLen = Math.hypot(sdx, sdz) || 1;
      const sx = sp[0] + sdx * 0.22;
      const sz = sp[1] + sdz * 0.22;
      const nx = -sdz / sLen;
      const nz = sdx / sLen;
      // Viewer-right tangent for front normal (nx, 0, nz) is (nz, -nx)
      const tx = nz;
      const tz = -nx;
      // Pole (2.25m tall)
      pushBox(plPos, plNorm, plCol, sx, yBase, sz, tx, tz, 0.045, 0.045, 2.25, poleCol);
      // Double-sided tariff sign panel (0.78m x 1.56m)
      const hw = 0.39;
      const yB = yBase + 0.85;
      const yT = yB + 1.56;
      const p0x = sx - tx * hw;
      const p0z = sz - tz * hw;
      const p1x = sx + tx * hw;
      const p1z = sz + tz * hw;
      // Front face (normal +n, left=p0, right=p1)
      sPos.push(p0x + nx * 0.06, yB, p0z + nz * 0.06, p1x + nx * 0.06, yB, p1z + nz * 0.06, p1x + nx * 0.06, yT, p1z + nz * 0.06);
      sPos.push(p0x + nx * 0.06, yB, p0z + nz * 0.06, p1x + nx * 0.06, yT, p1z + nz * 0.06, p0x + nx * 0.06, yT, p0z + nz * 0.06);
      for (let k = 0; k < 6; k++) sNorm.push(nx, 0, nz);
      sUv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
      // Back face (normal -n, left=p1, right=p0)
      sPos.push(p1x - nx * 0.06, yB, p1z - nz * 0.06, p0x - nx * 0.06, yB, p0z - nz * 0.06, p0x - nx * 0.06, yT, p0z - nz * 0.06);
      sPos.push(p1x - nx * 0.06, yB, p1z - nz * 0.06, p0x - nx * 0.06, yT, p0z - nz * 0.06, p1x - nx * 0.06, yT, p1z - nz * 0.06);
      for (let k = 0; k < 6; k++) sNorm.push(-nx, 0, -nz);
      sUv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    }

    let parkGeom = null;
    if (pPos.length) {
      parkGeom = new THREE.BufferGeometry();
      parkGeom.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
      parkGeom.setAttribute('normal', new THREE.Float32BufferAttribute(pNorm, 3));
      parkGeom.setAttribute('color', new THREE.Float32BufferAttribute(pCol, 3));
      parkGeom.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
    }

    let parkSignGeom = null;
    if (sPos.length) {
      parkSignGeom = new THREE.BufferGeometry();
      parkSignGeom.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
      parkSignGeom.setAttribute('normal', new THREE.Float32BufferAttribute(sNorm, 3));
      parkSignGeom.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
    }

    let parkPoleGeom = null;
    if (plPos.length) {
      parkPoleGeom = new THREE.BufferGeometry();
      parkPoleGeom.setAttribute('position', new THREE.Float32BufferAttribute(plPos, 3));
      parkPoleGeom.setAttribute('normal', new THREE.Float32BufferAttribute(plNorm, 3));
      parkPoleGeom.setAttribute('color', new THREE.Float32BufferAttribute(plCol, 3));
    }

    return { parkGeom, parkSignGeom, parkPoleGeom };
  }

  _buildMergedStorefrontsAndSigns(chunkSigns, chunkPois, heroIds = null, chunkKey = null) {
    const psPos = [];
    const psNorm = [];
    const psUv = [];

    const sfPos = [];
    const sfNorm = [];
    const sfUv = [];
    const sfCol = [];

    const mPos = [];
    const mNorm = [];
    const mCol = [];

    const fbPos = [];
    const fbNorm = [];
    const fbCol = [];
    const fbSway = [];

    const darkFrameCol = new THREE.Color('#23262c');
    const bracketCol = new THREE.Color('#2e333b');
    const poleWhiteCol = new THREE.Color('#e6e8eb');
    const bambooCol = new THREE.Color('#4a3826');
    const warmShopTint = new THREE.Color('#fff1d4');
    const coolShopTint = new THREE.Color('#dceeff');

    // Collect neighboring roads & building polygons once for pole_sign sidewalk-edge clearance stepping
    const nearbyRoadSegs = [];
    const nearbyBldgs = [];
    if (chunkPois.length && chunkKey && this.chunkDataStore) {
      const parts = chunkKey.split('_');
      const cx0 = Number(parts[0]);
      const cz0 = Number(parts[1]);
      if (Number.isFinite(cx0) && Number.isFinite(cz0)) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nData = this.chunkDataStore.get(`${cx0 + dx}_${cz0 + dz}`);
            if (!nData) continue;
            if (nData.roads) {
              for (const nr of nData.roads) {
                const pts = nr.pts;
                if (!pts || pts.length < 2) continue;
                const fw = nr.width || 5.0;
                const hasSw = nr.hasSidewalk ?? (fw >= 8.2);
                const swW = hasSw ? (nr.swWidth || (fw >= 11.5 ? 2.35 : 1.85)) : 0.0;
                const halfRoad = Math.max(1.5, (fw - swW * 2) * 0.5);
                for (let i = 0; i < pts.length - 1; i++) {
                  const ax = pts[i][0];
                  const az = pts[i][1];
                  const bx = pts[i + 1][0];
                  const bz = pts[i + 1][1];
                  nearbyRoadSegs.push({ ax, az, bx, bz, halfRoad });
                }
              }
            }
            if (nData.buildings) {
              for (const nb of nData.buildings) {
                const pts = nb.pts;
                if (!pts || pts.length < 3) continue;
                let minX = Infinity;
                let maxX = -Infinity;
                let minZ = Infinity;
                let maxZ = -Infinity;
                for (const p of pts) {
                  if (p[0] < minX) minX = p[0];
                  if (p[0] > maxX) maxX = p[0];
                  if (p[1] < minZ) minZ = p[1];
                  if (p[1] > maxZ) maxZ = p[1];
                }
                nearbyBldgs.push({ id: nb.id, pts, minX, maxX, minZ, maxZ });
              }
            }
          }
        }
      }
    }

    const isPolePosBlocked = (px, pz, ownerBldgId) => {
      // Stop 1.2m before hitting any road carriageway edge (halfRoad)
      for (let i = 0; i < nearbyRoadSegs.length; i++) {
        const s = nearbyRoadSegs[i];
        const minDist = s.halfRoad + 1.2;
        const cp = closestPointOnSegment2D(px, pz, s.ax, s.az, s.bx, s.bz);
        if (cp.distSq < minDist * minDist) return true;
      }
      // Stop before hitting any other building polygon (0.45m clearance)
      for (let i = 0; i < nearbyBldgs.length; i++) {
        const b = nearbyBldgs[i];
        if (b.id != null && b.id === ownerBldgId) continue;
        if (px < b.minX - 0.5 || px > b.maxX + 0.5 || pz < b.minZ - 0.5 || pz > b.maxZ + 0.5) continue;
        if (pointInPoly2D(px, pz, b.pts) || distToPolyEdge2D(px, pz, b.pts) < 0.45) return true;
      }
      return false;
    };

    const pushMetalBox = (cx, y0, cz, ux, uz, hw, hd, ht, col) => {
      const vx = -uz;
      const vz = ux;
      const pt = (lu, lv, y) => [cx + ux * lu + vx * lv, y, cz + uz * lu + vz * lv];
      const q = (a, b, c, d, nx, ny, nz) => {
        const e1x = b[0] - a[0];
        const e1y = b[1] - a[1];
        const e1z = b[2] - a[2];
        const e2x = c[0] - a[0];
        const e2y = c[1] - a[1];
        const e2z = c[2] - a[2];
        const dot = (e1y * e2z - e1z * e2y) * nx + (e1z * e2x - e1x * e2z) * ny + (e1x * e2y - e1y * e2x) * nz;
        if (dot >= 0) {
          mPos.push(...a, ...b, ...c, ...a, ...c, ...d);
        } else {
          mPos.push(...a, ...c, ...b, ...a, ...d, ...c);
        }
        for (let k = 0; k < 6; k++) {
          mNorm.push(nx, ny, nz);
          mCol.push(col.r, col.g, col.b);
        }
      };
      const y1 = y0 + ht;
      q(pt(-hw, -hd, y1), pt(-hw, hd, y1), pt(hw, hd, y1), pt(hw, -hd, y1), 0, 1, 0);
      q(pt(-hw, -hd, y0), pt(-hw, -hd, y1), pt(hw, -hd, y1), pt(hw, -hd, y0), -vx, 0, -vz);
      q(pt(hw, hd, y0), pt(hw, hd, y1), pt(-hw, hd, y1), pt(-hw, hd, y0), vx, 0, vz);
      q(pt(hw, -hd, y0), pt(hw, -hd, y1), pt(hw, hd, y1), pt(hw, hd, y0), ux, 0, uz);
      q(pt(-hw, hd, y0), pt(-hw, hd, y1), pt(-hw, -hd, y1), pt(-hw, -hd, y0), -ux, 0, -uz);
    };

    const pushSignFace = (pos, norm, uv, cx, cy, cz, rx, rz, nx, nz, halfW, halfH, u0, v0, u1, v1, colArr = null, col = null) => {
      // Viewer looking at face with outward normal (nx, 0, nz) has RIGHT vector (rx, 0, rz) = (nz, 0, -nx)
      const x0 = cx - rx * halfW;
      const z0 = cz - rz * halfW;
      const x1 = cx + rx * halfW;
      const z1 = cz + rz * halfW;
      const y0 = cy - halfH;
      const y1 = cy + halfH;
      pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1);
      pos.push(x0, y0, z0, x1, y1, z1, x0, y1, z0);
      for (let k = 0; k < 6; k++) {
        norm.push(nx, 0, nz);
        if (colArr && col) colArr.push(col.r, col.g, col.b);
      }
      uv.push(u0, v0, u1, v0, u1, v1);
      uv.push(u0, v0, u1, v1, u0, v1);
    };

    const pushFabricQuad = (a, b, c, d, nx, ny, nz, col, sTop, sBot) => {
      fbPos.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let k = 0; k < 6; k++) {
        fbNorm.push(nx, ny, nz);
        fbCol.push(col.r, col.g, col.b);
      }
      fbSway.push(sBot, sBot, sTop, sBot, sTop, sTop);
    };

    const fasciaUV = (slot) => {
      const g = this.poiAtlas.fascia;
      const sz = this.poiAtlas.size;
      const col = slot % g.cols;
      const row = Math.floor(slot / g.cols);
      const u0 = (col * g.cw + 2) / sz;
      const u1 = ((col + 1) * g.cw - 2) / sz;
      const v1 = 1.0 - (row * g.ch + 2) / sz;
      const v0 = 1.0 - ((row + 1) * g.ch - 2) / sz;
      return [u0, v0, u1, v1];
    };

    const sleeveUV = (slot) => {
      const g = this.poiAtlas.sleeve;
      const sz = this.poiAtlas.size;
      const col = slot % g.cols;
      const row = Math.floor(slot / g.cols);
      const u0 = (col * g.cw + 1) / sz;
      const u1 = ((col + 1) * g.cw - 1) / sz;
      const v1 = 1.0 - (g.y0 + row * g.ch + 2) / sz;
      const v0 = 1.0 - (g.y0 + (row + 1) * g.ch - 2) / sz;
      return [u0, v0, u1, v1];
    };

    const renderedPoiIds = new Set();

    // 1. Render ALL verified real Sano City Promotion POIs in this chunk (ZERO fictional fallback signs!)
    if (this.poiAtlas && chunkPois.length) {
      for (const poi of chunkPois) {
        if (!poi.id || renderedPoiIds.has(poi.id)) continue;
        if (heroIds && poi.bldgId != null && heroIds.has(poi.bldgId)) continue;
        const cat = String(poi.category || '').toLowerCase();
        if (cat === 'parking' || cat === 'park_plaza' || cat === 'historic_site' || cat === 'monument') continue;
        renderedPoiIds.add(poi.id);

        const baseWx = Number.isFinite(poi.wx) ? poi.wx : poi.x;
        const baseWz = Number.isFinite(poi.wz) ? poi.wz : poi.z;
        const baseY = Number.isFinite(poi.y) ? poi.y : this.terrain.getHeightAt(baseWx, baseWz);
        const nLen = Math.hypot(poi.nx || 0, poi.nz || 0);
        const nx = nLen > 0.1 ? poi.nx / nLen : 0;
        const nz = nLen > 0.1 ? poi.nz / nLen : 1;
        // Viewer-right tangent along street-facing wall: (nz, -nx)
        const tx = nz;
        const tz = -nx;

        // Offset +0.08m outward from wall to prevent any Z-fighting
        const wx = baseWx + nx * 0.08;
        const wz = baseWz + nz * 0.08;
        const wallSpan = Math.max(3.8, poi.wallSpan || 6.5);
        const levels = poi.levels || 2;
        const poiH = Number.isFinite(poi.h) ? poi.h : levels * 3.3;
        const att = poi.attach || {};
        const isHeritageOrPark = /temple|shrine|park|heritage/.test(cat);
        const isCoolLedShop = /セブン|7-ELEVEN|7eleven|カワチ|ドラッグ|薬局|銀行|信用金庫|clinic|bank|retail/i.test(
          `${poi.name || ''} ${poi.sign_text || ''} ${cat}`
        );

        // A. 3D Extruded Horizontal Fascia Signboard (ファサード看板, bold 1.05..1.28m tall x 0.22m deep box)
        const fasciaSlot = this.poiAtlas.fasciaMap.get(poi.id);
        let placedFasciaW = 0;
        if (fasciaSlot !== undefined) {
          const fw = Math.min(wallSpan * 0.92, Math.max(3.1, (att.fascia && att.fascia.w) || wallSpan * 0.78));
          const fh = Math.max(1.05, Math.min(1.28, (att.fascia && att.fascia.h) || 1.16));
          const fy = baseY + ((att.fascia && att.fascia.yOff) || 3.28);
          const fDepth = 0.22;
          placedFasciaW = fw;

          pushMetalBox(wx + nx * (fDepth * 0.5), fy - fh * 0.5, wz + nz * (fDepth * 0.5), tx, tz, fw * 0.5, fDepth * 0.5, fh, darkFrameCol);
          const [u0, v0, u1, v1] = fasciaUV(fasciaSlot);
          pushSignFace(psPos, psNorm, psUv, wx + nx * (fDepth + 0.014), fy, wz + nz * (fDepth + 0.014), tx, tz, nx, nz, fw * 0.5 - 0.04, fh * 0.5 - 0.04, u0, v0, u1, v1);

          // A2. 3D Recessed Glass Storefront Entrance / Display Window directly below fascia sign (y = baseY + 0.15..2.65m)
          if (!isHeritageOrPark) {
            const shopW = Math.min(wallSpan * 0.86, Math.max(2.6, fw * 0.92));
            const shopY0 = baseY + 0.15;
            const shopY1 = baseY + 2.65;
            const shopH = shopY1 - shopY0;
            const shopCy = (shopY0 + shopY1) * 0.5;
            // Projecting dark aluminum surround frame (depth 0.13m) framing recessed illuminated glass (+0.05m)
            pushMetalBox(wx + nx * 0.065, shopY1 - 0.09, wz + nz * 0.065, tx, tz, shopW * 0.5 + 0.06, 0.075, 0.10, darkFrameCol);
            pushMetalBox(wx + nx * 0.065, shopY0, wz + nz * 0.065, tx, tz, shopW * 0.5 + 0.06, 0.065, 0.08, darkFrameCol);
            pushMetalBox(wx + nx * 0.065 - tx * (shopW * 0.5 + 0.02), shopY0, wz + nz * 0.065 - tz * (shopW * 0.5 + 0.02), tx, tz, 0.06, 0.07, shopH, darkFrameCol);
            pushMetalBox(wx + nx * 0.065 + tx * (shopW * 0.5 + 0.02), shopY0, wz + nz * 0.065 + tz * (shopW * 0.5 + 0.02), tx, tz, 0.06, 0.07, shopH, darkFrameCol);
            pushSignFace(
              sfPos,
              sfNorm,
              sfUv,
              wx + nx * 0.045,
              shopCy,
              wz + nz * 0.045,
              tx,
              tz,
              nx,
              nz,
              shopW * 0.5,
              shopH * 0.5 - 0.04,
              0,
              0,
              1,
              1,
              sfCol,
              isCoolLedShop ? coolShopTint : warmShopTint
            );
          }
        }

        // B. 3D Projecting Vertical Sleeve Signboard (袖看板, double-sided 0.94m x 3.3m projecting 1.18m on 2 steel brackets)
        //    Shown on ALL 2F+ POIs AND tall 1F commercial buildings (h >= 4.5m or explicit attach.sleeve)
        const sleeveSlot = this.poiAtlas.sleeveMap.get(poi.id);
        const showSleeve = sleeveSlot !== undefined && (levels >= 2 || poiH >= 4.5 || !!att.sleeve);
        if (showSleeve) {
          const sw = Math.max(0.94, (att.sleeve && att.sleeve.w) || 0.94);
          const sh = Math.max(3.30, (att.sleeve && att.sleeve.h) || 3.30);
          const proj = Math.max(1.18, (att.sleeve && att.sleeve.proj) || 1.18);
          const sy = baseY + ((att.sleeve && att.sleeve.yOff) || Math.min(6.5, Math.max(4.2, levels * 2.05)));
          const sideOff = Math.min(wallSpan * 0.42, Math.max(2.2, placedFasciaW * 0.46));
          const bx = wx + tx * sideOff;
          const bz = wz + tz * sideOff;
          const cx = bx + nx * proj;
          const cz = bz + nz * proj;

          for (const dy of [-sh * 0.34, sh * 0.34]) {
            pushMetalBox(bx + nx * (proj * 0.5), sy + dy - 0.045, bz + nz * (proj * 0.5), nx, nz, proj * 0.5, 0.05, 0.09, bracketCol);
          }
          pushMetalBox(cx, sy - sh * 0.5, cz, nx, nz, sw * 0.5, 0.09, sh, darkFrameCol);

          const [u0, v0, u1, v1] = sleeveUV(sleeveSlot);
          // For face with outward normal +t = (nz, -nx), its viewer-right is (-nx, -nz)
          pushSignFace(psPos, psNorm, psUv, cx + tx * 0.102, sy, cz + tz * 0.102, -nx, -nz, tx, tz, sw * 0.5 - 0.03, sh * 0.5 - 0.04, u0, v0, u1, v1);
          // For face with outward normal -t = (-nz, nx), its viewer-right is (nx, nz)
          pushSignFace(psPos, psNorm, psUv, cx - tx * 0.102, sy, cz - tz * 0.102, nx, nz, -tx, -tz, sw * 0.5 - 0.03, sh * 0.5 - 0.04, u0, v0, u1, v1);
        }

        // B2. Freestanding Roadside Illuminated Pylon / Pole Sign (ポール看板)
        //     Rendered when poi.attach.pole_sign is present OR automatically for 1F convenience/drugstore/ramen/imofurai/cafe/retail shops!
        const isRoadside1F = levels === 1 && !isHeritageOrPark && !/civic/.test(cat);
        if (fasciaSlot !== undefined && (att.pole_sign || isRoadside1F)) {
          const pCfg = att.pole_sign || {};
          const poleH = Number.isFinite(pCfg.poleH) ? Math.max(4.8, pCfg.poleH) : 4.8;
          const boxW = Number.isFinite(pCfg.w) ? pCfg.w : 1.18;
          const boxH = Number.isFinite(pCfg.h) ? pCfg.h : 1.80;
          const boxD = 0.22;

          // Step outward up to 6.5m along (nx, nz) toward sidewalk/parking entrance,
          // stopping 1.2m before any road carriageway edge (halfRoad) or any other building polygon.
          let bestDist = 0.65;
          let foundClear = false;
          for (let step = 1.0; step <= 6.501; step += 0.5) {
            const cx = wx + nx * step;
            const cz = wz + nz * step;
            if (isPolePosBlocked(cx, cz, poi.bldgId)) break;
            bestDist = step;
            foundClear = true;
          }
          if (!foundClear) {
            // Very close to road edge (e.g. tight Ekimae corner): place neatly at outer building apron
            bestDist = 0.70;
          }
          const px = wx + nx * bestDist;
          const pz = wz + nz * bestDist;
          const py0 = this.terrain.getHeightAt(px, pz);
          const boxCy = py0 + poleH;

          // Base flange + 4.8m dark steel post + double-sided sign housing facing ±t (up & down the street)
          pushMetalBox(px, py0, pz, nx, nz, 0.14, 0.14, 0.20, bracketCol);
          pushMetalBox(px, py0, pz, nx, nz, 0.07, 0.07, Math.max(2.0, poleH - boxH * 0.46), darkFrameCol);
          pushMetalBox(px, boxCy - boxH * 0.5, pz, nx, nz, boxW * 0.5, boxD * 0.5, boxH, darkFrameCol);

          const [u0, v0, u1, v1] = fasciaUV(fasciaSlot);
          // Facing +t (tx, tz) -> viewer-right (-nx, -nz)
          pushSignFace(psPos, psNorm, psUv, px + tx * (boxD * 0.5 + 0.014), boxCy, pz + tz * (boxD * 0.5 + 0.014), -nx, -nz, tx, tz, boxW * 0.5 - 0.03, boxH * 0.5 - 0.04, u0, v0, u1, v1);
          // Facing -t (-tx, -tz) -> viewer-right (nx, nz)
          pushSignFace(psPos, psNorm, psUv, px - tx * (boxD * 0.5 + 0.014), boxCy, pz - tz * (boxD * 0.5 + 0.014), nx, nz, -tx, -tz, boxW * 0.5 - 0.03, boxH * 0.5 - 0.04, u0, v0, u1, v1);
        }

        const isRamen = /ramen/.test(cat);
        const isSweets = /sweets|wagashi|bakery/.test(cat);
        const isImofry = /imofry|imofurai|street_food/.test(cat);
        const isIzakaya = /izakaya/.test(cat);
        const isRestaurant = /restaurant|cafe/.test(cat);
        const isTraditionalShop = isRamen || isSweets || isImofry || isIzakaya || poi.storefront_type === 'ramen_noren' || poi.sign_style === 'noren' || !!(att.noren);

        // C. Traditional Split 暖簾 (Noren) Curtains + bamboo rod
        if (isTraditionalShop) {
          const nCount = (att.noren && att.noren.count) || 4;
          const nTotalW = (att.noren && att.noren.w) || 2.35;
          const nH = (att.noren && att.noren.h) || 0.72;
          const nColor = new THREE.Color((att.noren && att.noren.color) || poi.sign_bg_hex || '#8c211d');
          const rodY = baseY + 2.32;
          const nOut = 0.36;

          pushMetalBox(wx + nx * nOut, rodY, wz + nz * nOut, tx, tz, nTotalW * 0.55, 0.025, 0.045, bambooCol);
          const panelStep = nTotalW / nCount;
          const panelW = panelStep * 0.84;
          for (let k = 0; k < nCount; k++) {
            const uCenter = -nTotalW * 0.5 + panelStep * (k + 0.5);
            const pL = uCenter - panelW * 0.5;
            const pR = uCenter + panelW * 0.5;
            const ax = wx + nx * nOut + tx * pL;
            const az = wz + nz * nOut + tz * pL;
            const bx = wx + nx * nOut + tx * pR;
            const bz = wz + nz * nOut + tz * pR;
            pushFabricQuad([ax, rodY - nH, az], [bx, rodY - nH, bz], [bx, rodY, bz], [ax, rodY, az], nx, 0, nz, nColor, 0.0, 0.75);
          }
        }

        // D. Angled Fabric Storefront Awning (軒先テント)
        if (att.awning || isRestaurant || isRamen || isImofry || isSweets) {
          const awW = Math.min(wallSpan * 0.84, Math.max(2.6, wallSpan * 0.62));
          const awTopY = baseY + 2.76;
          const awBotY = baseY + 2.36;
          const awProj = 0.96;
          const awCol = new THREE.Color((att.awning && att.awning.color) || poi.accent_hex || poi.sign_bg_hex || '#b82925');
          const a0 = [wx - tx * awW * 0.5, awTopY, wz - tz * awW * 0.5];
          const a1 = [wx + tx * awW * 0.5, awTopY, wz + tz * awW * 0.5];
          const a2 = [wx + tx * awW * 0.5 + nx * awProj, awBotY, wz + tz * awW * 0.5 + nz * awProj];
          const a3 = [wx - tx * awW * 0.5 + nx * awProj, awBotY, wz - tz * awW * 0.5 + nz * awProj];
          pushFabricQuad(a3, a2, a1, a0, nx * 0.38, 0.92, nz * 0.38, awCol, 0.0, 0.0);
          const v2 = [a2[0], awBotY - 0.18, a2[2]];
          const v3 = [a3[0], awBotY - 0.18, a3[2]];
          pushFabricQuad(v3, v2, a2, a3, nx, 0, nz, awCol, 0.0, 0.12);
        }

        // E. Roadside Vertical のぼり旗 (佐野らーめん / いもフライ / 佐野名物 / 厄除け大師)
        const wantsNobori = !!(att.nobori || isRamen || isImofry || isSweets || /touris|temple|shrine/.test(cat));
        if (wantsNobori) {
          let nKey = 'meibutsu';
          if (isRamen) nKey = 'ramen';
          else if (isImofry) nKey = 'imofry';
          else if (isSweets) nKey = 'wagashi';
          else if (/temple|shrine/.test(cat)) nKey = 'yakuyoke';
          else if (/touris/.test(cat)) nKey = 'miyage';

          const nSlot = this.poiAtlas.noboriMap.get(nKey) ?? 0;
          const [u0, v0, u1, v1] = sleeveUV(nSlot);
          const count = (att.nobori && att.nobori.count) || (isRamen || isImofry ? 2 : 1);
          for (let i = 0; i < count; i++) {
            const side = i === 0 ? -1 : 1;
            const flagOffT = side * Math.min(wallSpan * 0.44, 2.25);
            const fx = wx + nx * 1.15 + tx * flagOffT;
            const fz = wz + nz * 1.15 + tz * flagOffT;
            const fy = this.terrain.getHeightAt(fx, fz);
            pushMetalBox(fx, fy, fz, tx, tz, 0.025, 0.025, 2.65, poleWhiteCol);
            pushMetalBox(fx + tx * 0.30, fy + 2.58, fz + tz * 0.30, tx, tz, 0.30, 0.018, 0.025, poleWhiteCol);
            pushSignFace(psPos, psNorm, psUv, fx + tx * 0.30 + nx * 0.02, fy + 1.68, fz + tz * 0.30 + nz * 0.02, tx, tz, nx, nz, 0.28, 0.86, u0, v0, u1, v1);
          }
        }
      }
    }

    // Fictional fallbackSignGeom intentionally disabled for 100% real Sano City Promotion accuracy!

    let poiSignGeom = null;
    if (psPos.length) {
      poiSignGeom = new THREE.BufferGeometry();
      poiSignGeom.setAttribute('position', new THREE.Float32BufferAttribute(psPos, 3));
      poiSignGeom.setAttribute('normal', new THREE.Float32BufferAttribute(psNorm, 3));
      poiSignGeom.setAttribute('uv', new THREE.Float32BufferAttribute(psUv, 2));
    }

    let shopfrontGeom = null;
    if (sfPos.length) {
      shopfrontGeom = new THREE.BufferGeometry();
      shopfrontGeom.setAttribute('position', new THREE.Float32BufferAttribute(sfPos, 3));
      shopfrontGeom.setAttribute('normal', new THREE.Float32BufferAttribute(sfNorm, 3));
      shopfrontGeom.setAttribute('uv', new THREE.Float32BufferAttribute(sfUv, 2));
      shopfrontGeom.setAttribute('color', new THREE.Float32BufferAttribute(sfCol, 3));
    }

    let frameMetalGeom = null;
    if (mPos.length) {
      frameMetalGeom = new THREE.BufferGeometry();
      frameMetalGeom.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
      frameMetalGeom.setAttribute('normal', new THREE.Float32BufferAttribute(mNorm, 3));
      frameMetalGeom.setAttribute('color', new THREE.Float32BufferAttribute(mCol, 3));
    }

    let fabricGeom = null;
    if (fbPos.length) {
      fabricGeom = new THREE.BufferGeometry();
      fabricGeom.setAttribute('position', new THREE.Float32BufferAttribute(fbPos, 3));
      fabricGeom.setAttribute('normal', new THREE.Float32BufferAttribute(fbNorm, 3));
      fabricGeom.setAttribute('color', new THREE.Float32BufferAttribute(fbCol, 3));
      fabricGeom.setAttribute('aSwayWeight', new THREE.Float32BufferAttribute(fbSway, 1));
    }

    return { poiSignGeom, frameMetalGeom, fabricGeom, shopfrontGeom, fallbackSignGeom: null };
  }
}
