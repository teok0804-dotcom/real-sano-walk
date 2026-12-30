#!/usr/bin/env python3
"""
Blender BVHTree City Lighting Baker for Sano Walk ("Blender: 街の光を先に計算")

Runs inside headless Blender 4.0.2:
    /usr/bin/blender -b --factory-startup -P /home/antigravity/sano-walk/scripts/bake_city_lighting.py

Builds a unified 3D BVHTree containing all 6,523 Sano City buildings across
public/data/chunks_core.json and public/data/chunks_rest.json plus the terrain
heightfield from public/data/terrain.json.

For each building, raytraces from facade midpoints around the footprint at
lower (y + 1.8m) and mid (y + 0.55*h) heights:
  - 16 hemispherical sky-dome rays -> updates b["ao"] in [0.34, 0.96] (3 decimals)
  - 16:20 late-afternoon WSW directional sun rays
    Vector((-0.62, 0.56, 0.55)).normalized() -> writes b["sun"] in [0.0, 1.0] (2 decimals)

All existing fields in both JSON bundles are preserved intact.
"""

from __future__ import annotations

import json
import math
import os
import time
from typing import Dict, List, Tuple

from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon

DATA_DIR = "/home/antigravity/sano-walk/public/data"
TERRAIN_PATH = os.path.join(DATA_DIR, "terrain.json")
CORE_PATH = os.path.join(DATA_DIR, "chunks_core.json")
REST_PATH = os.path.join(DATA_DIR, "chunks_rest.json")

# World coordinates: +Y up, +X east, +Z south.
# 16:20 late-afternoon WSW directional sun vector (pointing toward the sun).
SUN_DIR = Vector((-0.62, 0.56, 0.55)).normalized()

NUM_SKY_RAYS = 16
SKY_MAX_DIST = 48.0
SUN_MAX_DIST = 180.0
WALL_OFFSET = 0.25
AO_MIN = 0.34
AO_MAX = 0.96
MAX_SAMPLE_EDGES = 8


def build_sky_local_dirs(count: int = NUM_SKY_RAYS) -> List[Tuple[float, float, float]]:
    """
    Generate 16 stratified/golden-angle unit directions in local facade space:
      +x_local = tangent along facade edge
      +y_local = world UP (sky)
      +z_local = outward facade normal

    Covers the visible upper-outward quarter-sphere (sky dome seen by a vertical wall),
    keeping elevation above the horizon so walls on open boulevards stay near 1.0 while
    walls in narrow alleys hit opposite facades.
    """
    dirs: List[Tuple[float, float, float]] = []
    golden_angle = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(count):
        # Elevation sine from ~0.12 (7 deg) to ~0.96 (74 deg)
        t = (i + 0.5) / count
        sin_el = 0.12 + 0.84 * t
        cos_el = math.sqrt(max(0.0, 1.0 - sin_el * sin_el))

        # Spread azimuth across [-80 deg, +80 deg] around outward normal
        frac = ((i * golden_angle) / (2.0 * math.pi)) % 1.0
        az = (frac - 0.5) * math.radians(160.0)

        lx = math.sin(az) * cos_el
        ly = sin_el
        lz = math.cos(az) * cos_el
        # Renormalize just in case
        inv = 1.0 / math.sqrt(lx * lx + ly * ly + lz * lz)
        dirs.append((lx * inv, ly * inv, lz * inv))
    return dirs


SKY_LOCAL_DIRS = build_sky_local_dirs(NUM_SKY_RAYS)


def signed_area_xz(pts: List[List[float]]) -> float:
    n = len(pts)
    area = 0.0
    for i in range(n):
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % n]
        area += x0 * z1 - x1 * z0
    return area


def add_terrain_to_bvh(
    verts: List[Tuple[float, float, float]],
    polys: List[Tuple[int, ...]],
    poly_owner: List[int],
) -> None:
    if not os.path.exists(TERRAIN_PATH):
        print(f"[warn] terrain file not found: {TERRAIN_PATH}")
        return

    with open(TERRAIN_PATH, "r", encoding="utf-8") as f:
        t = json.load(f)

    x_min = float(t["xMin"])
    x_max = float(t["xMax"])
    z_min = float(t["zMin"])
    z_max = float(t["zMax"])
    cols = int(t["cols"])
    rows = int(t["rows"])
    heights = t["heights"]

    dx = (x_max - x_min) / max(1, cols - 1)
    dz = (z_max - z_min) / max(1, rows - 1)

    base_v = len(verts)
    for r in range(rows):
        z = z_min + r * dz
        row_h = heights[r]
        for c in range(cols):
            x = x_min + c * dx
            verts.append((x, float(row_h[c]), z))

    for r in range(rows - 1):
        r0 = base_v + r * cols
        r1 = base_v + (r + 1) * cols
        for c in range(cols - 1):
            polys.append((r0 + c, r1 + c, r1 + c + 1, r0 + c + 1))
            poly_owner.append(-1)  # terrain owner


