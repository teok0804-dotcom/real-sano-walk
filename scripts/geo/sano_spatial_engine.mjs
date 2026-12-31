#!/usr/bin/env node
/**
 * Precision Geospatial & Shop-Location Verification Engine for Real Sano Walk.
 *
 * Uses 100% free open-source geospatial libraries:
 *   - proj4            : JGD2011 Plane Rectangular CS IX (EPSG:6677) vs local meter projection
 *   - @turf/turf       : Exact polygon area, point-in-polygon, nearest road segment, bearing/normals
 *   - rbush            : Fast 2D R-tree over all 6,501 BldA footprints & road segments
 *   - @mapbox/tilebelt : z18 ortho18 tile/pixel lookup
 *   - polygon-clipping : Duplicate / overlapping footprint detection
 *   - GSI Address API  : Cached free Japanese Government geocoder (msearch.gsi.go.jp)
 *
 * CLI:
 *   node scripts/geo/sano_spatial_engine.mjs --audit
 *   node scripts/geo/sano_spatial_engine.mjs --audit --json
 *   node scripts/geo/sano_spatial_engine.mjs --geocode "栃木県佐野市高砂町1"
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import proj4Pkg from 'proj4';
import * as turf from '@turf/turf';
import RBushPkg from 'rbush';
import * as tilebeltPkg from '@mapbox/tilebelt';
import polygonClippingPkg from 'polygon-clipping';

const proj4 = typeof proj4Pkg === 'function' ? proj4Pkg : proj4Pkg.default;
const RBush = typeof RBushPkg === 'function' ? RBushPkg : RBushPkg.default;
const tilebelt = tilebeltPkg.pointToTile ? tilebeltPkg : tilebeltPkg.default;
const polygonClipping = polygonClippingPkg.intersection
  ? polygonClippingPkg
  : polygonClippingPkg.default;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, '../..');
export const DATA_DIR = path.join(PROJECT_ROOT, 'public/data');
export const CACHE_DIR = path.join(PROJECT_ROOT, 'scripts/.cache');
export const ORTHO18_DIR = path.join(CACHE_DIR, 'ortho18');
export const GSI_CACHE_PATH = path.join(CACHE_DIR, 'gsi_geocoder_cache.json');
export const GSI_ADDRESS_SEARCH_URL = 'https://msearch.gsi.go.jp/address-search/AddressSearch';

// Must match scripts/build_sano_data.py exactly
export const ORIGIN_LAT = 36.3162;
export const ORIGIN_LON = 139.57895;
export const METERS_PER_LAT = 110963.6;
export const METERS_PER_LON = Math.cos((ORIGIN_LAT * Math.PI) / 180) * 111319.49;

export const ORTHO_ZOOM = 18;
export const ORTHO_TILE_SIZE = 256;

// JGD2011 / Japan Plane Rectangular CS IX (Tochigi, Tokyo, etc.)
export const EPSG_4326 = 'EPSG:4326';
export const EPSG_6677 = 'EPSG:6677';
export const EPSG_6677_LON0_DEG = 139 + 50 / 60; // 139°50'00"E
export const EPSG_6677_LAT0_DEG = 36.0;
export const EPSG_6677_SCALE_FACTOR = 0.9999;
export const EPSG_6677_DEF =
  '+proj=tmerc +lat_0=36 +lon_0=139.8333333333333 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs +type=crs';

proj4.defs(EPSG_6677, EPSG_6677_DEF);

const to6677 = proj4(EPSG_4326, EPSG_6677);
const from6677 = proj4(EPSG_6677, EPSG_4326);

const [ORIGIN_E6677, ORIGIN_N6677] = to6677.forward([ORIGIN_LON, ORIGIN_LAT]);

// First-order meridian convergence gamma = (lon - lon0) * sin(lat)
// Exact numerical convergence at the origin from projecting a small true-north offset.
const [, northEpsLat] = [ORIGIN_LON, ORIGIN_LAT + 0.001];
const [nEpsE, nEpsN] = to6677.forward([ORIGIN_LON, northEpsLat]);
export const ORIGIN_CONVERGENCE_RAD = Math.atan2(nEpsE - ORIGIN_E6677, nEpsN - ORIGIN_N6677);
export const ORIGIN_CONVERGENCE_DEG = (ORIGIN_CONVERGENCE_RAD * 180) / Math.PI;

/**
 * Local flat-Earth conversion matching scripts/build_sano_data.py::latlon_to_xz.
 * Right-handed Three.js meters: +X = East, +Z = South (-Z = North).
 */
export function latLonToLocalXZ(lat, lon) {
  return {
    x: (lon - ORIGIN_LON) * METERS_PER_LON,
    z: (ORIGIN_LAT - lat) * METERS_PER_LAT,
  };
}

/**
 * Inverse of latLonToLocalXZ.
 */
export function localXZToLatLon(x, z) {
  return {
    lat: ORIGIN_LAT - z / METERS_PER_LAT,
    lon: ORIGIN_LON + x / METERS_PER_LON,
  };
}

/**
 * Exact JGD2011 Plane Rectangular CS IX (EPSG:6677) forward projection.
 * Note: proj4 uses [lon, lat] -> [Easting, Northing].
 */
export function latLonToEpsg6677(lat, lon) {
  const [easting, northing] = to6677.forward([lon, lat]);
  return { easting, northing };
}

/**
 * Exact inverse from EPSG:6677 [easting, northing] to WGS84/JGD2011 [lat, lon].
 */
export function epsg6677ToLatLon(easting, northing) {
  const [lon, lat] = from6677.forward([easting, northing]);
  return { lat, lon };
}

/**
 * Convert WGS84 (lat, lon) into Three.js local meters (+X=East, +Z=South)
 * via EPSG:6677, returning BOTH:
 *   - rawGrid      : direct (dE, -dN) aligned to Zone IX central meridian (includes convergence)
 *   - tangentPlane : rotated by ORIGIN_CONVERGENCE_RAD to align to true geodetic East/North
 */
export function latLonToEpsg6677LocalXZ(lat, lon) {
  const { easting, northing } = latLonToEpsg6677(lat, lon);
  const dE = easting - ORIGIN_E6677;
  const dN = northing - ORIGIN_N6677;

  // Rotate grid vector (dE, dN) into true geodetic (East, North) at origin.
  // Since grid North is tilted west of true North (gamma > 0 in Sano, west of 139°50'E in NH),
  // rotating the grid vector by gamma maps grid axes back onto true geodetic (E, N).
  const cosG = Math.cos(ORIGIN_CONVERGENCE_RAD);
  const sinG = Math.sin(ORIGIN_CONVERGENCE_RAD);
  const trueE = dE * cosG - dN * sinG;
  const trueN = dE * sinG + dN * cosG;

  return {
    easting,
    northing,
    rawGrid: { x: dE, z: -dN },
    tangentPlane: { x: trueE, z: -trueN },
    convergenceRad: ORIGIN_CONVERGENCE_RAD,
    convergenceDeg: ORIGIN_CONVERGENCE_DEG,
  };
}

/**
 * Quantify drift between build_sano_data.py's local linear projection and EPSG:6677.
 */
export function compareProjections(lat, lon) {
  const local = latLonToLocalXZ(lat, lon);
  const p6677 = latLonToEpsg6677LocalXZ(lat, lon);
  const rawGridDriftM = Math.hypot(local.x - p6677.rawGrid.x, local.z - p6677.rawGrid.z);
  const tangentDriftM = Math.hypot(local.x - p6677.tangentPlane.x, local.z - p6677.tangentPlane.z);
  return {
    lat,
    lon,
    local,
    epsg6677: { easting: p6677.easting, northing: p6677.northing },
    rawGrid: p6677.rawGrid,
    tangentPlane: p6677.tangentPlane,
    rawGridDriftM,
    tangentDriftM,
    rawDxM: local.x - p6677.rawGrid.x,
    rawDzM: local.z - p6677.rawGrid.z,
    tangentDxM: local.x - p6677.tangentPlane.x,
    tangentDzM: local.z - p6677.tangentPlane.z,
  };
}

