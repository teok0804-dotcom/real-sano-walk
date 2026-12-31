import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';
import {
  ORIGIN_LAT,
  ORIGIN_LON,
  ORIGIN_CONVERGENCE_DEG,
  latLonToLocalXZ,
  localXZToLatLon,
  latLonToEpsg6677,
  epsg6677ToLatLon,
  compareProjections,
  quantifyBoundsProjectionDrift,
  latLonToOrtho18,
  localXZToOrtho18,
  ortho18PixelToLatLon,
  computeEdgeNormalsXZ,
  pointToPolygonDistanceXZ,
  signedAreaXZ,
  geocodeGsiAddress,
  createSanoSpatialEngine,
} from '../scripts/geo/sano_spatial_engine.mjs';

let engine;

beforeAll(() => {
  engine = createSanoSpatialEngine();
});

describe('Coordinate precision & EPSG:6677 comparison', () => {
  it('round-trips local XZ <-> WGS84 lat/lon to sub-millimeter precision', () => {
    const samples = [
      [ORIGIN_LAT, ORIGIN_LON],
      [36.31441, 139.57828], // City Hall area
      [36.31098, 139.57171], // Yakuyoke Daishi area
      [36.31863, 139.57893], // Shiroyama Park area
    ];
    for (const [lat, lon] of samples) {
      const xz = latLonToLocalXZ(lat, lon);
      const inv = localXZToLatLon(xz.x, xz.z);
      const errM = Math.hypot((inv.lat - lat) * 110963.6, (inv.lon - lon) * 89800);
      expect(errM).toBeLessThan(1e-6);
    }
  });

  it('round-trips JGD2011 Plane Rectangular CS IX (EPSG:6677) cleanly', () => {
    const { easting, northing } = latLonToEpsg6677(ORIGIN_LAT, ORIGIN_LON);
    expect(easting).toBeLessThan(0); // Sano is west of Zone IX central meridian (139°50'E)
    expect(northing).toBeGreaterThan(30000); // ~35km north of 36°00'N
    const inv = epsg6677ToLatLon(easting, northing);
    expect(Math.abs(inv.lat - ORIGIN_LAT)).toBeLessThan(1e-7);
    expect(Math.abs(inv.lon - ORIGIN_LON)).toBeLessThan(1e-7);
  });

  it('quantifies sub-meter tangent-plane drift and meridian convergence across Sano bounds', () => {
    const drift = quantifyBoundsProjectionDrift(engine.data.meta.bounds);
    expect(Math.abs(ORIGIN_CONVERGENCE_DEG)).toBeGreaterThan(0.1);
    expect(Math.abs(ORIGIN_CONVERGENCE_DEG)).toBeLessThan(0.25);
    expect(drift.maxTangentDriftM).toBeLessThan(1.0);
    expect(drift.maxRawGridDriftM).toBeGreaterThan(drift.maxTangentDriftM);
    expect(drift.samples.length).toBeGreaterThanOrEqual(9);

    const originCmp = compareProjections(ORIGIN_LAT, ORIGIN_LON);
    expect(originCmp.rawGridDriftM).toBeLessThan(1e-6);
    expect(originCmp.tangentDriftM).toBeLessThan(1e-6);
  });
});

describe('Tilebelt ortho18 z18 lookup', () => {
  it('maps Sano Station South Exit origin to an existing z18 ortho tile and round-trips pixel coords', () => {
    const info = latLonToOrtho18(ORIGIN_LAT, ORIGIN_LON);
    expect(info.z).toBe(18);
    expect(info.px).toBeGreaterThanOrEqual(0);
    expect(info.px).toBeLessThan(256);
    expect(info.py).toBeGreaterThanOrEqual(0);
    expect(info.py).toBeLessThan(256);
    expect(info.exists).toBe(true);

    const inv = ortho18PixelToLatLon(info.tx, info.ty, info.px, info.py, 18);
    const localInv = latLonToLocalXZ(inv.lat, inv.lon);
    expect(Math.hypot(localInv.x, localInv.z)).toBeLessThan(0.5);
  });

  it('supports local XZ -> ortho18 lookup for City Hall', () => {
    const info = localXZToOrtho18(-60.72, 198.51);
    expect(info.tileKey).toMatch(/^\d+_\d+$/);
    expect(info.exists).toBe(true);
  });
});