def add_building_to_bvh(
    b: dict,
    b_idx: int,
    verts: List[Tuple[float, float, float]],
    polys: List[Tuple[int, ...]],
    poly_owner: List[int],
) -> None:
    pts = b["pts"]
    n = len(pts)
    if n < 3:
        return

    # Drop duplicate closing vertex if present
    if n > 3 and abs(pts[0][0] - pts[-1][0]) < 1e-4 and abs(pts[0][1] - pts[-1][1]) < 1e-4:
        pts = pts[:-1]
        n = len(pts)
    if n < 3:
        return

    y0 = float(b["y"]) - 0.5  # embed slightly to avoid ground light leaks
    y1 = float(b["y"]) + float(b["h"])

    base_v = len(verts)
    for x, z in pts:
        verts.append((float(x), y0, float(z)))
    for x, z in pts:
        verts.append((float(x), y1, float(z)))

    # Wall quads
    for i in range(n):
        j = (i + 1) % n
        b0 = base_v + i
        b1 = base_v + j
        t1 = base_v + n + j
        t0 = base_v + n + i
        polys.append((b0, b1, t1, t0))
        poly_owner.append(b_idx)

    # Roof tessellation (handles concave footprints accurately)
    if n == 3:
        polys.append((base_v + n, base_v + n + 1, base_v + n + 2))
        poly_owner.append(b_idx)
    elif n == 4:
        polys.append((base_v + n, base_v + n + 1, base_v + n + 2, base_v + n + 3))
        poly_owner.append(b_idx)
    else:
        poly_2d = [Vector((float(x), float(z), 0.0)) for x, z in pts]
        try:
            tris = tessellate_polygon([poly_2d])
            for tri in tris:
                if len(tri) == 3 and tri[0] != tri[1] and tri[1] != tri[2] and tri[0] != tri[2]:
                    polys.append((base_v + n + tri[0], base_v + n + tri[1], base_v + n + tri[2]))
                    poly_owner.append(b_idx)
        except Exception:
            # Fallback simple fan if tessellate_polygon encounters degenerate input
            for i in range(1, n - 1):
                polys.append((base_v + n, base_v + n + i, base_v + n + i + 1))
                poly_owner.append(b_idx)


def extract_sample_edges(pts: List[List[float]]) -> List[Tuple[float, float, float, float, float, float, float]]:
    """
    Returns up to MAX_SAMPLE_EDGES facade samples as:
      (mid_x, mid_z, nx, nz, tx, tz, length)
    where (nx, 0, nz) is outward unit normal and (tx, 0, tz) is unit edge tangent.
    """
    n = len(pts)
    if n > 3 and abs(pts[0][0] - pts[-1][0]) < 1e-4 and abs(pts[0][1] - pts[-1][1]) < 1e-4:
        pts = pts[:-1]
        n = len(pts)
    if n < 3:
        return []

    orient = 1.0 if signed_area_xz(pts) >= 0.0 else -1.0
    edges = []
    cum = []
    total_len = 0.0
    for i in range(n):
        x0, z0 = float(pts[i][0]), float(pts[i][1])
        x1, z1 = float(pts[(i + 1) % n][0]), float(pts[(i + 1) % n][1])
        dx = x1 - x0
        dz = z1 - z0
        length = math.hypot(dx, dz)
        if length < 0.35:
            continue
        inv = 1.0 / length
        tx, tz = dx * inv, dz * inv
        # For positive signed area in (x, z), outward normal is (dz, -dx)
        nx, nz = (dz * inv) * orient, (-dx * inv) * orient
        mx, mz = 0.5 * (x0 + x1), 0.5 * (z0 + z1)
        edges.append((mx, mz, nx, nz, tx, tz, length))
        total_len += length
        cum.append(total_len)

    if not edges:
        return []

    if len(edges) <= MAX_SAMPLE_EDGES:
        return edges

    # Evenly sample MAX_SAMPLE_EDGES positions by cumulative arc length
    selected = []
    seen_idx = set()
    for k in range(MAX_SAMPLE_EDGES):
        target = (k + 0.5) / MAX_SAMPLE_EDGES * total_len
        # Find edge containing target
        idx = 0
        while idx < len(cum) - 1 and cum[idx] < target:
            idx += 1
        if idx not in seen_idx:
            seen_idx.add(idx)
            selected.append(edges[idx])
    return selected


