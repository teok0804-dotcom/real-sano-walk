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
  residential: ['#ded9cf', '#cfc9be', '#e5dfd3', '#c2bdb5', '#d7cab8', '#b8bec4'],
  shophouse: ['#dcd4c6', '#c9bfb0', '#e2dcd2', '#b9afa2', '#d2c2ae'],
  cultural_retail: ['#ebe5d8', '#d6cbb8', '#cfc4b0'],
  commercial: ['#cfd4da', '#bcc3cb', '#dfe3e6', '#a9b2bc', '#d5cfc6'],
  office: ['#c6cdd5', '#b3bcc7', '#dae0e6', '#9da8b5'],
  hotel: ['#d9d2c7', '#c8bfb2', '#e2ddd4'],
  temple: ['#efeae0', '#e6dfd1'],
  civic_modern: ['#dce2e8', '#c9d2dc'],
  station: ['#d5dde5', '#c2ccd6'],
  canopy: ['#aeb6bf'],
};

const ROOF_PALETTES = {
  pitched: ['#3b4048', '#4a3d37', '#2f3d4c', '#45484d', '#54433a'],
  temple: ['#2c3036', '#353940'],
  flat: ['#7b8087', '#6d7279', '#878b90'],
};

const ZONE_SIGN_CELLS = {
  ramen_street: [0, 1, 2, 4, 5, 11, 7, 0, 1],
  yakuyoke: [3, 6, 10, 7, 0, 1, 3],
  ekimae: [0, 1, 4, 8, 9, 11, 12, 13, 14, 15],
};