describe('R-tree spatial indexing & Turf geometry', () => {
  it('indexes all 6,501 BldA footprints and 1,142 roads', () => {
    expect(engine.buildings.length).toBe(engine.data.meta.stats.buildings);
    expect(engine.roads.length).toBe(engine.data.meta.stats.roads);
    expect(engine.roadSegments.length).toBeGreaterThan(engine.roads.length);
  });

  it('finds Sano City Hall (id=1) via point-in-polygon and bounding-box R-tree query', () => {
    const cityHall = engine.buildingById.get(1);
    expect(cityHall).toBeDefined();
    const hits = engine.findContainingBuildings(cityHall.b.cx, cityHall.b.cz);
    expect(hits.some((h) => h.b.id === 1)).toBe(true);

    const nearest = engine.findNearestBuilding(cityHall.b.cx, cityHall.b.cz, 40);
    expect(nearest).not.toBeNull();
    expect(nearest.inside).toBe(true);
    expect(nearest.distM).toBe(0);

    const boxHits = engine.queryBuildingsInBBox(-100, 150, 50, 260);
    expect(boxHits.some((h) => h.b.id === 1)).toBe(true);
  });

  it('computes accurate Turf area matching local XZ area within 1%', () => {
    const cityHall = engine.buildingById.get(1);
    const metrics = engine.computeBuildingGeometryMetrics(cityHall.b);
    expect(metrics.turfAreaM2).toBeGreaterThan(500);
    expect(metrics.localAreaM2).toBeGreaterThan(500);
    const relErr = metrics.areaDiffM2 / metrics.turfAreaM2;
    expect(relErr).toBeLessThan(0.01);
  });

  it('finds nearest road segment and computes outward frontEdge & yaw', () => {
    const cityHall = engine.buildingById.get(1);
    const nearestRoad = engine.findNearestRoad(cityHall.b.cx, cityHall.b.cz, 60);
    expect(nearestRoad).not.toBeNull();
    expect(nearestRoad.geodesicDistM).toBeGreaterThanOrEqual(0);
    expect(nearestRoad.geodesicDistM).toBeLessThan(60);

    const fe = engine.computeFrontEdgeAndYaw(cityHall.b);
    expect(fe).not.toBeNull();
    expect(fe.frontEdge).toBeGreaterThanOrEqual(0);
    expect(fe.frontEdge).toBeLessThan(cityHall.ring.length);
    expect(Math.hypot(fe.nx, fe.nz)).toBeCloseTo(1, 3);
    expect(Number.isFinite(fe.yaw)).toBe(true);
  });

  it('computes exact outward normals regardless of CW/CCW polygon winding', () => {
    const ccw = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    const cw = [...ccw].reverse();
    const eCcw = computeEdgeNormalsXZ(ccw);
    const eCw = computeEdgeNormalsXZ(cw);
    // North edge (y=0) must point north (0, -1) in both windings
    const northCcw = eCcw.find((e) => Math.abs(e.midZ) < 1e-6);
    const northCw = eCw.find((e) => Math.abs(e.midZ) < 1e-6);
    expect(northCcw.nz).toBeCloseTo(-1, 5);
    expect(northCw.nz).toBeCloseTo(-1, 5);
    expect(signedAreaXZ(ccw)).toBeCloseTo(100, 5);
    expect(signedAreaXZ(cw)).toBeCloseTo(-100, 5);

    const dOutside = pointToPolygonDistanceXZ(15, 5, ccw);
    expect(dOutside.inside).toBe(false);
    expect(dOutside.dist).toBeCloseTo(5, 3);
  });
});