def ray_cast_ignore_self_close(
    bvh: BVHTree,
    poly_owner: List[int],
    origin: Vector,
    direction: Vector,
    max_dist: float,
    self_idx: int,
) -> float | None:
    """
    Cast a ray and return hit distance, or None if unoccluded within max_dist.
    Skips ultra-close (< 0.35m) self-hits caused by corner bevels or numerical graze.
    """
    cur_origin = origin
    remaining = max_dist
    traveled = 0.0
    for _ in range(3):
        hit_loc, _hit_n, hit_idx, hit_dist = bvh.ray_cast(cur_origin, direction, remaining)
        if hit_idx is None:
            return None
        total_dist = traveled + hit_dist
        if poly_owner[hit_idx] == self_idx and total_dist < 0.35:
            step = hit_dist + 0.08
            if step >= remaining:
                return None
            cur_origin = hit_loc + direction * 0.08
            remaining -= step
            traveled += step
            continue
        return total_dist
    return None


def bake_building(
    bvh: BVHTree,
    poly_owner: List[int],
    b: dict,
    b_idx: int,
) -> Tuple[float, float, float]:
    """
    Returns (ao_value, sun_value, avg_nearest_hit_dist) for a building.
    """
    edges = extract_sample_edges(b["pts"])
    by = float(b["y"])
    bh = float(b["h"])

    if not edges:
        # Degenerate footprint fallback: cast from above centroid
        origin = Vector((float(b["cx"]), by + 0.55 * bh + 0.5, float(b["cz"])))
        hit = ray_cast_ignore_self_close(bvh, poly_owner, origin, SUN_DIR, SUN_MAX_DIST, b_idx)
        return 0.72, (0.0 if hit is not None else 1.0), SKY_MAX_DIST

    y_low = by + min(1.8, max(0.8, 0.35 * bh))
    y_mid = by + 0.55 * bh
    heights_and_weights = (
        (y_low, 0.55, 0.45),  # (y, ao_weight, sun_weight)
        (y_mid, 0.45, 0.55),
    )

    ao_num = 0.0
    ao_den = 0.0
    hit_dist_sum = 0.0
    hit_dist_cnt = 0

    sun_num = 0.0
    sun_den = 0.0

    # Also track fallback unoccluded fraction if all walls are somehow edge-on to sun
    all_sun_num = 0.0
    all_sun_den = 0.0

    sx_dir, sy_dir, sz_dir = SUN_DIR.x, SUN_DIR.y, SUN_DIR.z

    for mx, mz, nx, nz, tx, tz, length in edges:
        # Cap extreme edge-length dominance while still favoring long primary facades
        w_edge = min(length, 28.0)
        ox = mx + nx * WALL_OFFSET
        oz = mz + nz * WALL_OFFSET

        ndotl = nx * sx_dir + nz * sz_dir

        for sy, w_ao_h, w_sun_h in heights_and_weights:
            origin = Vector((ox, sy, oz))

            # 16 hemispherical sky-dome rays oriented around outward wall normal
            occ_sum = 0.0
            for lx, ly, lz in SKY_LOCAL_DIRS:
                rd = Vector((
                    tx * lx + nx * lz,
                    ly,
                    tz * lx + nz * lz,
                ))
                dist = ray_cast_ignore_self_close(bvh, poly_owner, origin, rd, SKY_MAX_DIST, b_idx)
                if dist is not None:
                    # Smooth street-canyon falloff: nearby walls (<12m) occlude strongly,
                    # distant blocks (~40m across wide boulevards) shade softly.
                    u = dist / SKY_MAX_DIST
                    occ = (1.0 - u) ** 1.45
                    occ_sum += occ
                    hit_dist_sum += dist
                else:
                    hit_dist_sum += SKY_MAX_DIST
                hit_dist_cnt += 1

            sky_open = 1.0 - (occ_sum / NUM_SKY_RAYS)
            w_ao = w_edge * w_ao_h
            ao_num += sky_open * w_ao
            ao_den += w_ao

            # 16:20 late-afternoon WSW directional sun ray
            if ndotl > 0.04:
                s_hit = ray_cast_ignore_self_close(bvh, poly_owner, origin, SUN_DIR, SUN_MAX_DIST, b_idx)
                lit = 0.0 if s_hit is not None else 1.0
                w_sun = w_edge * w_sun_h * ndotl
                sun_num += lit * w_sun
                sun_den += w_sun
            elif ndotl > -0.05:
                s_hit = ray_cast_ignore_self_close(bvh, poly_owner, origin, SUN_DIR, SUN_MAX_DIST, b_idx)
                lit = 0.0 if s_hit is not None else 1.0
                w_sun = w_edge * w_sun_h
                all_sun_num += lit * w_sun
                all_sun_den += w_sun

    sky_open_avg = ao_num / ao_den if ao_den > 0.0 else 0.72
    # Map raw sky openness smoothly into [0.34, 0.96] with realistic canyon contrast
    ao_val = AO_MIN + (AO_MAX - AO_MIN) * max(0.0, min(1.0, sky_open_avg))
    ao_val = max(AO_MIN, min(AO_MAX, round(ao_val, 3)))

    if sun_den > 0.0:
        sun_raw = sun_num / sun_den
    elif all_sun_den > 0.0:
        sun_raw = all_sun_num / all_sun_den
    else:
        origin = Vector((float(b["cx"]), y_mid + 0.5, float(b["cz"])))
        s_hit = ray_cast_ignore_self_close(bvh, poly_owner, origin, SUN_DIR, SUN_MAX_DIST, b_idx)
        sun_raw = 0.0 if s_hit is not None else 1.0

    sun_val = max(0.0, min(1.0, round(sun_raw, 2)))
    avg_hit_d = (hit_dist_sum / hit_dist_cnt) if hit_dist_cnt > 0 else SKY_MAX_DIST
    return ao_val, sun_val, avg_hit_d