/**
 * Quantify projection drift across the entire Sano walkable bounding box.
 */
export function quantifyBoundsProjectionDrift(bounds = { xMin: -820.7, xMax: 470.9, zMin: -510.4, zMax: 821.1 }) {
  const xMid = 0.5 * (bounds.xMin + bounds.xMax);
  const zMid = 0.5 * (bounds.zMin + bounds.zMax);
  const testPoints = [
    { label: 'origin_station_south', x: 0, z: 0 },
    { label: 'nw_corner', x: bounds.xMin, z: bounds.zMin },
    { label: 'ne_corner', x: bounds.xMax, z: bounds.zMin },
    { label: 'sw_corner', x: bounds.xMin, z: bounds.zMax },
    { label: 'se_corner', x: bounds.xMax, z: bounds.zMax },
    { label: 'north_mid', x: xMid, z: bounds.zMin },
    { label: 'south_mid', x: xMid, z: bounds.zMax },
    { label: 'west_mid', x: bounds.xMin, z: zMid },
    { label: 'east_mid', x: bounds.xMax, z: zMid },
    { label: 'city_hall_approx', x: -60.72, z: 198.51 },
    { label: 'yakuyoke_daishi_approx', x: -650.0, z: 580.0 },
  ];

  const samples = testPoints.map((pt) => {
    const { lat, lon } = localXZToLatLon(pt.x, pt.z);
    return {
      label: pt.label,
      ...compareProjections(lat, lon),
    };
  });

  const rawDrifts = samples.map((s) => s.rawGridDriftM);
  const tanDrifts = samples.map((s) => s.tangentDriftM);
  const worstRaw = samples.reduce((a, b) => (b.rawGridDriftM > a.rawGridDriftM ? b : a));
  const worstTan = samples.reduce((a, b) => (b.tangentDriftM > a.tangentDriftM ? b : a));

  return {
    origin: {
      lat: ORIGIN_LAT,
      lon: ORIGIN_LON,
      epsg6677Easting: round(ORIGIN_E6677, 4),
      epsg6677Northing: round(ORIGIN_N6677, 4),
      meridianConvergenceDeg: round(ORIGIN_CONVERGENCE_DEG, 5),
      scaleFactor: EPSG_6677_SCALE_FACTOR,
    },
    maxRawGridDriftM: round(Math.max(...rawDrifts), 4),
    meanRawGridDriftM: round(rawDrifts.reduce((a, b) => a + b, 0) / rawDrifts.length, 4),
    worstRawPoint: worstRaw.label,
    maxTangentDriftM: round(Math.max(...tanDrifts), 4),
    meanTangentDriftM: round(tanDrifts.reduce((a, b) => a + b, 0) / tanDrifts.length, 4),
    worstTangentPoint: worstTan.label,
    samples: samples.map((s) => ({
      label: s.label,
      lat: round(s.lat, 6),
      lon: round(s.lon, 6),
      rawGridDriftM: round(s.rawGridDriftM, 4),
      tangentDriftM: round(s.tangentDriftM, 4),
      rawDxM: round(s.rawDxM, 4),
      rawDzM: round(s.rawDzM, 4),
      tangentDxM: round(s.tangentDxM, 4),
      tangentDzM: round(s.tangentDzM, 4),
    })),
  };
}

/**
 * z18 ortho18 tile & pixel lookup using @mapbox/tilebelt.
 */
export function latLonToOrtho18(lat, lon, orthoDir = ORTHO18_DIR) {
  const [xFrac, yFrac, z] = tilebelt.pointToTileFraction(lon, lat, ORTHO_ZOOM);
  const tx = Math.floor(xFrac);
  const ty = Math.floor(yFrac);
  const px = (xFrac - tx) * ORTHO_TILE_SIZE;
  const py = (yFrac - ty) * ORTHO_TILE_SIZE;
  const tileKey = `${tx}_${ty}`;
  const tilePath = path.join(orthoDir, `${tileKey}.jpg`);
  const bbox = tilebelt.tileToBBOX([tx, ty, z]); // [minLon, minLat, maxLon, maxLat]
  return {
    z,
    tx,
    ty,
    px: round(px, 2),
    py: round(py, 2),
    pixelX: Math.min(ORTHO_TILE_SIZE - 1, Math.max(0, Math.floor(px))),
    pixelY: Math.min(ORTHO_TILE_SIZE - 1, Math.max(0, Math.floor(py))),
    tileKey,
    tilePath,
    exists: fs.existsSync(tilePath),
    bbox,
  };
}

export function localXZToOrtho18(x, z, orthoDir = ORTHO18_DIR) {
  const { lat, lon } = localXZToLatLon(x, z);
  return { ...latLonToOrtho18(lat, lon, orthoDir), lat, lon };
}

export function ortho18PixelToLatLon(tx, ty, px, py, z = ORTHO_ZOOM) {
  const n = 2 ** z;
  const lon = ((tx + px / ORTHO_TILE_SIZE) / n) * 360.0 - 180.0;
  const latRad = Math.atan(Math.sinh(Math.PI * (1.0 - (2.0 * (ty + py / ORTHO_TILE_SIZE)) / n)));
  return { lat: (latRad * 180.0) / Math.PI, lon };
}

// ---------------------------------------------------------------------------
// Polygon / Geometry Helpers
// ---------------------------------------------------------------------------

function round(n, digits = 3) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/**
 * Signed area in local (x, z) plane. Positive matches build_sano_data.py orient=+1.
 */
export function signedAreaXZ(pts) {
  let s = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % n];
    s += p0[0] * p1[1] - p1[0] * p0[1];
  }
  return 0.5 * s;
}

function isSamePt(a, b, eps = 1e-9) {
  return Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;
}

/**
 * Strip duplicate closing vertex if present, returning clean open ring [[x, z], ...].
 */
export function openRing(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return [];
  const out = pts.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (out.length > 3 && isSamePt(out[0], out[out.length - 1])) {
    out.pop();
  }
  return out;
}

/**
 * Close ring for GeoJSON / turf / polygon-clipping.
 */
export function closeRing(pts) {
  const ring = openRing(pts);
  if (ring.length < 3) return [];
  return [...ring, [ring[0][0], ring[0][1]]];
}

export function ringToTurfPolygonLL(pts) {
  const ring = closeRing(pts);
  if (ring.length < 4) return null;
  const llRing = ring.map(([x, z]) => {
    const { lat, lon } = localXZToLatLon(x, z);
    return [lon, lat];
  });
  return turf.polygon([llRing]);
}