describe('Overlap detection (polygon-clipping & road overlap)', () => {
  it('detects synthetic duplicate building footprints and road-centerline overlap', () => {
    const syntheticData = {
      chunksCore: {
        '0_0': {
          buildings: [
            {
              id: 1001,
              cx: 5,
              cz: 5,
              y: 0,
              h: 6,
              levels: 2,
              style: 'commercial',
              roof: 'flat',
              roofYaw: 0,
              roofH: 0,
              eave: 0,
              roofHex: '#888888',
              wallHex: '#eeeeee',
              roofVar: 0,
              ao: 1,
              seed: 0.1,
              archId: 1,
              frontEdge: 0,
              pts: [
                [0, 0],
                [10, 0],
                [10, 10],
                [0, 10],
              ],
            },
            {
              id: 1002,
              cx: 5.5,
              cz: 5,
              y: 0,
              h: 6,
              levels: 2,
              style: 'commercial',
              roof: 'flat',
              roofYaw: 0,
              roofH: 0,
              eave: 0,
              roofHex: '#888888',
              wallHex: '#eeeeee',
              roofVar: 0,
              ao: 1,
              seed: 0.2,
              archId: 1,
              frontEdge: 0,
              pts: [
                [0.5, 0],
                [10.5, 0],
                [10.5, 10],
                [0.5, 10],
              ],
            },
          ],
          roads: [
            {
              width: 6,
              cat: 'test_road',
              pts: [
                [-10, 5],
                [20, 5],
              ],
            },
          ],
        },
      },
      chunksRest: {},
      chunksAll: {},
      pois: [],
      meta: {
        bounds: { xMin: -20, xMax: 20, zMin: -20, zMax: 20 },
        stats: { buildings: 2, roads: 1 },
      },
      ekimaeHeroes: [],
      reiheishiHeroes: [],
    };
    syntheticData.chunksAll = syntheticData.chunksCore;

    const synEngine = createSanoSpatialEngine({ data: syntheticData });
    const overlaps = synEngine.detectOverlappingFootprints();
    expect(overlaps.length).toBe(1);
    expect(overlaps[0].kind).toBe('duplicate');
    expect(overlaps[0].overlapAreaM2).toBeCloseTo(95, 1);

    const roadHits = synEngine.detectRoadOverlaps();
    expect(roadHits.length).toBe(2);
    expect(roadHits[0].reason).toBe('road_centerline_inside_footprint');
  });

  it('runs overlap detection across all 6,501 real Sano footprints without errors', () => {
    const overlaps = engine.detectOverlappingFootprints({
      minAreaM2: 1.0,
      minOverlapFraction: 0.15,
    });
    expect(Array.isArray(overlaps)).toBe(true);
    for (const ov of overlaps) {
      expect(ov.overlapAreaM2).toBeGreaterThanOrEqual(1.0);
      expect(ov.overlapFraction).toBeGreaterThanOrEqual(0.15);
      expect(ov.idA).not.toBe(ov.idB);
    }
  });
});