function pickFromPalette(list, seed) {
  const idx = Math.floor((seed * 9973) % list.length);
  return new THREE.Color(list[Math.abs(idx) % list.length]);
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

export class CityChunkManager {
  constructor(scene, terrain, materials, meta) {
    this.scene = scene;
    this.terrain = terrain;
    this.materials = materials;
    this.meta = meta;
    this.chunkSize = meta.chunkSize || 200;

    this.chunkRegistry = new Map();
    for (const c of meta.chunks) {
      this.chunkRegistry.set(`${c.cx}_${c.cz}`, c);
    }

    this.chunkDataStore = new Map(); // key -> raw chunk JSON
    this._coreLoadedPromise = null;
    this._restLoadedPromise = null;
    this.loadedChunks = new Map(); // key -> { group, colliders }

    this.collisionCells = new Map(); // "gx_gz" -> Set of building collision entries
    this.customColliders = []; // Landmark AABB/circle colliders

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'SanoCityChunks';
    this.scene.add(this.rootGroup);

    this.viewRadiusChunks = 2; // 5x5 chunks = 1km x 1km active around player
    this.lastCenterChunkKey = '';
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
    const entry = { id: `custom_${this.customColliders.length}`, cx, cz, rBound: Math.hypot(halfW, halfD) + 1.5, pts: corners };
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
          // Rebuild any visible outer chunks that arrived after initial boot
          this.lastCenterChunkKey = '';
        });
    }
    return this._restLoadedPromise;
  }

  /**
   * Loads the immediate 3x3 chunks around (x, z) first for instant playable start,
   * and triggers single-request background fetch of outer chunks.
   */
  async loadInitialAround(x, z) {
    await this._ensureCoreBundle();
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
      // Kick off silent background fetch of outer chunks without blocking boot
      this._ensureRestBundle();
    }

    this.lastCenterChunkKey = '';
    this.updateStreaming(x, z);
  }

  updateStreaming(x, z) {
    const cx0 = Math.floor(x / this.chunkSize);
    const cz0 = Math.floor(z / this.chunkSize);
    const centerKey = `${cx0}_${cz0}_${this.viewRadiusChunks}_${this.chunkDataStore.size}`;
    if (centerKey === this.lastCenterChunkKey) return;
    this.lastCenterChunkKey = centerKey;

    const r = this.viewRadiusChunks;
    const candidates = [];

    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const key = `${cx0 + dx}_${cz0 + dz}`;
        if (this.chunkDataStore.has(key) && !this.loadedChunks.has(key)) {
          candidates.push({ key, dist: dx * dx + dz * dz });
        }
      }
    }

    candidates.sort((a, b) => a.dist - b.dist);
    for (const c of candidates) {
      this._instantiateChunk(c.key);
    }

    const unloadDist = r + 1;
    for (const [key, entry] of this.loadedChunks.entries()) {
      const [kcx, kcz] = key.split('_').map(Number);
      if (Math.abs(kcx - cx0) > unloadDist || Math.abs(kcz - cz0) > unloadDist) {
        this._unloadChunk(key, entry);
      }
    }
  }

  _instantiateChunk(key) {
    if (this.loadedChunks.has(key)) return;
    const data = this.chunkDataStore.get(key);
    if (!data) return;
    const built = this._buildChunkMeshes(key, data);
    this.rootGroup.add(built.group);
    this.loadedChunks.set(key, built);
  }

  _unloadChunk(key, entry) {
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

    // 1. Merge all buildings in chunk into ONE draw call
    const bGeom = this._buildMergedBuildingsGeometry(data.buildings || [], colliders);
    if (bGeom) {
      const bMesh = new THREE.Mesh(bGeom, this.materials.buildingMaterial);
      bMesh.castShadow = false;
      bMesh.receiveShadow = true;
      group.add(bMesh);
    }

    // 2. Merge all roads & sidewalks in chunk into 1-2 draw calls
    const { roadGeom, sidewalkGeom } = this._buildMergedRoadsGeometry(data.roads || []);
    if (roadGeom) {
      const rMesh = new THREE.Mesh(roadGeom, this.materials.roadMaterial);
      rMesh.receiveShadow = true;
      group.add(rMesh);
    }
    if (sidewalkGeom) {
      const swMesh = new THREE.Mesh(sidewalkGeom, this.materials.sidewalkMaterial);
      swMesh.receiveShadow = true;
      group.add(swMesh);
    }

    // 3. Merge all fictionalized Sano signboards & vertical banners in chunk into ONE draw call
    const signGeom = this._buildMergedSignageGeometry(data.signs || []);
    if (signGeom) {
      const sMesh = new THREE.Mesh(signGeom, this.materials.signageMaterial);
      group.add(sMesh);
    }

    for (const col of colliders) {
      this._registerCollider(col);
    }

    return { group, colliders };
  }

  _buildMergedBuildingsGeometry(buildings, outColliders) {
    if (!buildings.length) return null;

    const positions = [];
    const normals = [];
    const colors = [];
    const wallUvs = [];
    const metas = [];

    const pushVert = (x, y, z, nx, ny, nz, col, u, v, styleId, h, ao, seed) => {
      positions.push(x, y, z);
      normals.push(nx, ny, nz);
      colors.push(col.r, col.g, col.b);
      wallUvs.push(u, v);
      metas.push(styleId, h, ao, seed);
    };

    // Normalized XZ projection of Blender 16:20 late-afternoon WSW sun Vector(-0.62, 0.56, 0.55)
    const sunDirX = -0.748;
    const sunDirZ = 0.664;
    const wallColBot = new THREE.Color();
    const wallColTop = new THREE.Color();
    const parapetCol = new THREE.Color();
    const copingCol = new THREE.Color();

    for (const b of buildings) {
      const pts = b.pts;
      if (!pts || pts.length < 3) continue;

      // Register 2D collision footprint (skip hero buildings whose custom colliders are added by landmarks.js)
      let maxR = 0;
      let signedArea = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const pn = pts[(i + 1) % pts.length];
        signedArea += p[0] * pn[1] - pn[0] * p[1];
        const d = Math.hypot(p[0] - b.cx, p[1] - b.cz);
        if (d > maxR) maxR = d;
      }
      if (!b.hero) {
        outColliders.push({
          id: b.id,
          cx: b.cx,
          cz: b.cz,
          rBound: maxR + 2.0,
          pts,
        });
      }

      // Skip generic box extrusion for hero buildings rendered in high architectural detail by landmarks.js
      if (b.hero) continue;

      const styleName = b.style || 'residential';
      const styleId = STYLE_ID[styleName] ?? 0;
      const wallCol = pickFromPalette(WALL_PALETTES[styleName] || WALL_PALETTES.residential, b.seed);
      const roofType = b.roof || 'flat';
      const roofCol = pickFromPalette(ROOF_PALETTES[roofType] || ROOF_PALETTES.flat, b.seed + 0.37);

      const baseY = b.y - 0.35; // Sink 35cm into terrain so buildings never float on slopes
      const topY = b.y + b.h;
      const h = b.h;
      const aoGround = b.ao ?? 0.72;
      const sunVis = b.sun ?? 0.75; // Backward-compatible default if unbaked
      const seed = b.seed ?? 0.5;
      const orientSign = signedArea >= 0 ? 1 : -1;

      // Extrude walls with verified outward normals (positive XZ signed area -> outward is (dz, 0, -dx))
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

        // Combine Blender sky AO & directional 16:20 sun exposure
        const sunFace = THREE.MathUtils.clamp((nx * sunDirX + nz * sunDirZ) * 0.5 + 0.5, 0.0, 1.0);
        const sunBoost = sunVis * (0.35 + 0.65 * sunFace);

        const aoBot = THREE.MathUtils.clamp(aoGround * (0.82 + 0.18 * sunVis), 0.28, 0.98);
        const aoTop = THREE.MathUtils.clamp(aoGround + 0.20 + 0.14 * sunBoost, 0.46, 1.0);

        // Subtle warm bounce on sunlit upper facades vs cool ambient shade in narrow Sano alleys
        const shadeCool = (1.0 - sunVis) * 0.06;
        wallColBot.setRGB(
          THREE.MathUtils.clamp(wallCol.r * (1.0 - shadeCool), 0, 1),
          THREE.MathUtils.clamp(wallCol.g * (1.0 - shadeCool * 0.5), 0, 1),
          THREE.MathUtils.clamp(wallCol.b * (1.0 + shadeCool * 0.4), 0, 1)
        );
        wallColTop.setRGB(
          THREE.MathUtils.clamp(wallCol.r * (1.0 + sunBoost * 0.075), 0, 1),
          THREE.MathUtils.clamp(wallCol.g * (1.0 + sunBoost * 0.03), 0, 1),
          THREE.MathUtils.clamp(wallCol.b * (1.0 - sunBoost * 0.035), 0, 1)
        );

        const u0 = uAccum;
        const u1 = uAccum + segLen;
        uAccum = u1;

        if (orientSign > 0) {
          // Tri 1: p1_bot -> p0_bot -> p0_top
          pushVert(p1[0], baseY, p1[1], nx, 0, nz, wallColBot, u1, 0, styleId, h, aoBot, seed);
          pushVert(p0[0], baseY, p0[1], nx, 0, nz, wallColBot, u0, 0, styleId, h, aoBot, seed);
          pushVert(p0[0], topY, p0[1], nx, 0, nz, wallColTop, u0, h, styleId, h, aoTop, seed);

          // Tri 2: p1_bot -> p0_top -> p1_top
          pushVert(p1[0], baseY, p1[1], nx, 0, nz, wallColBot, u1, 0, styleId, h, aoBot, seed);
          pushVert(p0[0], topY, p0[1], nx, 0, nz, wallColTop, u0, h, styleId, h, aoTop, seed);
          pushVert(p1[0], topY, p1[1], nx, 0, nz, wallColTop, u1, h, styleId, h, aoTop, seed);
        } else {
          pushVert(p0[0], baseY, p0[1], nx, 0, nz, wallColBot, u0, 0, styleId, h, aoBot, seed);
          pushVert(p1[0], baseY, p1[1], nx, 0, nz, wallColBot, u1, 0, styleId, h, aoBot, seed);
          pushVert(p1[0], topY, p1[1], nx, 0, nz, wallColTop, u1, h, styleId, h, aoTop, seed);

          pushVert(p0[0], baseY, p0[1], nx, 0, nz, wallColBot, u0, 0, styleId, h, aoBot, seed);
          pushVert(p1[0], topY, p1[1], nx, 0, nz, wallColTop, u1, h, styleId, h, aoTop, seed);
          pushVert(p0[0], topY, p0[1], nx, 0, nz, wallColTop, u0, h, styleId, h, aoTop, seed);
        }
      }

      // Build Roof: pitched hip/pyramid roof for compact residential/temple footprints, or triangulated flat roof
      if ((roofType === 'pitched' || roofType === 'temple') && pts.length <= 8 && maxR < 16.0) {
        const apexH = roofType === 'temple' ? Math.min(4.2, maxR * 0.48) : Math.min(2.3, maxR * 0.32);
        const apexY = topY + apexH;
        const roofBaseAo = THREE.MathUtils.clamp(0.84 + 0.14 * sunVis, 0.72, 0.98);
        const roofPeakAo = THREE.MathUtils.clamp(0.92 + 0.08 * sunVis, 0.85, 1.0);
        for (let i = 0; i < pts.length; i++) {
          const p0 = pts[i];
          const p1 = pts[(i + 1) % pts.length];
          const e1x = b.cx - p0[0];
          const e1y = apexH;
          const e1z = b.cz - p0[1];
          const e2x = p1[0] - p0[0];
          const e2y = 0;
          const e2z = p1[1] - p0[1];
          let rnx = e1y * e2z - e1z * e2y;
          let rny = e1z * e2x - e1x * e2z;
          let rnz = e1x * e2y - e1y * e2x;
          const rnl = Math.hypot(rnx, rny, rnz) || 1;
          rnx /= rnl;
          rny /= rnl;
          rnz /= rnl;
          const flipRoof = rny < 0;
          if (flipRoof) {
            rnx = -rnx;
            rny = -rny;
            rnz = -rnz;
          }
          const segLen = Math.hypot(e2x, e2z);
          if (!flipRoof) {
            pushVert(p0[0], topY, p0[1], rnx, rny, rnz, roofCol, 0, -0.05, styleId, h, roofBaseAo, seed);
            pushVert(b.cx, apexY, b.cz, rnx, rny, rnz, roofCol, segLen * 0.5, -apexH - 0.5, styleId, h, roofPeakAo, seed);
            pushVert(p1[0], topY, p1[1], rnx, rny, rnz, roofCol, segLen, -0.05, styleId, h, roofBaseAo, seed);
          } else {
            pushVert(p1[0], topY, p1[1], rnx, rny, rnz, roofCol, segLen, -0.05, styleId, h, roofBaseAo, seed);
            pushVert(b.cx, apexY, b.cz, rnx, rny, rnz, roofCol, segLen * 0.5, -apexH - 0.5, styleId, h, roofPeakAo, seed);
            pushVert(p0[0], topY, p0[1], rnx, rny, rnz, roofCol, 0, -0.05, styleId, h, roofBaseAo, seed);
          }
        }
      } else {
        const flatAo = THREE.MathUtils.clamp(0.86 + 0.14 * sunVis, 0.78, 1.0);
        const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
        const tris = THREE.ShapeUtils.triangulateShape(contour, []);
        for (const [ia, ib, ic] of tris) {
          const pa = pts[ia];
          const pb = pts[ib];
          const pc = pts[ic];
          // Ensure +Y normal
          const cross = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
          const pSecond = cross > 0 ? pc : pb;
          const pThird = cross > 0 ? pb : pc;
          pushVert(pa[0], topY, pa[1], 0, 1, 0, roofCol, pa[0] * 0.25, -Math.abs(pa[1] * 0.25) - 0.1, styleId, h, flatAo, seed);
          pushVert(pSecond[0], topY, pSecond[1], 0, 1, 0, roofCol, pSecond[0] * 0.25, -Math.abs(pSecond[1] * 0.25) - 0.1, styleId, h, flatAo, seed);
          pushVert(pThird[0], topY, pThird[1], 0, 1, 0, roofCol, pThird[0] * 0.25, -Math.abs(pThird[1] * 0.25) - 0.1, styleId, h, flatAo, seed);
        }

        // Crisp architectural roof parapet lips on flat commercial/office/hotel/civic skylines
        if (styleId >= 2 && h >= 5.5 && pts.length <= 20) {
          const parapetH = Math.min(0.72, Math.max(0.42, h * 0.042));
          const parapetY = topY + parapetH;
          const lipW = 0.24;
          parapetCol.copy(wallCol).multiplyScalar(0.86);
          copingCol.setRGB(
            THREE.MathUtils.clamp(roofCol.r * 0.72, 0, 1),
            THREE.MathUtils.clamp(roofCol.g * 0.74, 0, 1),
            THREE.MathUtils.clamp(roofCol.b * 0.78, 0, 1)
          );
          const pAoTop = THREE.MathUtils.clamp(aoGround + 0.22 + 0.12 * sunVis, 0.58, 1.0);

          // Precompute clamped inward miter points so parapet corners join watertightly
          const innerPts = [];
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const prevN = edgeNormals[(i - 1 + pts.length) % pts.length];
            const currN = edgeNormals[i];
            const validPrev = prevN[2] >= 0.15;
            const validCurr = currN[2] >= 0.15;
            const ax = validPrev ? prevN[0] : (validCurr ? currN[0] : 0);
            const az = validPrev ? prevN[1] : (validCurr ? currN[1] : 0);
            const bx = validCurr ? currN[0] : ax;
            const bz = validCurr ? currN[1] : az;
            let mx = -(ax + bx);
            let mz = -(az + bz);
            const ml = Math.hypot(mx, mz);
            if (ml > 0.2) {
              mx /= ml;
              mz /= ml;
              const cosHalf = Math.max(0.5, -(mx * bx + mz * bz));
              const scale = Math.min(lipW * 1.8, lipW / cosHalf);
              innerPts.push([p[0] + mx * scale, p[1] + mz * scale]);
            } else {
              innerPts.push([p[0] - bx * lipW, p[1] - bz * lipW]);
            }
          }

          for (let i = 0; i < pts.length; i++) {
            const [nx, nz, segLen] = edgeNormals[i];
            if (segLen < 0.85) continue;
            const iNext = (i + 1) % pts.length;
            const p0 = pts[i];
            const p1 = pts[iNext];
            const ip0x = innerPts[i][0];
            const ip0z = innerPts[i][1];
            const ip1x = innerPts[iNext][0];
            const ip1z = innerPts[iNext][1];

            // Negative vWallUv keeps materials.js on clean roof concrete shading (no stray windows)
            if (orientSign > 0) {
              // Outer parapet vertical face
              pushVert(p1[0], topY, p1[1], nx, 0, nz, parapetCol, segLen * 0.25, -0.12, styleId, h, pAoTop, seed);
              pushVert(p0[0], topY, p0[1], nx, 0, nz, parapetCol, 0, -0.12, styleId, h, pAoTop, seed);
              pushVert(p0[0], parapetY, p0[1], nx, 0, nz, parapetCol, 0, -0.25, styleId, h, pAoTop, seed);
              pushVert(p1[0], topY, p1[1], nx, 0, nz, parapetCol, segLen * 0.25, -0.12, styleId, h, pAoTop, seed);
              pushVert(p0[0], parapetY, p0[1], nx, 0, nz, parapetCol, 0, -0.25, styleId, h, pAoTop, seed);
              pushVert(p1[0], parapetY, p1[1], nx, 0, nz, parapetCol, segLen * 0.25, -0.25, styleId, h, pAoTop, seed);

              // Top coping cap (+Y)
              pushVert(p1[0], parapetY, p1[1], 0, 1, 0, copingCol, segLen * 0.25, -0.35, styleId, h, 0.96, seed);
              pushVert(p0[0], parapetY, p0[1], 0, 1, 0, copingCol, 0, -0.35, styleId, h, 0.96, seed);
              pushVert(ip0x, parapetY, ip0z, 0, 1, 0, copingCol, 0, -0.45, styleId, h, 0.92, seed);
              pushVert(p1[0], parapetY, p1[1], 0, 1, 0, copingCol, segLen * 0.25, -0.35, styleId, h, 0.96, seed);
              pushVert(ip0x, parapetY, ip0z, 0, 1, 0, copingCol, 0, -0.45, styleId, h, 0.92, seed);
              pushVert(ip1x, parapetY, ip1z, 0, 1, 0, copingCol, segLen * 0.25, -0.45, styleId, h, 0.92, seed);

              // Inner parapet drop wall (facing inward)
              pushVert(ip0x, topY, ip0z, -nx, 0, -nz, parapetCol, 0, -0.15, styleId, h, 0.72, seed);
              pushVert(ip1x, topY, ip1z, -nx, 0, -nz, parapetCol, segLen * 0.25, -0.15, styleId, h, 0.72, seed);
              pushVert(ip1x, parapetY, ip1z, -nx, 0, -nz, parapetCol, segLen * 0.25, -0.25, styleId, h, 0.84, seed);
              pushVert(ip0x, topY, ip0z, -nx, 0, -nz, parapetCol, 0, -0.15, styleId, h, 0.72, seed);
              pushVert(ip1x, parapetY, ip1z, -nx, 0, -nz, parapetCol, segLen * 0.25, -0.25, styleId, h, 0.84, seed);
              pushVert(ip0x, parapetY, ip0z, -nx, 0, -nz, parapetCol, 0, -0.25, styleId, h, 0.84, seed);
            } else {
              pushVert(p0[0], topY, p0[1], nx, 0, nz, parapetCol, 0, -0.12, styleId, h, pAoTop, seed);
              pushVert(p1[0], topY, p1[1], nx, 0, nz, parapetCol, segLen * 0.25, -0.12, styleId, h, pAoTop, seed);
              pushVert(p1[0], parapetY, p1[1], nx, 0, nz, parapetCol, segLen * 0.25, -0.25, styleId, h, pAoTop, seed);
              pushVert(p0[0], topY, p0[1], nx, 0, nz, parapetCol, 0, -0.12, styleId, h, pAoTop, seed);
              pushVert(p1[0], parapetY, p1[1], nx, 0, nz, parapetCol, segLen * 0.25, -0.25, styleId, h, pAoTop, seed);
              pushVert(p0[0], parapetY, p0[1], nx, 0, nz, parapetCol, 0, -0.25, styleId, h, pAoTop, seed);

              pushVert(p0[0], parapetY, p0[1], 0, 1, 0, copingCol, 0, -0.35, styleId, h, 0.96, seed);
              pushVert(p1[0], parapetY, p1[1], 0, 1, 0, copingCol, segLen * 0.25, -0.35, styleId, h, 0.96, seed);
              pushVert(ip1x, parapetY, ip1z, 0, 1, 0, copingCol, segLen * 0.25, -0.45, styleId, h, 0.92, seed);
              pushVert(p0[0], parapetY, p0[1], 0, 1, 0, copingCol, 0, -0.35, styleId, h, 0.96, seed);
              pushVert(ip1x, parapetY, ip1z, 0, 1, 0, copingCol, segLen * 0.25, -0.45, styleId, h, 0.92, seed);
              pushVert(ip0x, parapetY, ip0z, 0, 1, 0, copingCol, 0, -0.45, styleId, h, 0.92, seed);

              pushVert(ip1x, topY, ip1z, -nx, 0, -nz, parapetCol, segLen * 0.25, -0.15, styleId, h, 0.72, seed);
              pushVert(ip0x, topY, ip0z, -nx, 0, -nz, parapetCol, 0, -0.15, styleId, h, 0.72, seed);
              pushVert(ip0x, parapetY, ip0z, -nx, 0, -nz, parapetCol, 0, -0.25, styleId, h, 0.84, seed);
              pushVert(ip1x, topY, ip1z, -nx, 0, -nz, parapetCol, segLen * 0.25, -0.15, styleId, h, 0.72, seed);
              pushVert(ip0x, parapetY, ip0z, -nx, 0, -nz, parapetCol, 0, -0.25, styleId, h, 0.84, seed);
              pushVert(ip1x, parapetY, ip1z, -nx, 0, -nz, parapetCol, segLen * 0.25, -0.25, styleId, h, 0.84, seed);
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
    return geom;
  }

  _buildMergedRoadsGeometry(roads) {
    if (!roads.length) return { roadGeom: null, sidewalkGeom: null };

    const rPos = [];
    const rNorm = [];
    const rUv = [];

    const swPos = [];
    const swNorm = [];
    const swUv = [];

    const pushQuad = (posArr, normArr, uvArr, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, u0, v0, u1, v1) => {
      // Quad A-B (start left-right) to D-C (end left-right) facing +Y
      posArr.push(ax, ay, az, dx, dy, dz, bx, by, bz);
      posArr.push(bx, by, bz, dx, dy, dz, cx, cy, cz);
      for (let k = 0; k < 6; k++) normArr.push(0, 1, 0);
      uvArr.push(u0, v0, u0, v1, u1, v0);
      uvArr.push(u1, v0, u0, v1, u1, v1);
    };

    for (const r of roads) {
      const pts = r.pts;
      if (!pts || pts.length < 2) continue;
      const fullW = r.width || 5.0;
      const hasSidewalk = fullW >= 9.2;
      const swW = hasSidewalk ? 1.85 : 0.0;
      const halfRoad = Math.max(1.4, (fullW - swW * 2) * 0.5);
      // Slight elevation priority by road width to avoid z-fighting at intersections
      const yBias = 0.03 + Math.min(0.04, fullW * 0.002);

      // Subdivide long segments so ribbons hug Shiroyama slopes cleanly
      const subPts = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const dist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const steps = Math.max(1, Math.ceil(dist / 12.0));
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          subPts.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
        }
      }

      // Compute mitered perpendicular vectors at each vertex
      const miters = [];
      for (let i = 0; i < subPts.length; i++) {
        const pPrev = subPts[Math.max(0, i - 1)];
        const pCur = subPts[i];
        const pNext = subPts[Math.min(subPts.length - 1, i + 1)];
        let tx = pNext[0] - pPrev[0];
        let tz = pNext[1] - pPrev[1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        // Left normal in XZ (+X right, +Z down): (-tz, tx)
        miters.push([-tz, tx]);
      }

      let vDist = 0;
      for (let i = 0; i < subPts.length - 1; i++) {
        const p0 = subPts[i];
        const p1 = subPts[i + 1];
        const m0 = miters[i];
        const m1 = miters[i + 1];
        const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        if (segLen < 0.05) continue;

        const y0 = this.terrain.getHeightAt(p0[0], p0[1]) + yBias;
        const y1 = this.terrain.getHeightAt(p1[0], p1[1]) + yBias;

        const lx0 = p0[0] + m0[0] * halfRoad;
        const lz0 = p0[1] + m0[1] * halfRoad;
        const rx0 = p0[0] - m0[0] * halfRoad;
        const rz0 = p0[1] - m0[1] * halfRoad;

        const lx1 = p1[0] + m1[0] * halfRoad;
        const lz1 = p1[1] + m1[1] * halfRoad;
        const rx1 = p1[0] - m1[0] * halfRoad;
        const rz1 = p1[1] - m1[1] * halfRoad;

        const v0 = vDist / 10.0;
        const v1 = (vDist + segLen) / 10.0;
        vDist += segLen;

        pushQuad(rPos, rNorm, rUv, rx0, y0, rz0, lx0, y0, lz0, lx1, y1, lz1, rx1, y1, rz1, 0, v0, 1, v1);

        if (hasSidewalk) {
          const swY0 = y0 + 0.09;
          const swY1 = y1 + 0.09;
          // Left sidewalk
          const slx0 = p0[0] + m0[0] * (halfRoad + swW);
          const slz0 = p0[1] + m0[1] * (halfRoad + swW);
          const slx1 = p1[0] + m1[0] * (halfRoad + swW);
          const slz1 = p1[1] + m1[1] * (halfRoad + swW);
          pushQuad(swPos, swNorm, swUv, lx0, swY0, lz0, slx0, swY0, slz0, slx1, swY1, slz1, lx1, swY1, lz1, 0, v0, 1, v1);

          // Right sidewalk
          const srx0 = p0[0] - m0[0] * (halfRoad + swW);
          const srz0 = p0[1] - m0[1] * (halfRoad + swW);
          const srx1 = p1[0] - m1[0] * (halfRoad + swW);
          const srz1 = p1[1] - m1[1] * (halfRoad + swW);
          pushQuad(swPos, swNorm, swUv, srx0, swY0, srz0, rx0, swY0, rz0, rx1, swY1, rz1, srx1, swY1, srz1, 0, v0, 1, v1);
        }
      }
    }

    let roadGeom = null;
    if (rPos.length) {
      roadGeom = new THREE.BufferGeometry();
      roadGeom.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
      roadGeom.setAttribute('normal', new THREE.Float32BufferAttribute(rNorm, 3));
      roadGeom.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
    }

    let sidewalkGeom = null;
    if (swPos.length) {
      sidewalkGeom = new THREE.BufferGeometry();
      sidewalkGeom.setAttribute('position', new THREE.Float32BufferAttribute(swPos, 3));
      sidewalkGeom.setAttribute('normal', new THREE.Float32BufferAttribute(swNorm, 3));
      sidewalkGeom.setAttribute('uv', new THREE.Float32BufferAttribute(swUv, 2));
    }

    return { roadGeom, sidewalkGeom };
  }

  _buildMergedSignageGeometry(signs) {
    if (!signs.length) return null;
    const pos = [];
    const norm = [];
    const uvs = [];

    const pushSignQuad = (cx, cy, cz, tx, tz, nx, nz, halfW, halfH, cellIdx) => {
      const col = cellIdx % 4;
      const row = Math.floor(cellIdx / 4);
      // CanvasTexture flips Y by default: row 0 (top of canvas) has v in [0.75, 1.0]
      const u0 = col * 0.25 + 0.005;
      const u1 = (col + 1) * 0.25 - 0.005;
      const v1 = 1.0 - row * 0.25 - 0.005;
      const v0 = 1.0 - (row + 1) * 0.25 + 0.005;

      const x0 = cx - tx * halfW;
      const z0 = cz - tz * halfW;
      const x1 = cx + tx * halfW;
      const z1 = cz + tz * halfW;
      const y0 = cy - halfH;
      const y1 = cy + halfH;

      pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1);
      pos.push(x0, y0, z0, x1, y1, z1, x0, y1, z0);
      for (let k = 0; k < 6; k++) norm.push(nx, 0, nz);
      uvs.push(u0, v0, u1, v0, u1, v1);
      uvs.push(u0, v0, u1, v1, u0, v1);
    };

    for (const s of signs) {
      const nx = s.nx;
      const nz = s.nz;
      // Tangent along wall facing viewer: (-nz, nx)
      const tx = -nz;
      const tz = nx;

      const pool = ZONE_SIGN_CELLS[s.zone] || ZONE_SIGN_CELLS.ekimae;
      const cellIdx = pool[Math.floor((s.seed * 991) % pool.length)];

      // 1. Flush storefront fascia sign above 1F entrance
      const halfW = Math.min(2.1, Math.max(1.1, s.w * 0.38));
      const halfH = 0.62;
      pushSignQuad(s.x, s.y, s.z, tx, tz, nx, nz, halfW, halfH, cellIdx);

      // 2. On taller buildings (> 9.5m), also add a vertical projecting sleeve sign (袖看板 / 垂れ幕)
      if (s.bh > 9.5 && s.seed > 0.32) {
        const vCell = s.seed > 0.76 ? 15 : pool[Math.floor((s.seed * 313) % pool.length)];
        const px = s.x + nx * 0.62 + tx * (halfW + 0.35);
        const pz = s.z + nz * 0.62 + tz * (halfW + 0.35);
        const py = s.y + Math.min(4.2, s.bh * 0.32);
        // Perpendicular projecting sign visible down the street!
        pushSignQuad(px, py, pz, nx, nz, -tx, -tz, 0.48, 1.55, vCell);
      }
    }

    if (!pos.length) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return geom;
  }
}
