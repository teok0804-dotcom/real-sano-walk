import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripJsComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function extractExportedIdArray(relPath, exportName) {
  const cleaned = stripJsComments(readText(relPath));
  const re = new RegExp(`export\\s+const\\s+${exportName}\\s*=\\s*\\[([\\s\\S]*?)\\];`);
  const match = cleaned.match(re);
  if (!match) {
    throw new Error(`Could not find exported array ${exportName} in ${relPath}`);
  }
  return [...match[1].matchAll(/\b\d+\b/g)].map((m) => Number(m[0]));
}

function extractLandmarksHeroIds(relPath) {
  const cleaned = stripJsComments(readText(relPath));
  const match = cleaned.match(/registerCustomHeroIds\?\.\(\s*\[([\s\S]*?)\]/);
  if (!match) {
    throw new Error(`Could not find registerCustomHeroIds([...]) in ${relPath}`);
  }
  return [...match[1].matchAll(/\b\d+\b/g)].map((m) => Number(m[0]));
}

function pointInPoly2D(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distPointToSeg2D(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

function distPointToPoly2D(px, pz, pts) {
  if (pointInPoly2D(px, pz, pts)) return 0;
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = distPointToSeg2D(px, pz, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Extracts the balanced HTML element substring matching a given id attribute
 * without needing jsdom/happy-dom as an extra dependency.
 */
function extractElementById(html, id) {
  const openRe = new RegExp(`<([a-zA-Z0-9-]+)[^>]*\\bid\\s*=\\s*["']${id}["'][^>]*>`);
  const match = openRe.exec(html);
  if (!match) return null;
  const tag = match[1].toLowerCase();
  const start = match.index;
  const tokenRe = new RegExp(`<(\\/)?${tag}\\b[^>]*>`, 'gi');
  tokenRe.lastIndex = start;
  let depth = 0;
  let tok;
  while ((tok = tokenRe.exec(html)) !== null) {
    const isClose = tok[1] === '/';
    const isSelfClose = tok[0].endsWith('/>');
    if (isClose) {
      depth -= 1;
      if (depth === 0) {
        return {
          openTag: match[0],
          outerHtml: html.slice(start, tokenRe.lastIndex),
          innerHtml: html.slice(start + match[0].length, tok.index),
        };
      }
    } else if (!isSelfClose) {
      depth += 1;
    }
  }
  return null;
}

// Load shared city data once for the suite
const meta = readJson('public/data/meta.json');
const chunksCore = readJson('public/data/chunks_core.json');
const chunksRest = readJson('public/data/chunks_rest.json');
const poisFile = readJson('public/data/sano_pois.json');
const cameraManifest = readJson('scripts/playtest/corridor_camera_stops.json');
const indexHtml = readText('index.html');

const allChunks = { ...chunksCore, ...chunksRest };
const buildings = [];
const buildingById = new Map();
const roads = [];

for (const chunk of Object.values(allChunks)) {
  for (const b of chunk.buildings || []) {
    buildings.push(b);
    if (!buildingById.has(b.id)) buildingById.set(b.id, b);
  }
  for (const r of chunk.roads || []) {
    if (Array.isArray(r.pts) && r.pts.length >= 2) {
      roads.push(r);
    }
  }
}

function nearestBuildingDistance(x, z) {
  let minDist = Infinity;
  let nearest = null;
  for (const b of buildings) {
    if (!Array.isArray(b.pts) || b.pts.length < 3) continue;
    if (Math.abs(x - b.cx) > 90 || Math.abs(z - b.cz) > 90) continue;
    const d = distPointToPoly2D(x, z, b.pts);
    if (d < minDist) {
      minDist = d;
      nearest = b;
    }
  }
  return { minDist, nearest };
}

function nearestRoadDistance(x, z) {
  let minDist = Infinity;
  let nearest = null;
  for (const r of roads) {
    const pts = r.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = distPointToSeg2D(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d < minDist) {
        minDist = d;
        nearest = r;
      }
    }
  }
  return { minDist, nearest };
}

function isInsideWalkableBounds(x, z, margin = 12) {
  const b = meta.bounds;
  return x >= b.xMin + margin && x <= b.xMax - margin && z >= b.zMin + margin && z <= b.zMax - margin;
}

describe('Hero building ID exclusivity across world modules', () => {
  const moduleIdSets = {
    stationPlaza: extractExportedIdArray('src/world/stationPlaza.js', 'STATION_PLAZA_HERO_IDS'),
    landmarks: extractLandmarksHeroIds('src/world/landmarks.js'),
    corridorEkimae: extractExportedIdArray('src/world/corridorEkimae.js', 'EKIMAE_CORRIDOR_HERO_IDS'),
    corridorReiheishi: extractExportedIdArray(
      'src/world/corridorReiheishi.js',
      'REIHEISHI_CORRIDOR_HERO_IDS',
    ),
  };

  it('has non-empty hero ID lists in all four custom-hero modules', () => {
    for (const [mod, ids] of Object.entries(moduleIdSets)) {
      expect(ids.length, `${mod} should register hero IDs`).toBeGreaterThan(0);
    }
  });

  it('contains zero duplicate IDs inside any single module', () => {
    const intraDupes = [];
    for (const [mod, ids] of Object.entries(moduleIdSets)) {
      const seen = new Set();
      for (const id of ids) {
        if (seen.has(id)) intraDupes.push({ mod, id });
        seen.add(id);
      }
    }
    expect(intraDupes).toEqual([]);
  });

  it('contains zero overlapping hero IDs across stationPlaza, landmarks, corridorEkimae, and corridorReiheishi', () => {
    const owners = new Map();
    const overlaps = [];
    for (const [mod, ids] of Object.entries(moduleIdSets)) {
      for (const id of ids) {
        if (owners.has(id)) {
          overlaps.push({ id, firstOwner: owners.get(id), secondOwner: mod });
        } else {
          owners.set(id, mod);
        }
      }
    }
    expect(overlaps).toEqual([]);
  });

  it('resolves all core landmark hero IDs against chunk data (and logs stale/deduped IDs)', () => {
    const missingByModule = {};
    for (const [mod, ids] of Object.entries(moduleIdSets)) {
      const missing = ids.filter((id) => !buildingById.has(id));
      if (missing.length > 0) missingByModule[mod] = missing;
    }
    if (Object.keys(missingByModule).length > 0) {
      console.warn('[corridor_integrity] Hero IDs absent from chunks (stale or deduped):', missingByModule);
    }
    // Primary hero anchors must always exist
    const requiredCoreIds = [6, 135, 1, 10, 60, 3080, 3696, 90, 27, 45, 67, 409, 1862, 1314, 1835, 1172];
    const missingCore = requiredCoreIds.filter((id) => !buildingById.has(id));
    expect(missingCore).toEqual([]);
  });
});

describe('49-stop playtest camera manifest & meta.destinations collision integrity', () => {
  it('defines exactly 49 unique 1st-person stops spanning all 12 Sano corridors with existing local photos', () => {
    expect(cameraManifest.stop_count).toBe(49);
    expect(cameraManifest.corridor_count).toBe(12);
    expect(Array.isArray(cameraManifest.stops)).toBe(true);
    expect(cameraManifest.stops).toHaveLength(49);

    const ids = new Set();
    const photos = new Set();
    const corridors = new Set();

    for (const stop of cameraManifest.stops) {
      expect(ids.has(stop.id), `Duplicate stop id: ${stop.id}`).toBe(false);
      ids.add(stop.id);

      const refs = Array.isArray(stop.photo_refs)
        ? stop.photo_refs
        : stop.reference_photo
          ? [stop.reference_photo]
          : [];
      const stopPhotos = new Set();
      for (const ref of refs) {
        expect(stopPhotos.has(ref), `Duplicate photo ref in stop ${stop.id}: ${ref}`).toBe(false);
        stopPhotos.add(ref);
        photos.add(ref);
      }

      corridors.add(stop.corridor);

      expect(stop.mode).toBe('first');
      expect(Number.isFinite(stop.x) && Number.isFinite(stop.z)).toBe(true);
      expect(Number.isFinite(stop.yaw) && Math.abs(stop.yaw) <= Math.PI + 0.001).toBe(true);
      expect(Number.isFinite(stop.pitch) && stop.pitch >= -0.65 && stop.pitch <= 0.9).toBe(true);

      for (const ref of refs) {
        const fullPhotoPath = path.join(ROOT, ref);
        expect(fs.existsSync(fullPhotoPath), `Missing photo file: ${ref}`).toBe(true);
      }

      // Verify URL query string exactly matches stop coordinates & mode=first
      const params = new URL(stop.url, 'http://localhost:5173').searchParams;
      expect(Number(params.get('x'))).toBeCloseTo(stop.x, 4);
      expect(Number(params.get('z'))).toBeCloseTo(stop.z, 4);
      expect(Number(params.get('yaw'))).toBeCloseTo(stop.yaw, 4);
      expect(Number(params.get('pitch'))).toBeCloseTo(stop.pitch, 4);
      expect(params.get('mode')).toBe('first');

      // Verify every referenced expected building exists in chunk data
      for (const bid of stop.expected_buildings || []) {
        expect(buildingById.has(bid), `Stop ${stop.id} references missing bldg id ${bid}`).toBe(true);
      }
    }

    expect(corridors.size).toBe(12);
  });

  it('places all 36 camera stops cleanly within bounds with zero building polygon overlap (>= 1.2m clearance)', () => {
    const violations = [];
    for (const stop of cameraManifest.stops) {
      if (!isInsideWalkableBounds(stop.x, stop.z, 12)) {
        violations.push({ id: stop.id, reason: 'out_of_bounds', x: stop.x, z: stop.z });
        continue;
      }
      const { minDist, nearest } = nearestBuildingDistance(stop.x, stop.z);
      if (minDist < 1.2) {
        violations.push({
          id: stop.id,
          reason: minDist === 0 ? 'inside_building' : 'too_close_to_building',
          minDist: Number(minDist.toFixed(2)),
          nearestId: nearest?.id,
          nearestName: nearest?.name || '',
        });
      }
    }
    expect(violations).toEqual([]);
  });

  it('places all meta.destinations cleanly within bounds with zero building polygon overlap (>= 1.2m clearance)', () => {
    expect(Array.isArray(meta.destinations)).toBe(true);
    expect(meta.destinations.length).toBeGreaterThanOrEqual(7);

    const violations = [];
    for (const dest of meta.destinations) {
      if (!isInsideWalkableBounds(dest.x, dest.z, 12)) {
        violations.push({ id: dest.id, reason: 'out_of_bounds', x: dest.x, z: dest.z });
        continue;
      }
      const { minDist, nearest } = nearestBuildingDistance(dest.x, dest.z);
      if (minDist < 1.2) {
        violations.push({
          id: dest.id,
          reason: minDist === 0 ? 'inside_building' : 'too_close_to_building',
          minDist: Number(minDist.toFixed(2)),
          nearestId: nearest?.id,
          nearestName: nearest?.name || '',
        });
      }
    }
    expect(violations).toEqual([]);
  });
});

describe('Mobile clean-HUD DOM contract (index.html)', () => {
  it('keeps #hud-bottom-left dedicated to #walk-lever-zone ONLY', () => {
    const bottomLeft = extractElementById(indexHtml, 'hud-bottom-left');
    expect(bottomLeft).not.toBeNull();
    expect(bottomLeft.innerHtml).toContain('id="walk-lever-zone"');

    // No action buttons, links, inputs, or extra widget IDs inside bottom-left
    expect(bottomLeft.innerHtml).not.toMatch(/<button\b|<a\b|<input\b|<select\b/i);
    const leverZone = extractElementById(bottomLeft.innerHtml, 'walk-lever-zone');
    expect(leverZone).not.toBeNull();
    // Ensure nothing outside #walk-lever-zone sits inside #hud-bottom-left
    const remainder = bottomLeft.innerHtml
      .replace(leverZone.outerHtml, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim();
    expect(remainder).toBe('');
  });

  it('places all action and utility controls inside #hud-bottom-right', () => {
    const bottomRight = extractElementById(indexHtml, 'hud-bottom-right');
    expect(bottomRight).not.toBeNull();
    const requiredControls = [
      'btn-view',
      'btn-sprint',
      'btn-jump',
      'btn-dest',
      'btn-time',
      'btn-audio',
      'btn-settings',
    ];
    for (const id of requiredControls) {
      expect(bottomRight.innerHtml, `Missing #${id} in #hud-bottom-right`).toContain(`id="${id}"`);
    }
  });

  it('has ZERO #poi-spot-card shop-info popups anywhere in index.html', () => {
    expect(indexHtml).not.toMatch(/id\s*=\s*["']poi-spot-card["']/i);
    expect(indexHtml).not.toContain('poi-spot-card');
  });

  it('includes core viewport, minimap, and boot progress elements', () => {
    for (const id of ['game-canvas', 'boot-progress', 'minimap-canvas', 'minimap-location', 'hud-clock']) {
      expect(extractElementById(indexHtml, id), `Missing #${id}`).not.toBeNull();
    }
  });
});

describe('sano_pois.json spatial snapping & data integrity', () => {
  const b = meta.bounds;
  const inBoundPois = (poisFile.pois || []).filter(
    (p) => p.x >= b.xMin && p.x <= b.xMax && p.z >= b.zMin && p.z <= b.zMax,
  );

  it('loads a populated POI dataset with valid building ID links', () => {
    expect(Array.isArray(poisFile.pois)).toBe(true);
    expect(inBoundPois.length).toBeGreaterThan(50);

    const brokenBldgRefs = inBoundPois
      .filter((p) => p.bldgId != null && !buildingById.has(p.bldgId))
      .map((p) => ({ id: p.id, name: p.name, bldgId: p.bldgId }));
    expect(brokenBldgRefs).toEqual([]);
  });

  it('snaps every in-bounds POI within reasonable distance of an existing road and building footprint', () => {
    const roadViolations = [];
    const bldgViolations = [];

    for (const poi of inBoundPois) {
      const road = nearestRoadDistance(poi.x, poi.z);
      const bldg = nearestBuildingDistance(poi.x, poi.z);

      // Large school campuses, temple precincts, and parks legitimately sit deeper off-road
      const isLargePrecinct =
        /小学校|中学校|高等学校|厄除け大師|東照宮|梵鐘|地蔵尊|田中正造|お掃除小僧|図書館|城山|公園/.test(
          `${poi.name || ''} ${poi.id || ''}`,
        );
      const maxRoadDist = isLargePrecinct ? 95 : 48;
      const maxBldgDist = isLargePrecinct ? 35 : 25;

      if (road.minDist > maxRoadDist) {
        roadViolations.push({
          id: poi.id,
          name: poi.name,
          roadDist: Number(road.minDist.toFixed(1)),
          limit: maxRoadDist,
        });
      }
      if (bldg.minDist > maxBldgDist) {
        bldgViolations.push({
          id: poi.id,
          name: poi.name,
          bldgDist: Number(bldg.minDist.toFixed(1)),
          limit: maxBldgDist,
        });
      }
    }

    expect(roadViolations).toEqual([]);
    expect(bldgViolations).toEqual([]);
  });
});