export function ringBBoxXZ(pts) {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

/**
 * Outward normal matching scripts/build_sano_data.py::compute_front_edge_idx.
 * In (+X=East, +Z=South), positive signed area => orient = +1, normal = (dz/len, -dx/len).
 */
export function computeEdgeNormalsXZ(pts) {
  const ring = openRing(pts);
  const n = ring.length;
  if (n < 3) return [];
  const sarea = signedAreaXZ(ring);
  const orient = sarea >= 0 ? 1 : -1;
  const edges = [];
  for (let i = 0; i < n; i++) {
    const p0 = ring[i];
    const p1 = ring[(i + 1) % n];
    const dx = p1[0] - p0[0];
    const dz = p1[1] - p0[1];
    const len = Math.hypot(dx, dz);
    const nx = len > 1e-6 ? (dz / len) * orient : 0;
    const nz = len > 1e-6 ? (-dx / len) * orient : 0;
    edges.push({
      index: i,
      p0,
      p1,
      midX: 0.5 * (p0[0] + p1[0]),
      midZ: 0.5 * (p0[1] + p1[1]),
      len,
      nx,
      nz,
      yaw: Math.atan2(nx, nz),
    });
  }
  return edges;
}

/**
 * Exact point-to-segment distance in local XZ meters.
 */
export function pointToSegmentXZ(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  let t = 0;
  if (lenSq > 1e-12) {
    t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  }
  const qx = ax + t * vx;
  const qz = az + t * vz;
  return { qx, qz, t, dist: Math.hypot(px - qx, pz - qz) };
}

/**
 * Exact distance from point (x, z) to polygon boundary (0 if inside polygon).
 */
export function pointToPolygonDistanceXZ(x, z, pts, turfPolyLL = null) {
  const ring = openRing(pts);
  if (ring.length < 3) return { dist: Infinity, inside: false, qx: x, qz: z };
  const poly = turfPolyLL || ringToTurfPolygonLL(ring);
  const { lat, lon } = localXZToLatLon(x, z);
  const inside = poly ? turf.booleanPointInPolygon(turf.point([lon, lat]), poly) : false;
  if (inside) return { dist: 0, inside: true, qx: x, qz: z };

  let best = { dist: Infinity, qx: x, qz: z };
  for (let i = 0; i < ring.length; i++) {
    const p0 = ring[i];
    const p1 = ring[(i + 1) % ring.length];
    const hit = pointToSegmentXZ(x, z, p0[0], p0[1], p1[0], p1[1]);
    if (hit.dist < best.dist) best = { dist: hit.dist, qx: hit.qx, qz: hit.qz };
  }
  return { ...best, inside: false };
}

/**
 * Compute area of polygon-clipping MultiPolygon output in local m².
 */
export function multiPolygonAreaXZ(mp) {
  if (!Array.isArray(mp) || mp.length === 0) return 0;
  let total = 0;
  for (const poly of mp) {
    for (let r = 0; r < poly.length; r++) {
      const ring = poly[r];
      const a = Math.abs(signedAreaXZ(ring));
      total += r === 0 ? a : -a; // outer ring positive, holes subtracted
    }
  }
  return Math.max(0, total);
}

/**
 * Segment-segment intersection test in 2D XZ.
 */
function segmentsIntersectXZ(ax, az, bx, bz, cx, cz, dx, dz) {
  const cross = (ux, uz, vx, vz) => ux * vz - uz * vx;
  const d1 = cross(dx - cx, dz - cz, ax - cx, az - cz);
  const d2 = cross(dx - cx, dz - cz, bx - cx, bz - cz);
  const d3 = cross(bx - ax, bz - az, cx - ax, cz - az);
  const d4 = cross(bx - ax, bz - az, dx - ax, dz - az);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

/**
 * Parse exported HERO_IDS array and inline comments from corridorEkimae.js / corridorReiheishi.js.
 * Uses static parsing so Node scripts never need browser globals or Three.js DOM shims.
 */
export function parseCorridorHeroIds(filePath, exportName) {
  if (!fs.existsSync(filePath)) return [];
  const src = fs.readFileSync(filePath, 'utf8');
  const re = new RegExp(`export\\s+const\\s+${exportName}\\s*=\\s*\\[([\\s\\S]*?)\\];`);
  const match = src.match(re);
  if (!match) return [];
  const items = [];
  for (const line of match[1].split('\n')) {
    const lm = line.match(/^\s*(\d+)\s*,?\s*(?:\/\/\s*(.*))?$/);
    if (lm) {
      const label = (lm[2] || '').trim();
      const isSuppressPlaceholder = /suppress|重複|抑止/i.test(label);
      items.push({
        id: Number(lm[1]),
        label,
        isSuppressPlaceholder,
      });
    }
  }
  return items;
}

// ---------------------------------------------------------------------------
// Cached Free Japanese Government GSI Address Search Helper
// ---------------------------------------------------------------------------

export function loadGsiCache(cachePath = GSI_CACHE_PATH) {
  try {
    if (fs.existsSync(cachePath)) {
      const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (raw && typeof raw === 'object') return raw;
    }
  } catch {
    // Ignore corrupt cache and rebuild cleanly
  }
  return {};
}

export function saveGsiCache(cache, cachePath = GSI_CACHE_PATH) {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  const tmpPath = `${cachePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cache, null, 2), 'utf8');
  fs.renameSync(tmpPath, cachePath);
}

function enrichGsiFeatures(features) {
  if (!Array.isArray(features)) return [];
  return features
    .filter((f) => f && f.geometry && Array.isArray(f.geometry.coordinates))
    .map((f) => {
      const [lon, lat] = f.geometry.coordinates;
      const local = latLonToLocalXZ(lat, lon);
      const p6677 = latLonToEpsg6677(lat, lon);
      return {
        title: f.properties?.title || '',
        dataSource: f.properties?.dataSource || 'gsi',
        lat: round(lat, 7),
        lon: round(lon, 7),
        x: round(local.x, 2),
        z: round(local.z, 2),
        epsg6677: {
          easting: round(p6677.easting, 3),
          northing: round(p6677.northing, 3),
        },
      };
    });
}

/**
 * Geocode a Japanese address using GSI Address Search API (free, no API key),
 * caching responses in scripts/.cache/gsi_geocoder_cache.json.
 */
export async function geocodeGsiAddress(query, options = {}) {
  const {
    cachePath = GSI_CACHE_PATH,
    offlineOnly = false,
    forceRefresh = false,
    timeoutMs = 12000,
    fetchImpl = globalThis.fetch,
    cacheObject = null,
  } = options;

  const key = String(query || '').trim();
  if (!key) return { query: key, cached: false, results: [], bestMatch: null };

  const cache = cacheObject || loadGsiCache(cachePath);
  if (!forceRefresh && Object.prototype.hasOwnProperty.call(cache, key)) {
    const raw = cache[key];
    const results = enrichGsiFeatures(Array.isArray(raw) ? raw : raw.features || []);
    return {
      query: key,
      cached: true,
      fetchedAt: Array.isArray(raw) ? null : raw.fetchedAt || null,
      results,
      bestMatch: results[0] || null,
    };
  }

  if (offlineOnly) {
    return { query: key, cached: false, offlineMiss: true, results: [], bestMatch: null };
  }

  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch is not available in this runtime');
  }

  const url = `${GSI_ADDRESS_SEARCH_URL}?q=${encodeURIComponent(key)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'RealSanoWalkSpatialAudit/1.0' },
    });
    if (!res.ok) {
      return {
        query: key,
        cached: false,
        error: `HTTP ${res.status}`,
        results: [],
        bestMatch: null,
      };
    }
    const features = await res.json();
    cache[key] = {
      fetchedAt: new Date().toISOString(),
      features: Array.isArray(features) ? features : [],
    };
    if (!cacheObject) saveGsiCache(cache, cachePath);

    const results = enrichGsiFeatures(features);
    return {
      query: key,
      cached: false,
      results,
      bestMatch: results[0] || null,
    };
  } catch (err) {
    return {
      query: key,
      cached: false,
      error: String(err?.message || err),
      results: [],
      bestMatch: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Main Spatial Engine (rbush + @turf/turf + polygon-clipping)
// ---------------------------------------------------------------------------

export function loadProjectData(dataDir = DATA_DIR) {
  const core = JSON.parse(fs.readFileSync(path.join(dataDir, 'chunks_core.json'), 'utf8'));
  const rest = JSON.parse(fs.readFileSync(path.join(dataDir, 'chunks_rest.json'), 'utf8'));
  const poisJson = JSON.parse(fs.readFileSync(path.join(dataDir, 'sano_pois.json'), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(dataDir, 'meta.json'), 'utf8'));

  const ekimaeHeroes = parseCorridorHeroIds(
    path.join(PROJECT_ROOT, 'src/world/corridorEkimae.js'),
    'EKIMAE_CORRIDOR_HERO_IDS',
  );
  const reiheishiHeroes = parseCorridorHeroIds(
    path.join(PROJECT_ROOT, 'src/world/corridorReiheishi.js'),
    'REIHEISHI_CORRIDOR_HERO_IDS',
  );

  return {
    chunksCore: core,
    chunksRest: rest,
    chunksAll: { ...core, ...rest },
    pois: poisJson.pois || [],
    poisVersion: poisJson.version ?? 1,
    meta,
    ekimaeHeroes,
    reiheishiHeroes,
  };
}

export function createSanoSpatialEngine(options = {}) {
  const data = options.data || loadProjectData(options.dataDir || DATA_DIR);
  const { chunksCore, chunksRest, chunksAll, pois, meta, ekimaeHeroes, reiheishiHeroes } = data;

  const buildingTree = new RBush();
  const roadTree = new RBush();
  const buildingById = new Map();
  const poiById = new Map();
  const heroInfoById = new Map();
  const buildings = [];
  const roads = [];
  const roadSegments = [];

  for (const h of ekimaeHeroes || []) {
    heroInfoById.set(h.id, { id: h.id, source: 'corridorEkimae.js', label: h.label });
  }
  for (const h of reiheishiHeroes || []) {
    heroInfoById.set(h.id, { id: h.id, source: 'corridorReiheishi.js', label: h.label });
  }

  for (const poi of pois || []) {
    poiById.set(poi.id, poi);
  }

  const buildingItems = [];
  for (const [chunkKey, chunk] of Object.entries(chunksAll)) {
    const isCore = Object.prototype.hasOwnProperty.call(chunksCore, chunkKey);
    for (const b of chunk.buildings || []) {
      const ring = openRing(b.pts);
      if (ring.length < 3) continue;
      const bbox = ringBBoxXZ(ring);
      const item = {
        minX: bbox.minX,
        minY: bbox.minZ,
        maxX: bbox.maxX,
        maxY: bbox.maxZ,
        b,
        chunkKey,
        isCore,
        ring,
        closedRing: [...ring, [ring[0][0], ring[0][1]]],
        localAreaM2: Math.abs(signedAreaXZ(ring)),
        turfPolyLL: null, // lazily constructed
      };
      buildingItems.push(item);
      buildings.push(item);
      buildingById.set(b.id, item);
    }

    for (const r of chunk.roads || []) {
      const roadIdx = roads.length;
      roads.push({ ...r, chunkKey, isCore, roadIdx });
      const pts = r.pts || [];
      const halfW = (r.width || 4.0) * 0.5;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const c = pts[i + 1];
        if (!Array.isArray(a) || !Array.isArray(c)) continue;
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len < 0.05) continue;
        roadSegments.push({
          minX: Math.min(a[0], c[0]) - halfW,
          minY: Math.min(a[1], c[1]) - halfW,
          maxX: Math.max(a[0], c[0]) + halfW,
          maxY: Math.max(a[1], c[1]) + halfW,
          roadIdx,
          segIdx: i,
          ax: a[0],
          az: a[1],
          bx: c[0],
          bz: c[1],
          width: r.width || 4.0,
          cat: r.cat || '',
          lanes: r.lanes || 1,
          hasSidewalk: Boolean(r.hasSidewalk),
          len,
          chunkKey,
        });
      }
    }
  }

  buildingTree.load(buildingItems);
  roadTree.load(roadSegments);

  function ensureTurfPoly(item) {
    if (!item.turfPolyLL) {
      item.turfPolyLL = ringToTurfPolygonLL(item.ring);
    }
    return item.turfPolyLL;
  }

  function queryBuildingsInBBox(minX, minZ, maxX, maxZ) {
    return buildingTree.search({ minX, minY: minZ, maxX, maxY: maxZ });
  }

  function queryRoadsInBBox(minX, minZ, maxX, maxZ) {
    return roadTree.search({ minX, minY: minZ, maxX, maxY: maxZ });
  }

  function findContainingBuildings(x, z) {
    const candidates = queryBuildingsInBBox(x, z, x, z);
    const pt = turf.point([localXZToLatLon(x, z).lon, localXZToLatLon(x, z).lat]);
    return candidates.filter((item) => {
      const poly = ensureTurfPoly(item);
      return poly ? turf.booleanPointInPolygon(pt, poly) : false;
    });
  }

  function findNearestBuilding(x, z, radiusM = 30) {
    const candidates = queryBuildingsInBBox(x - radiusM, z - radiusM, x + radiusM, z + radiusM);
    let best = null;
    for (const item of candidates) {
      const dInfo = pointToPolygonDistanceXZ(x, z, item.ring, ensureTurfPoly(item));
      const centroidDist = Math.hypot(x - item.b.cx, z - item.b.cz);
      if (!best || dInfo.dist < best.distM || (dInfo.dist === best.distM && centroidDist < best.centroidDistM)) {
        best = {
          item,
          b: item.b,
          distM: dInfo.dist,
          inside: dInfo.inside,
          centroidDistM: centroidDist,
          qx: dInfo.qx,
          qz: dInfo.qz,
        };
      }
    }
    return best;
  }

  function findNearestRoad(x, z, radiusM = 60, { minWidth = 0 } = {}) {
    const candidates = queryRoadsInBBox(x - radiusM, z - radiusM, x + radiusM, z + radiusM);
    if (candidates.length === 0) return null;

    const { lat, lon } = localXZToLatLon(x, z);
    const queryPt = turf.point([lon, lat]);
    let best = null;

    for (const seg of candidates) {
      if (seg.width < minWidth) continue;
      // Fast local XZ distance to pre-filter before calling turf.nearestPointOnLine
      const hit = pointToSegmentXZ(x, z, seg.ax, seg.az, seg.bx, seg.bz);
      const edgeDist = Math.max(0, hit.dist - seg.width * 0.5);
      if (best && hit.dist > best.centerDistM + 0.5) continue;

      const aLL = localXZToLatLon(seg.ax, seg.az);
      const bLL = localXZToLatLon(seg.bx, seg.bz);
      const line = turf.lineString([
        [aLL.lon, aLL.lat],
        [bLL.lon, bLL.lat],
      ]);
      const snapped = turf.nearestPointOnLine(line, queryPt, { units: 'meters' });
      const geodesicDistM = snapped.properties.dist ?? turf.distance(queryPt, snapped, { units: 'meters' });
      const [sLon, sLat] = snapped.geometry.coordinates;
      const snappedXZ = latLonToLocalXZ(sLat, sLon);

      if (!best || geodesicDistM < best.geodesicDistM) {
        best = {
          seg,
          qx: snappedXZ.x,
          qz: snappedXZ.z,
          geodesicDistM,
          centerDistM: hit.dist,
          edgeDistM: edgeDist,
          dirToRoadX: hit.dist > 1e-6 ? (snappedXZ.x - x) / Math.hypot(snappedXZ.x - x, snappedXZ.z - z) : 0,
          dirToRoadZ: hit.dist > 1e-6 ? (snappedXZ.z - z) / Math.hypot(snappedXZ.x - x, snappedXZ.z - z) : 0,
        };
      }
    }
    return best;
  }

  function computeBuildingGeometryMetrics(bOrId) {
    const item = typeof bOrId === 'object' ? buildingById.get(bOrId.id) || null : buildingById.get(bOrId);
    const ring = item ? item.ring : openRing(bOrId?.pts);
    const poly = item ? ensureTurfPoly(item) : ringToTurfPolygonLL(ring);
    const turfAreaM2 = poly ? turf.area(poly) : 0;
    const localAreaM2 = Math.abs(signedAreaXZ(ring));
    const centroid = poly ? turf.centroid(poly) : null;
    const [cLon, cLat] = centroid ? centroid.geometry.coordinates : [ORIGIN_LON, ORIGIN_LAT];
    const cXZ = latLonToLocalXZ(cLat, cLon);
    return {
      turfAreaM2: round(turfAreaM2, 3),
      localAreaM2: round(localAreaM2, 3),
      areaDiffM2: round(Math.abs(turfAreaM2 - localAreaM2), 4),
      centroidXZ: { x: round(cXZ.x, 3), z: round(cXZ.z, 3) },
      centroidLL: { lat: round(cLat, 7), lon: round(cLon, 7) },
      bboxXZ: ringBBoxXZ(ring),
      edges: computeEdgeNormalsXZ(ring),
    };
  }

  /**
   * Determine the outward street-facing edge (frontEdge) and building yaw using @turf/turf
   * nearest-road lookup and outward edge normals matching build_sano_data.py.
   */
  function computeFrontEdgeAndYaw(bOrId, explicitTarget = null) {
    const item = typeof bOrId === 'object' ? buildingById.get(bOrId.id) || null : buildingById.get(bOrId);
    const b = item ? item.b : bOrId;
    const ring = item ? item.ring : openRing(b?.pts);
    const edges = computeEdgeNormalsXZ(ring);
    if (edges.length === 0) return null;

    const nearestRoad = explicitTarget
      ? null
      : findNearestRoad(b.cx, b.cz, 60);
    const tx = explicitTarget ? explicitTarget.x : nearestRoad ? nearestRoad.qx : b.cx;
    const tz = explicitTarget ? explicitTarget.z : nearestRoad ? nearestRoad.qz : b.cz - 10;

    let best = null;
    for (const e of edges) {
      if (e.len < 0.8) continue;
      const vx = tx - e.midX;
      const vz = tz - e.midZ;
      const d = Math.hypot(vx, vz);
      const dot = d > 1e-6 ? e.nx * (vx / d) + e.nz * (vz / d) : 1;
      // Favor close, outward-facing substantial facade edges (similar to build_sano_data.py)
      const score = d + (e.len < 3.2 ? 4.0 : 0) - dot * 3.0;
      if (!best || score < best.score) {
        best = { ...e, distToTargetM: d, dot, score };
      }
    }

    if (!best) best = { ...edges[0], distToTargetM: 0, dot: 0, score: 0 };
    return {
      frontEdge: best.index,
      nx: round(best.nx, 4),
      nz: round(best.nz, 4),
      yaw: round(best.yaw, 4),
      edgeMidX: round(best.midX, 2),
      edgeMidZ: round(best.midZ, 2),
      edgeLen: round(best.len, 2),
      facingDot: round(best.dot, 4),
      nearestRoad,
    };
  }

  /**
   * Detect overlapping/duplicate building footprints across the entire dataset
   * using rbush broad-phase + polygon-clipping exact intersection.
   */
  function detectOverlappingFootprints({
    minAreaM2 = 1.0,
    minOverlapFraction = 0.15,
    duplicateFraction = 0.45,
    onlyInteresting = false,
  } = {}) {
    const overlaps = [];
    const checked = new Set();

    for (const a of buildings) {
      if (onlyInteresting && !a.b.poiId && !heroInfoById.has(a.b.id)) continue;
      const candidates = buildingTree.search({
        minX: a.minX,
        minY: a.minY,
        maxX: a.maxX,
        maxY: a.maxY,
      });

      for (const bItem of candidates) {
        if (bItem.b.id <= a.b.id && !onlyInteresting) continue;
        if (bItem.b.id === a.b.id) continue;
        const pairKey = a.b.id < bItem.b.id ? `${a.b.id}_${bItem.b.id}` : `${bItem.b.id}_${a.b.id}`;
        if (checked.has(pairKey)) continue;
        checked.add(pairKey);

        try {
          const inter = polygonClipping.intersection([a.closedRing], [bItem.closedRing]);
          if (!inter || inter.length === 0) continue;
          const interArea = multiPolygonAreaXZ(inter);
          const minArea = Math.min(a.localAreaM2, bItem.localAreaM2);
          if (interArea < minAreaM2 || minArea <= 0) continue;
          const overlapFraction = interArea / minArea;
          if (overlapFraction < minOverlapFraction) continue;
          const unionArea = a.localAreaM2 + bItem.localAreaM2 - interArea;
          const iou = unionArea > 0 ? interArea / unionArea : 0;
          const involvesPoi = Boolean(a.b.poiId || bItem.b.poiId);
          const involvesHero = heroInfoById.has(a.b.id) || heroInfoById.has(bItem.b.id);

          overlaps.push({
            idA: a.b.id,
            idB: bItem.b.id,
            nameA: a.b.name || heroInfoById.get(a.b.id)?.label || '',
            nameB: bItem.b.name || heroInfoById.get(bItem.b.id)?.label || '',
            areaA: round(a.localAreaM2, 2),
            areaB: round(bItem.localAreaM2, 2),
            overlapAreaM2: round(interArea, 2),
            overlapFraction: round(overlapFraction, 3),
            iou: round(iou, 3),
            kind: overlapFraction >= duplicateFraction ? 'duplicate' : 'partial_overlap',
            involvesPoi,
            involvesHero,
            chunkA: a.chunkKey,
            chunkB: bItem.chunkKey,
            cx: round(0.5 * (a.b.cx + bItem.b.cx), 2),
            cz: round(0.5 * (a.b.cz + bItem.b.cz), 2),
          });
        } catch {
          // Skip rare degenerate self-intersecting rings cleanly
        }
      }
    }

    overlaps.sort((x, y) => y.overlapFraction - x.overlapFraction || y.overlapAreaM2 - x.overlapAreaM2);
    return overlaps;
  }

  /**
   * Detect buildings whose footprint polygon actually intersects a road centerline segment.
   */
  function detectRoadOverlaps({ onlyPoiOrHero = false } = {}) {
    const hits = [];
    const targetBuildings = onlyPoiOrHero
      ? buildings.filter((it) => it.b.poiId || heroInfoById.has(it.b.id))
      : buildings;

    for (const item of targetBuildings) {
      const segs = roadTree.search({
        minX: item.minX,
        minY: item.minY,
        maxX: item.maxX,
        maxY: item.maxY,
      });
      if (segs.length === 0) continue;

      const poly = ensureTurfPoly(item);
      if (!poly) continue;
      const ring = item.ring;

      for (const seg of segs) {
        // Test if either midpoint/endpoint lies strictly inside footprint OR segment crosses footprint edge
        const mx = 0.5 * (seg.ax + seg.bx);
        const mz = 0.5 * (seg.az + seg.bz);
        const aLL = localXZToLatLon(seg.ax, seg.az);
        const bLL = localXZToLatLon(seg.bx, seg.bz);
        const mLL = localXZToLatLon(mx, mz);

        const insideMid = turf.booleanPointInPolygon(turf.point([mLL.lon, mLL.lat]), poly);
        const insideA = turf.booleanPointInPolygon(turf.point([aLL.lon, aLL.lat]), poly);
        const insideB = turf.booleanPointInPolygon(turf.point([bLL.lon, bLL.lat]), poly);
        let edgeCrossings = 0;
        if (!insideMid && !insideA && !insideB) {
          for (let i = 0; i < ring.length; i++) {
            const p0 = ring[i];
            const p1 = ring[(i + 1) % ring.length];
            if (segmentsIntersectXZ(seg.ax, seg.az, seg.bx, seg.bz, p0[0], p0[1], p1[0], p1[1])) {
              edgeCrossings++;
            }
          }
        }

        if (insideMid || insideA || insideB || edgeCrossings >= 2) {
          hits.push({
            bldgId: item.b.id,
            name: item.b.name || heroInfoById.get(item.b.id)?.label || '',
            poiId: item.b.poiId || null,
            isHero: heroInfoById.has(item.b.id),
            chunkKey: item.chunkKey,
            roadCat: seg.cat,
            roadWidth: round(seg.width, 2),
            roadSegChunk: seg.chunkKey,
            cx: item.b.cx,
            cz: item.b.cz,
            reason: insideMid || insideA || insideB ? 'road_centerline_inside_footprint' : 'road_crosses_footprint',
          });
          break; // one report per building is sufficient
        }
      }
    }
    return hits;
  }

  function hasRoadInFrontOfEdge(fe, searchRadiusM = 50, minDot = 0.25) {
    const segs = queryRoadsInBBox(
      fe.midX - searchRadiusM,
      fe.midZ - searchRadiusM,
      fe.midX + searchRadiusM,
      fe.midZ + searchRadiusM,
    );
    let bestDot = -1;
    let bestDist = Infinity;
    for (const seg of segs) {
      const hit = pointToSegmentXZ(fe.midX, fe.midZ, seg.ax, seg.az, seg.bx, seg.bz);
      const vx = hit.qx - fe.midX;
      const vz = hit.qz - fe.midZ;
      const vl = Math.hypot(vx, vz);
      if (vl < 1e-3 || vl > searchRadiusM) continue;
      const dot = fe.nx * (vx / vl) + fe.nz * (vz / vl);
      if (dot >= minDot && hit.dist < bestDist) {
        bestDot = dot;
        bestDist = hit.dist;
      } else if (dot > bestDot && bestDist === Infinity) {
        bestDot = dot;
      }
    }
    return { ok: bestDist < Infinity, bestDot: round(bestDot, 3), distM: bestDist < Infinity ? round(bestDist, 2) : null };
  }

  /**
   * Full geospatial audit across chunks_core.json, chunks_rest.json, sano_pois.json,
   * corridorEkimae.js, and corridorReiheishi.js.
   */
  function auditAll({
    maxPoiDistM = 18.0,
    awayDotThreshold = -0.15,
    warnDotThreshold = 0.2,
    gsiCachePath = GSI_CACHE_PATH,
  } = {}) {
    const projection = quantifyBoundsProjectionDrift(meta?.bounds);
    const gsiCache = loadGsiCache(gsiCachePath);

    // 1. Audit POIs in sano_pois.json
    const poiFlags = [];
    const poiChecks = [];
    for (const poi of pois) {
      const issues = [];
      const matchedItem = poi.bldgId != null ? buildingById.get(poi.bldgId) : null;
      const nearestBldg = findNearestBuilding(poi.x, poi.z, 60);
      const nearestRoadFromSign = findNearestRoad(poi.wx ?? poi.x, poi.wz ?? poi.z, 60);
      const ortho = localXZToOrtho18(poi.x, poi.z);

      let distToMatchedFootprintM = null;
      let distToMatchedCentroidM = null;
      let signDistToFootprintM = null;
      let matchedFrontEdgeDot = null;
      let suggestedFrontEdge = null;

      if (poi.bldgId == null) {
        issues.push({
          code: 'missing_bldg_id',
          severity: 'info',
          detail: `POI has null bldgId (nearest footprint id=${nearestBldg?.b.id ?? 'none'} at ${nearestBldg ? round(nearestBldg.distM, 2) : '?'}m)`,
        });
      } else if (!matchedItem) {
        issues.push({
          code: 'dangling_bldg_id',
          severity: 'error',
          detail: `bldgId=${poi.bldgId} not found in 6,501 chunk footprints`,
        });
      } else {
        const dMatched = pointToPolygonDistanceXZ(poi.x, poi.z, matchedItem.ring, ensureTurfPoly(matchedItem));
        distToMatchedFootprintM = round(dMatched.dist, 2);
        distToMatchedCentroidM = round(Math.hypot(poi.x - matchedItem.b.cx, poi.z - matchedItem.b.cz), 2);
        if (dMatched.dist > maxPoiDistM) {
          issues.push({
            code: 'poi_far_from_footprint',
            severity: 'error',
            detail: `POI is ${distToMatchedFootprintM}m from matched bldgId=${poi.bldgId} (>${maxPoiDistM}m threshold); centroid dist=${distToMatchedCentroidM}m`,
          });
        }
        if (poi.wx != null && poi.wz != null) {
          const dSign = pointToPolygonDistanceXZ(poi.wx, poi.wz, matchedItem.ring, ensureTurfPoly(matchedItem));
          signDistToFootprintM = round(dSign.dist, 2);
          if (dSign.dist > maxPoiDistM) {
            issues.push({
              code: 'sign_far_from_footprint',
              severity: 'error',
              detail: `Sign wall anchor (wx,wz) is ${signDistToFootprintM}m from bldgId=${poi.bldgId}`,
            });
          }
        }
        // Check building's frontEdge normal vs nearest road from building centroid,
        // verifying against all nearby roads so corner lots facing a main boulevard aren't false positives.
        const bEdges = computeEdgeNormalsXZ(matchedItem.ring);
        const fe = bEdges[matchedItem.b.frontEdge];
        const bRoad = findNearestRoad(matchedItem.b.cx, matchedItem.b.cz, 60);
        if (fe && bRoad) {
          const vx = bRoad.qx - fe.midX;
          const vz = bRoad.qz - fe.midZ;
          const vl = Math.hypot(vx, vz);
          if (vl > 1e-3) {
            matchedFrontEdgeDot = round(fe.nx * (vx / vl) + fe.nz * (vz / vl), 3);
            if (matchedFrontEdgeDot < awayDotThreshold) {
              const cone = hasRoadInFrontOfEdge(fe, 50, 0.25);
              if (cone.ok) {
                issues.push({
                  code: 'building_front_edge_corner_lot',
                  severity: 'info',
                  detail: `bldgId=${poi.bldgId} frontEdge=${matchedItem.b.frontEdge} faces a road at ${cone.distM}m (dot=${cone.bestDot}), not closest centerline`,
                });
              } else {
                suggestedFrontEdge = computeFrontEdgeAndYaw(matchedItem.b, { x: bRoad.qx, z: bRoad.qz });
                issues.push({
                  code: 'building_front_edge_facing_away',
                  severity: 'error',
                  detail: `bldgId=${poi.bldgId} frontEdge=${matchedItem.b.frontEdge} faces no road within 50m (nearest dot=${matchedFrontEdgeDot}; suggested frontEdge=${suggestedFrontEdge?.frontEdge}, yaw=${suggestedFrontEdge?.yaw})`,
                });
              }
            }
          }
        }
      }

      // Check POI sign normal (nx, nz) vs nearest road segment
      let signNormalDot = null;
      if (nearestRoadFromSign && Number.isFinite(poi.nx) && Number.isFinite(poi.nz)) {
        const sx = poi.wx ?? poi.x;
        const sz = poi.wz ?? poi.z;
        const vx = nearestRoadFromSign.qx - sx;
        const vz = nearestRoadFromSign.qz - sz;
        const vl = Math.hypot(vx, vz);
        if (vl > 1e-3) {
          const nLen = Math.hypot(poi.nx, poi.nz) || 1;
          signNormalDot = round((poi.nx / nLen) * (vx / vl) + (poi.nz / nLen) * (vz / vl), 3);
          if (signNormalDot < awayDotThreshold) {
            issues.push({
              code: 'poi_sign_facing_away',
              severity: 'error',
              detail: `POI sign normal (${round(poi.nx, 2)}, ${round(poi.nz, 2)}) faces away from nearest road (dot=${signNormalDot}, roadDist=${round(nearestRoadFromSign.geodesicDistM, 2)}m)`,
            });
          } else if (signNormalDot < warnDotThreshold) {
            issues.push({
              code: 'poi_sign_oblique_to_road',
              severity: 'warn',
              detail: `POI sign normal oblique to nearest road (dot=${signNormalDot}, roadDist=${round(nearestRoadFromSign.geodesicDistM, 2)}m)`,
            });
          }
        }
      }

      // Optional cached GSI cross-check
      let gsiDriftM = null;
      if (poi.address && Object.prototype.hasOwnProperty.call(gsiCache, poi.address)) {
        const raw = gsiCache[poi.address];
        const feats = enrichGsiFeatures(Array.isArray(raw) ? raw : raw.features || []);
        if (feats.length > 0) {
          gsiDriftM = round(Math.hypot(poi.x - feats[0].x, poi.z - feats[0].z), 2);
          if (gsiDriftM > 40) {
            issues.push({
              code: 'gsi_address_drift',
              severity: 'warn',
              detail: `POI (${poi.x}, ${poi.z}) differs ${gsiDriftM}m from cached GSI geocode for "${poi.address}" (${feats[0].x}, ${feats[0].z})`,
            });
          }
        }
      }

      const rec = {
        id: poi.id,
        name: poi.name,
        bldgId: poi.bldgId,
        x: poi.x,
        z: poi.z,
        ortho18Tile: ortho.tileKey,
        ortho18Exists: ortho.exists,
        distToMatchedFootprintM,
        distToMatchedCentroidM,
        signDistToFootprintM,
        signNormalDot,
        matchedFrontEdgeDot,
        suggestedFrontEdge: suggestedFrontEdge ? suggestedFrontEdge.frontEdge : null,
        nearestRoadDistM: nearestRoadFromSign ? round(nearestRoadFromSign.geodesicDistM, 2) : null,
        gsiDriftM,
        issues,
      };
      poiChecks.push(rec);
      if (issues.length > 0) poiFlags.push(rec);
    }

    // 2. Audit corridorEkimae.js & corridorReiheishi.js Hero IDs
    const heroFlags = [];
    const heroChecks = [];
    const allHeroes = [...ekimaeHeroes.map((h) => ({ ...h, source: 'corridorEkimae.js' })), ...reiheishiHeroes.map((h) => ({ ...h, source: 'corridorReiheishi.js' }))];
    for (const h of allHeroes) {
      const item = buildingById.get(h.id);
      const issues = [];
      let frontEdgeDot = null;
      let nearestRoadDistM = null;
      let areaM2 = null;
      let suggestedFrontEdge = null;
      let linkedPoiDistM = null;

      if (!item) {
        if (h.isSuppressPlaceholder) {
          issues.push({
            code: 'suppress_placeholder_absent',
            severity: 'info',
            detail: `Dedup/suppress placeholder id=${h.id} (${h.label}) is already removed from chunk data`,
          });
        } else {
          issues.push({
            code: 'missing_hero_building',
            severity: 'error',
            detail: `Hero id=${h.id} (${h.label}) in ${h.source} not found in chunk data`,
          });
        }
      } else {
        areaM2 = round(item.localAreaM2, 2);
        const road = findNearestRoad(item.b.cx, item.b.cz, 60);
        if (road) {
          nearestRoadDistM = round(road.geodesicDistM, 2);
          const edges = computeEdgeNormalsXZ(item.ring);
          const fe = edges[item.b.frontEdge];
          if (fe) {
            const vx = road.qx - fe.midX;
            const vz = road.qz - fe.midZ;
            const vl = Math.hypot(vx, vz);
            if (vl > 1e-3) {
              frontEdgeDot = round(fe.nx * (vx / vl) + fe.nz * (vz / vl), 3);
              if (frontEdgeDot < awayDotThreshold) {
                const cone = hasRoadInFrontOfEdge(fe, 50, 0.25);
                if (cone.ok) {
                  issues.push({
                    code: 'hero_front_edge_corner_lot',
                    severity: 'info',
                    detail: `frontEdge=${item.b.frontEdge} faces a road at ${cone.distM}m (dot=${cone.bestDot}), not closest centerline (${nearestRoadDistM}m)`,
                  });
                } else {
                  suggestedFrontEdge = computeFrontEdgeAndYaw(item.b, { x: road.qx, z: road.qz });
                  issues.push({
                    code: 'hero_front_edge_facing_away',
                    severity: 'error',
                    detail: `frontEdge=${item.b.frontEdge} faces no road within 50m (nearest dot=${frontEdgeDot}, ${nearestRoadDistM}m); suggested frontEdge=${suggestedFrontEdge?.frontEdge}`,
                  });
                }
              }
            }
          }
        }
        if (item.b.poiId) {
          const linkedPoi = poiById.get(item.b.poiId);
          if (!linkedPoi) {
            issues.push({
              code: 'hero_missing_poi_ref',
              severity: 'warn',
              detail: `b.poiId="${item.b.poiId}" not found in sano_pois.json`,
            });
          } else {
            const d = pointToPolygonDistanceXZ(linkedPoi.x, linkedPoi.z, item.ring, ensureTurfPoly(item));
            linkedPoiDistM = round(d.dist, 2);
            if (d.dist > maxPoiDistM) {
              issues.push({
                code: 'hero_poi_far_from_footprint',
                severity: 'error',
                detail: `Linked POI "${linkedPoi.id}" is ${linkedPoiDistM}m from hero footprint`,
              });
            }
          }
        }
      }

      const rec = {
        id: h.id,
        label: h.label,
        source: h.source,
        found: Boolean(item),
        cx: item?.b.cx ?? null,
        cz: item?.b.cz ?? null,
        areaM2,
        frontEdge: item?.b.frontEdge ?? null,
        frontEdgeDot,
        suggestedFrontEdge: suggestedFrontEdge ? suggestedFrontEdge.frontEdge : null,
        nearestRoadDistM,
        linkedPoiId: item?.b.poiId ?? null,
        linkedPoiDistM,
        issues,
      };
      heroChecks.push(rec);
      if (issues.length > 0) heroFlags.push(rec);
    }

    // 3. Overlapping / duplicate footprints across all 6,501 buildings
    const overlappingFootprints = detectOverlappingFootprints({
      minAreaM2: 1.0,
      minOverlapFraction: 0.15,
      duplicateFraction: 0.45,
    });
    const duplicateFootprints = overlappingFootprints.filter((o) => o.kind === 'duplicate');
    const heroOrPoiOverlaps = overlappingFootprints.filter((o) => o.involvesHero || o.involvesPoi);

    // 4. Road overlaps (all buildings vs road centerlines)
    const roadOverlaps = detectRoadOverlaps();
    const heroOrPoiRoadOverlaps = roadOverlaps.filter((o) => o.isHero || o.poiId);

    // 5. Schema checks
    let invalidFrontEdgeCount = 0;
    let invalidPtsCount = 0;
    for (const item of buildings) {
      if (!Array.isArray(item.b.pts) || item.b.pts.length < 3) invalidPtsCount++;
      if (!Number.isInteger(item.b.frontEdge) || item.b.frontEdge < 0 || item.b.frontEdge >= item.b.pts.length) {
        invalidFrontEdgeCount++;
      }
    }

    const totalErrorCount =
      poiFlags.reduce((acc, p) => acc + p.issues.filter((i) => i.severity === 'error').length, 0) +
      heroFlags.reduce((acc, h) => acc + h.issues.filter((i) => i.severity === 'error').length, 0) +
      invalidFrontEdgeCount +
      invalidPtsCount;

    return {
      generatedAt: new Date().toISOString(),
      summary: {
        chunksCore: Object.keys(chunksCore).length,
        chunksRest: Object.keys(chunksRest).length,
        totalChunks: Object.keys(chunksAll).length,
        totalBuildings: buildings.length,
        totalRoads: roads.length,
        totalRoadSegments: roadSegments.length,
        totalPois: pois.length,
        totalEkimaeHeroes: ekimaeHeroes.length,
        totalReiheishiHeroes: reiheishiHeroes.length,
        flaggedPois: poiFlags.length,
        flaggedHeroes: heroFlags.length,
        overlappingPairs: overlappingFootprints.length,
        duplicatePairs: duplicateFootprints.length,
        heroOrPoiOverlappingPairs: heroOrPoiOverlaps.length,
        roadOverlapBuildings: roadOverlaps.length,
        heroOrPoiRoadOverlaps: heroOrPoiRoadOverlaps.length,
        invalidFrontEdgeCount,
        invalidPtsCount,
        totalErrorCount,
        cachedGsiEntries: Object.keys(gsiCache).length,
      },
      projection,
      poiFlags,
      heroFlags,
      heroOrPoiOverlaps,
      duplicateFootprintsTop30: duplicateFootprints.slice(0, 30),
      roadOverlapsHeroOrPoi: heroOrPoiRoadOverlaps,
      roadOverlapsCount: roadOverlaps.length,
      poiChecksCount: poiChecks.length,
      heroChecksCount: heroChecks.length,
    };
  }

  return {
    data,
    buildings,
    roads,
    roadSegments,
    buildingById,
    poiById,
    heroInfoById,
    buildingTree,
    roadTree,
    queryBuildingsInBBox,
    queryRoadsInBBox,
    findContainingBuildings,
    findNearestBuilding,
    findNearestRoad,
    computeBuildingGeometryMetrics,
    computeFrontEdgeAndYaw,
    detectOverlappingFootprints,
    detectRoadOverlaps,
    auditAll,
  };
}