def percentile(sorted_vals: List[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(round(p / 100.0 * (len(sorted_vals) - 1)))))
    return sorted_vals[idx]


def main() -> None:
    t0 = time.perf_counter()
    print("=== Sano Walk Blender BVHTree City Lighting Baker ===")
    print(f"SUN_DIR (16:20 WSW, +Y up): ({SUN_DIR.x:.4f}, {SUN_DIR.y:.4f}, {SUN_DIR.z:.4f})")

    with open(CORE_PATH, "r", encoding="utf-8") as f:
        core_data: Dict[str, dict] = json.load(f)
    with open(REST_PATH, "r", encoding="utf-8") as f:
        rest_data: Dict[str, dict] = json.load(f)

    # Collect references to all buildings across both bundles
    buildings: List[Tuple[str, str, dict]] = []
    for label, bundle in (("core", core_data), ("rest", rest_data)):
        for ck, chunk in bundle.items():
            for b in chunk.get("buildings", []):
                buildings.append((label, ck, b))

    total_buildings = len(buildings)
    print(f"Loaded {total_buildings} buildings (core={sum(1 for x in buildings if x[0]=='core')}, "
          f"rest={sum(1 for x in buildings if x[0]=='rest')})")

    # Snapshot non-lighting keys for integrity verification
    orig_ids = [b["id"] for _, _, b in buildings]
    orig_key_sets = [frozenset(b.keys()) for _, _, b in buildings]

    # Build unified 3D BVHTree (terrain + all buildings)
    verts: List[Tuple[float, float, float]] = []
    polys: List[Tuple[int, ...]] = []
    poly_owner: List[int] = []

    add_terrain_to_bvh(verts, polys, poly_owner)
    terrain_polys = len(polys)
    for b_idx, (_label, _ck, b) in enumerate(buildings):
        add_building_to_bvh(b, b_idx, verts, polys, poly_owner)

    bvh = BVHTree.FromPolygons(verts, polys)
    t_bvh = time.perf_counter()
    print(
        f"Built BVHTree: {len(verts)} verts, {len(polys)} polys "
        f"(terrain={terrain_polys}, buildings={len(polys) - terrain_polys}) "
        f"in {t_bvh - t0:.2f}s"
    )

    # Raytrace every building
    ao_all: List[float] = []
    sun_all: List[float] = []
    ao_core: List[float] = []
    sun_core: List[float] = []
    ao_rest: List[float] = []
    sun_rest: List[float] = []
    old_ao_all: List[float] = []
    alley_ao: List[float] = []
    alley_sun: List[float] = []
    open_ao: List[float] = []
    open_sun: List[float] = []

    for b_idx, (label, _ck, b) in enumerate(buildings):
        old_ao_all.append(float(b.get("ao", 0.0)))
        ao_val, sun_val, avg_hit_d = bake_building(bvh, poly_owner, b, b_idx)
        b["ao"] = ao_val
        b["sun"] = sun_val

        ao_all.append(ao_val)
        sun_all.append(sun_val)
        if label == "core":
            ao_core.append(ao_val)
            sun_core.append(sun_val)
        else:
            ao_rest.append(ao_val)
            sun_rest.append(sun_val)

        if avg_hit_d < 24.0:
            alley_ao.append(ao_val)
            alley_sun.append(sun_val)
        elif avg_hit_d > 38.0:
            open_ao.append(ao_val)
            open_sun.append(sun_val)

        if (b_idx + 1) % 1500 == 0 or (b_idx + 1) == total_buildings:
            print(f"  Baked {b_idx + 1}/{total_buildings} ({time.perf_counter() - t_bvh:.2f}s)")

    # Integrity check before writing
    assert len(buildings) == total_buildings
    for b_idx, (_label, _ck, b) in enumerate(buildings):
        assert b["id"] == orig_ids[b_idx]
        assert frozenset(b.keys()) == (orig_key_sets[b_idx] | {"ao", "sun"})
        assert AO_MIN <= b["ao"] <= AO_MAX
        assert 0.0 <= b["sun"] <= 1.0

    # Save compact JSON bundles back (preserving UTF-8 Japanese names)
    with open(CORE_PATH, "w", encoding="utf-8") as f:
        json.dump(core_data, f, ensure_ascii=False, separators=(",", ":"))
    with open(REST_PATH, "w", encoding="utf-8") as f:
        json.dump(rest_data, f, ensure_ascii=False, separators=(",", ":"))

    t_done = time.perf_counter()

    ao_s = sorted(ao_all)
    sun_s = sorted(sun_all)
    print(f"\n=== Completed in {t_done - t0:.2f}s ===")
    print(f"Old AO: min={min(old_ao_all):.3f}, median={percentile(sorted(old_ao_all), 50):.3f}, "
          f"max={max(old_ao_all):.3f}")
    print(f"New AO (all {total_buildings}): min={ao_s[0]:.3f}, p10={percentile(ao_s, 10):.3f}, "
          f"p25={percentile(ao_s, 25):.3f}, median={percentile(ao_s, 50):.3f}, "
          f"p75={percentile(ao_s, 75):.3f}, p90={percentile(ao_s, 90):.3f}, "
          f"max={ao_s[-1]:.3f}, mean={sum(ao_all)/len(ao_all):.3f}")
    print(f"New AO core ({len(ao_core)}): mean={sum(ao_core)/len(ao_core):.3f}, "
          f"min={min(ao_core):.3f}, max={max(ao_core):.3f}")
    print(f"New AO rest ({len(ao_rest)}): mean={sum(ao_rest)/len(ao_rest):.3f}, "
          f"min={min(ao_rest):.3f}, max={max(ao_rest):.3f}")
    print(f"New SUN (all {total_buildings}): min={sun_s[0]:.2f}, p10={percentile(sun_s, 10):.2f}, "
          f"p25={percentile(sun_s, 25):.2f}, median={percentile(sun_s, 50):.2f}, "
          f"p75={percentile(sun_s, 75):.2f}, p90={percentile(sun_s, 90):.2f}, "
          f"max={sun_s[-1]:.2f}, mean={sum(sun_all)/len(sun_all):.2f}")
    print(f"New SUN core ({len(sun_core)}): mean={sum(sun_core)/len(sun_core):.2f}")
    print(f"New SUN rest ({len(sun_rest)}): mean={sum(sun_rest)/len(sun_rest):.2f}")
    if alley_ao and open_ao:
        print(
            f"Street-canyon contrast (mean sky-ray free path, max={SKY_MAX_DIST:.0f}m):\n"
            f"  Narrow alley (<24m, n={len(alley_ao)}): "
            f"AO mean={sum(alley_ao)/len(alley_ao):.3f}, SUN mean={sum(alley_sun)/len(alley_sun):.2f}\n"
            f"  Wide/open    (>38m, n={len(open_ao)}): "
            f"AO mean={sum(open_ao)/len(open_ao):.3f}, SUN mean={sum(open_sun)/len(open_sun):.2f}"
        )


if __name__ == "__main__":
    main()