describe('Cached GSI Address Search helper', () => {
  it('fetches via mock fetchImpl, caches to disk, and serves subsequent hits offline', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sano-gsi-test-'));
    const cacheFile = path.join(tmpDir, 'gsi_cache.json');
    let calls = 0;
    const mockFetch = async () => {
      calls++;
      return {
        ok: true,
        async json() {
          return [
            {
              geometry: { coordinates: [139.57828, 36.31441], type: 'Point' },
              type: 'Feature',
              properties: { title: '栃木県佐野市高砂町1', dataSource: 'mock' },
            },
          ];
        },
      };
    };

    try {
      const first = await geocodeGsiAddress('栃木県佐野市高砂町1', {
        cachePath: cacheFile,
        fetchImpl: mockFetch,
      });
      expect(first.cached).toBe(false);
      expect(first.bestMatch).not.toBeNull();
      expect(first.bestMatch.title).toBe('栃木県佐野市高砂町1');
      expect(calls).toBe(1);
      expect(fs.existsSync(cacheFile)).toBe(true);

      const second = await geocodeGsiAddress('栃木県佐野市高砂町1', {
        cachePath: cacheFile,
        offlineOnly: true,
      });
      expect(second.cached).toBe(true);
      expect(second.bestMatch.lat).toBeCloseTo(36.31441, 5);
      expect(calls).toBe(1);

      const miss = await geocodeGsiAddress('存在しないテスト住所', {
        cachePath: cacheFile,
        offlineOnly: true,
      });
      expect(miss.offlineMiss).toBe(true);
      expect(miss.bestMatch).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Chunk, POI & Corridor Hero schema integrity', () => {
  const REQUIRED_BLDG_KEYS = [
    'id',
    'cx',
    'cz',
    'y',
    'h',
    'levels',
    'style',
    'roof',
    'roofYaw',
    'roofH',
    'eave',
    'roofHex',
    'wallHex',
    'roofVar',
    'ao',
    'seed',
    'pts',
    'archId',
    'frontEdge',
  ];

  it('matches meta.json chunk, building, road, and POI counts', () => {
    const { chunksCore, chunksRest, pois, meta } = engine.data;
    expect(Object.keys(chunksCore).length + Object.keys(chunksRest).length).toBe(meta.stats.chunks);
    expect(engine.buildings.length).toBe(meta.stats.buildings);
    expect(engine.roads.length).toBe(meta.stats.roads);
    expect(pois.length).toBe(meta.stats.pois);
  });

  it('validates schema and frontEdge bounds on every single building', () => {
    for (const item of engine.buildings) {
      const b = item.b;
      for (const k of REQUIRED_BLDG_KEYS) {
        expect(b).toHaveProperty(k);
      }
      expect(Number.isFinite(b.cx)).toBe(true);
      expect(Number.isFinite(b.cz)).toBe(true);
      expect(Number.isFinite(b.h)).toBe(true);
      expect(b.pts.length).toBeGreaterThanOrEqual(3);
      expect(Number.isInteger(b.frontEdge)).toBe(true);
      expect(b.frontEdge).toBeGreaterThanOrEqual(0);
      expect(b.frontEdge).toBeLessThan(b.pts.length);
    }
  });

  it('validates every POI and ensures mutually exclusive corridor hero IDs all exist', () => {
    for (const poi of engine.data.pois) {
      expect(typeof poi.id).toBe('string');
      expect(typeof poi.name).toBe('string');
      expect(Number.isFinite(poi.x)).toBe(true);
      expect(Number.isFinite(poi.z)).toBe(true);
      expect(Number.isFinite(poi.nx)).toBe(true);
      expect(Number.isFinite(poi.nz)).toBe(true);
      if (poi.bldgId != null) {
        expect(engine.buildingById.has(poi.bldgId)).toBe(true);
      }
    }

    const ekimaeSet = new Set(engine.data.ekimaeHeroes.map((h) => h.id));
    const reiheishiSet = new Set(engine.data.reiheishiHeroes.map((h) => h.id));
    expect(ekimaeSet.size).toBeGreaterThan(20);
    expect(reiheishiSet.size).toBe(27);
    for (const h of engine.data.ekimaeHeroes) {
      expect(reiheishiSet.has(h.id)).toBe(false);
      if (!h.isSuppressPlaceholder) {
        expect(engine.buildingById.has(h.id)).toBe(true);
      }
    }
    for (const h of engine.data.reiheishiHeroes) {
      if (!h.isSuppressPlaceholder) {
        expect(engine.buildingById.has(h.id)).toBe(true);
      }
    }
  });

  it('produces a complete audit report from engine.auditAll()', () => {
    const report = engine.auditAll();
    expect(report.summary.totalBuildings).toBe(6483);
    expect(report.summary.totalRoads).toBe(1142);
    expect(report.summary.invalidPtsCount).toBe(0);
    expect(report.summary.invalidFrontEdgeCount).toBe(0);
    expect(report.projection.maxTangentDriftM).toBeLessThan(1.0);
  });
});