// ---------------------------------------------------------------------------
// CLI Runner
// ---------------------------------------------------------------------------

function formatAuditSummary(report) {
  const s = report.summary;
  const p = report.projection;
  const lines = [];
  lines.push('=== Real Sano Walk Spatial Audit ===');
  lines.push(
    `Data: ${s.totalChunks} chunks (${s.chunksCore} core + ${s.chunksRest} rest), ` +
      `${s.totalBuildings} buildings, ${s.totalRoads} roads (${s.totalRoadSegments} segs), ` +
      `${s.totalPois} POIs, ${s.totalEkimaeHeroes} Ekimae heroes, ${s.totalReiheishiHeroes} Reiheishi heroes`,
  );
  lines.push('');
  lines.push('[Projection Drift: local latlon_to_xz vs EPSG:6677 (JGD2011 CS IX)]');
  lines.push(
    `  Origin: (${p.origin.lat}, ${p.origin.lon}) => E=${p.origin.epsg6677Easting}m, N=${p.origin.epsg6677Northing}m`,
  );
  lines.push(
    `  Meridian convergence: ${p.origin.meridianConvergenceDeg}° | Scale factor k=${p.origin.scaleFactor}`,
  );
  lines.push(
    `  Raw grid drift (includes convergence): max=${p.maxRawGridDriftM}m (${p.worstRawPoint}), mean=${p.meanRawGridDriftM}m`,
  );
  lines.push(
    `  Tangent-plane drift (pure scale/curvature): max=${p.maxTangentDriftM}m (${p.worstTangentPoint}), mean=${p.meanTangentDriftM}m`,
  );
  lines.push('');
  lines.push(`[Schema] invalidPts=${s.invalidPtsCount}, invalidFrontEdge=${s.invalidFrontEdgeCount}`);
  lines.push(
    `[POIs] flagged=${s.flaggedPois}/${s.totalPois} (cached GSI entries=${s.cachedGsiEntries})`,
  );
  for (const pf of report.poiFlags.slice(0, 25)) {
    const msgs = pf.issues.map((i) => `[${i.severity}] ${i.code}: ${i.detail}`).join(' | ');
    lines.push(`  - ${pf.id} (${pf.name}, bldgId=${pf.bldgId}): ${msgs}`);
  }
  if (report.poiFlags.length > 25) {
    lines.push(`  ... (${report.poiFlags.length - 25} more flagged POIs)`);
  }
  lines.push('');
  lines.push(`[Corridor Heroes] flagged=${s.flaggedHeroes}/${s.totalEkimaeHeroes + s.totalReiheishiHeroes}`);
  for (const hf of report.heroFlags.slice(0, 25)) {
    const msgs = hf.issues.map((i) => `[${i.severity}] ${i.code}: ${i.detail}`).join(' | ');
    lines.push(`  - ${hf.source} id=${hf.id} (${hf.label}): ${msgs}`);
  }
  lines.push('');
  lines.push(
    `[Overlapping Footprints (polygon-clipping)] pairs>=15%=${s.overlappingPairs}, duplicates>=45%=${s.duplicatePairs}, hero/POI=${s.heroOrPoiOverlappingPairs}`,
  );
  for (const ov of report.heroOrPoiOverlaps.slice(0, 20)) {
    lines.push(
      `  - ${ov.kind}: ${ov.idA}(${ov.nameA || '?'}) <-> ${ov.idB}(${ov.nameB || '?'}) ` +
        `overlap=${ov.overlapAreaM2}m² (${round(ov.overlapFraction * 100, 1)}%, IoU=${ov.iou}) @ (${ov.cx}, ${ov.cz})`,
    );
  }
  lines.push('');
  lines.push(
    `[Road Centerline Overlaps] total=${s.roadOverlapBuildings}, hero/POI=${s.heroOrPoiRoadOverlaps}`,
  );
  for (const ro of report.roadOverlapsHeroOrPoi.slice(0, 20)) {
    lines.push(
      `  - id=${ro.bldgId} (${ro.name || ro.poiId || '?'}) ${ro.reason} vs ${ro.roadCat || 'road'} (w=${ro.roadWidth}m) @ (${ro.cx}, ${ro.cz})`,
    );
  }
  return lines.join('\n');
}

async function runCli() {
  const args = process.argv.slice(2);
  const wantAudit = args.includes('--audit');
  const wantJson = args.includes('--json');
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;
  const geoIdx = args.indexOf('--geocode');

  if (geoIdx >= 0) {
    const query = args[geoIdx + 1];
    const result = await geocodeGsiAddress(query);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (wantAudit || args.length === 0) {
    const engine = createSanoSpatialEngine();
    const report = engine.auditAll();
    if (outPath) {
      fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
      fs.writeFileSync(path.resolve(outPath), JSON.stringify(report, null, 2), 'utf8');
    }
    if (wantJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatAuditSummary(report));
    }
    return;
  }

  console.error('Usage: node scripts/geo/sano_spatial_engine.mjs --audit [--json] [--out <file>] | --geocode "<address>"');
  process.exitCode = 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  runCli().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
