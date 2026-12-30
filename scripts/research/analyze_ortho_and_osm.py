#!/usr/bin/env python3
"""
Analyze Zoom-18 GSI seamlessphoto orthophoto tiles and full OSM Overpass extract
for Central Sano (lat: [36.3075, 36.3215], lon: [139.5695, 139.5865]).

Outputs:
  - /home/antigravity/sano-walk/scripts/research/osm_poi_dump.json
  - /home/antigravity/sano-walk/scripts/research/ortho_building_stats.json
  - Diagnostic summary printed to stdout
"""

from __future__ import annotations

import json
import math
import os
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

# Must match scripts/build_sano_data.py
ORIGIN_LAT = 36.31620
ORIGIN_LON = 139.57895
METERS_PER_LAT = 110963.6
METERS_PER_LON = math.cos(math.radians(ORIGIN_LAT)) * 111319.49

BBOX_LAT_MIN = 36.3075
BBOX_LAT_MAX = 36.3215
BBOX_LON_MIN = 139.5695
BBOX_LON_MAX = 139.5865
ZOOM = 18
TILE_SIZE = 256

ROOT = Path("/home/antigravity/sano-walk")
ORTHO_DIR = ROOT / "scripts" / ".cache" / "ortho18"
OSM_PATH = ROOT / "scripts" / ".cache" / "osm_sano_full.json"
CHUNKS_CORE = ROOT / "public" / "data" / "chunks_core.json"
CHUNKS_REST = ROOT / "public" / "data" / "chunks_rest.json"
OUT_DIR = ROOT / "scripts" / "research"
OUT_POI_DUMP = OUT_DIR / "osm_poi_dump.json"
OUT_ORTHO_STATS = OUT_DIR / "ortho_building_stats.json"


def latlon_to_tile_float(lat: float, lon: float, z: int = ZOOM) -> tuple[float, float]:
    n = 2.0 ** z
    xt = (lon + 180.0) / 360.0 * n
    lat_r = math.radians(lat)
    yt = (1.0 - math.asinh(math.tan(lat_r)) / math.pi) / 2.0 * n
    return xt, yt


def latlon_to_xz(lat: float, lon: float) -> tuple[float, float]:
    x = (lon - ORIGIN_LON) * METERS_PER_LON
    z = (ORIGIN_LAT - lat) * METERS_PER_LAT
    return x, z


def xz_to_latlon(x: float, z: float) -> tuple[float, float]:
    lon = ORIGIN_LON + x / METERS_PER_LON
    lat = ORIGIN_LAT - z / METERS_PER_LAT
    return lat, lon


def poly_area_and_centroid_m(pts_xz: list[tuple[float, float]]) -> tuple[float, float, float]:
    if len(pts_xz) < 3:
        if not pts_xz:
            return 0.0, 0.0, 0.0
        cx = sum(p[0] for p in pts_xz) / len(pts_xz)
        cz = sum(p[1] for p in pts_xz) / len(pts_xz)
        return 0.0, cx, cz
    area2 = 0.0
    cx = 0.0
    cz = 0.0
    n = len(pts_xz)
    for i in range(n):
        x0, z0 = pts_xz[i]
        x1, z1 = pts_xz[(i + 1) % n]
        cross = x0 * z1 - x1 * z0
        area2 += cross
        cx += (x0 + x1) * cross
        cz += (z0 + z1) * cross
    if abs(area2) < 1e-6:
        cx = sum(p[0] for p in pts_xz) / n
        cz = sum(p[1] for p in pts_xz) / n
        return 0.0, cx, cz
    return abs(area2) * 0.5, cx / (3.0 * area2), cz / (3.0 * area2)


def rgb_to_hex(rgb: tuple[float, float, float]) -> str:
    r, g, b = [max(0, min(255, int(round(c)))) for c in rgb]
    return f"#{r:02x}{g:02x}{b:02x}"


def classify_roof(r: float, g: float, b: float, lum_std: float, p90_p10: float) -> tuple[str, str]:
    mx = max(r, g, b)
    mn = min(r, g, b)
    sat = (mx - mn) / mx if mx > 1.0 else 0.0
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Color/material bucket
    if lum < 52:
        mat = "solar_or_very_dark_kawara"
    elif lum < 98 and sat < 0.22:
        mat = "dark_kawara_or_slate"
    elif r > g + 16 and r > b + 20 and lum >= 60:
        mat = "terracotta_or_rust_roof"
    elif (r > b + 14 and g > b + 6 and r >= g - 4) and lum >= 58 and sat >= 0.16:
        mat = "warm_brown_tile_or_galva"
    elif b > r + 10 and b >= g - 6 and sat >= 0.14:
        mat = "blue_steel_or_slate"
    elif g > r + 8 and g > b + 4 and sat >= 0.14:
        mat = "green_metal_roof"
    elif lum >= 175 and sat < 0.14:
        mat = "bright_white_or_light_sheet"
    elif sat < 0.16:
        mat = "flat_concrete_gray" if lum >= 115 else "mid_gray_sheet_or_slate"
    else:
        mat = "muted_tinted_roof"

    # Surface luminance-variance hint (ridge shadow / solar / equipment)
    if p90_p10 >= 75 or lum_std >= 28:
        tex = "high_contrast_pitched_or_mixed"
    elif p90_p10 >= 40 or lum_std >= 16:
        tex = "moderate_relief_or_ridge_shadow"
    else:
        tex = "uniform_flat_or_single_slope"

    return mat, tex


def load_ortho_mosaic() -> tuple[np.ndarray, int, int, int, int, int]:
    tx0_f, ty0_f = latlon_to_tile_float(BBOX_LAT_MAX, BBOX_LON_MIN, ZOOM)
    tx1_f, ty1_f = latlon_to_tile_float(BBOX_LAT_MIN, BBOX_LON_MAX, ZOOM)
    x0, y0 = int(tx0_f), int(ty0_f)
    x1, y1 = int(tx1_f), int(ty1_f)
    w_tiles = x1 - x0 + 1
    h_tiles = y1 - y0 + 1

    mosaic = np.zeros((h_tiles * TILE_SIZE, w_tiles * TILE_SIZE, 3), dtype=np.uint8)
    loaded = 0
    missing = 0
    for tx in range(x0, x1 + 1):
        for ty in range(y0, y1 + 1):
            p = ORTHO_DIR / f"{tx}_{ty}.jpg"
            if p.exists() and p.stat().st_size > 0:
                img = Image.open(p).convert("RGB")
                arr = np.asarray(img, dtype=np.uint8)
                px = (tx - x0) * TILE_SIZE
                py = (ty - y0) * TILE_SIZE
                mosaic[py : py + TILE_SIZE, px : px + TILE_SIZE] = arr
                loaded += 1
            else:
                missing += 1
    print(f"[ORTHO] Loaded {loaded}/{w_tiles * h_tiles} z18 tiles (missing={missing}), mosaic={mosaic.shape[1]}x{mosaic.shape[0]} px")
    return mosaic, x0, y0, x1, y1, loaded


def analyze_buildings_ortho(mosaic: np.ndarray, x0: int, y0: int) -> dict:
    H, W, _ = mosaic.shape
    meters_per_px = math.cos(math.radians(ORIGIN_LAT)) * 156543.03392 / (2.0 ** ZOOM)
    print(f"[ORTHO] Ground resolution at lat {ORIGIN_LAT:.5f}, z{ZOOM}: {meters_per_px:.4f} m/px")

    buildings = []
    for path in (CHUNKS_CORE, CHUNKS_REST):
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        src = "core" if path == CHUNKS_CORE else "rest"
        for ck, chunk in data.items():
            for b in chunk.get("buildings", []):
                buildings.append((src, ck, b))

    roof_mat_counts = Counter()
    roof_tex_counts = Counter()
    roof_by_style = defaultdict(Counter)
    veg_near_high = 0
    park_near_high = 0
    in_ortho_count = 0
    valid_px_count = 0
    eroded_used = 0
    lum_stds = []
    p90_p10s = []
    lums = []
    veg_fracs = []
    asphalt_fracs = []
    sample_records = []
    named_samples = []

    for src, ck, b in buildings:
        pts_xz = b.get("pts") or []
        if len(pts_xz) < 3:
            continue

        px_pts = []
        for x, z in pts_xz:
            lat, lon = xz_to_latlon(x, z)
            tx_f, ty_f = latlon_to_tile_float(lat, lon, ZOOM)
            mx = (tx_f - x0) * TILE_SIZE
            my = (ty_f - y0) * TILE_SIZE
            px_pts.append((mx, my))

        xs = [p[0] for p in px_pts]
        ys = [p[1] for p in px_pts]
        bx0 = int(math.floor(min(xs)))
        by0 = int(math.floor(min(ys)))
        bx1 = int(math.ceil(max(xs)))
        by1 = int(math.ceil(max(ys)))

        if bx0 < 0 or by0 < 0 or bx1 >= W or by1 >= H:
            continue
        in_ortho_count += 1

        # Expand window for nearby ground ring (8 px ≈ 3.85 m)
        pad = 10
        wx0 = max(0, bx0 - pad)
        wy0 = max(0, by0 - pad)
        wx1 = min(W - 1, bx1 + pad)
        wy1 = min(H - 1, by1 + pad)
        ww = wx1 - wx0 + 1
        wh = wy1 - wy0 + 1

        local_pts = [(mx - wx0, my - wy0) for mx, my in px_pts]
        mask_img = Image.new("L", (ww, wh), 0)
        ImageDraw.Draw(mask_img).polygon(local_pts, fill=255)
        mask = np.asarray(mask_img) > 0
        if int(mask.sum()) == 0:
            continue
        valid_px_count += 1

        # Simple 1-px erosion inside numpy so roof edges don't leak shadow/walls
        if ww >= 5 and wh >= 5:
            inner = (
                mask
                & np.roll(mask, 1, axis=0)
                & np.roll(mask, -1, axis=0)
                & np.roll(mask, 1, axis=1)
                & np.roll(mask, -1, axis=1)
            )
            inner[0, :] = False
            inner[-1, :] = False
            inner[:, 0] = False
            inner[:, -1] = False
            if int(inner.sum()) >= 8:
                roof_mask = inner
                eroded_used += 1
            else:
                roof_mask = mask
        else:
            roof_mask = mask

        patch = mosaic[wy0 : wy1 + 1, wx0 : wx1 + 1].astype(np.float32)
        roof_px = patch[roof_mask]
        med_rgb = np.median(roof_px, axis=0)
        mean_rgb = np.mean(roof_px, axis=0)
        lum = 0.299 * roof_px[:, 0] + 0.587 * roof_px[:, 1] + 0.114 * roof_px[:, 2]
        lum_mean = float(np.mean(lum))
        lum_std = float(np.std(lum))
        p10, p25, p75, p90 = [float(v) for v in np.percentile(lum, [10, 25, 75, 90])]
        p90_p10 = p90 - p10

        mat, tex = classify_roof(float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]), lum_std, p90_p10)
        roof_mat_counts[mat] += 1
        roof_tex_counts[tex] += 1
        roof_by_style[b.get("style", "unknown")][mat] += 1
        lum_stds.append(lum_std)
        p90_p10s.append(p90_p10)
        lums.append(lum_mean)

        # Nearby ground ring (outside footprint within pad=10px ≈ 4.8m)
        ring_mask = ~mask
        # exclude outer 2px border if huge, actually just use non-mask in pad box
        # approximate 3px dilation excluded to avoid roof overhang shadow edges
        dil = mask.copy()
        for _ in range(2):
            dil = (
                dil
                | np.roll(dil, 1, axis=0)
                | np.roll(dil, -1, axis=0)
                | np.roll(dil, 1, axis=1)
                | np.roll(dil, -1, axis=1)
            )
        ring_mask = ~dil
        ring_px = patch[ring_mask]
        if len(ring_px) > 0:
            rr, rg, rb = ring_px[:, 0], ring_px[:, 1], ring_px[:, 2]
            rmax = np.maximum(np.maximum(rr, rg), rb)
            rmin = np.minimum(np.minimum(rr, rg), rb)
            rsat = np.where(rmax > 1.0, (rmax - rmin) / np.maximum(rmax, 1.0), 0.0)
            rlum = 0.299 * rr + 0.587 * rg + 0.114 * rb

            # Visible-band vegetation heuristic (green excess over R and B)
            is_veg = (rg > rr + 6.0) & (rg > rb + 6.0) & (rg > 38.0)
            veg_frac = float(np.mean(is_veg))

            # Open asphalt / parking-lot gray heuristic (low sat, mid luminance, not veg)
            is_asphalt = (~is_veg) & (rsat < 0.14) & (rlum >= 65.0) & (rlum <= 185.0)
            asphalt_frac = float(np.mean(is_asphalt))
        else:
            veg_frac = 0.0
            asphalt_frac = 0.0

        veg_fracs.append(veg_frac)
        asphalt_fracs.append(asphalt_frac)
        if veg_frac >= 0.20:
            veg_near_high += 1
        if asphalt_frac >= 0.55:
            park_near_high += 1

        lat_c, lon_c = xz_to_latlon(b["cx"], b["cz"])
        rec = {
            "id": b.get("id"),
            "src": src,
            "chunk": ck,
            "name": b.get("name"),
            "hero": b.get("hero"),
            "style": b.get("style"),
            "roof_existing": b.get("roof"),
            "h": b.get("h"),
            "lat": round(lat_c, 6),
            "lon": round(lon_c, 6),
            "px_total": int(mask.sum()),
            "px_roof_used": int(roof_mask.sum()),
            "roof_median_hex": rgb_to_hex(tuple(med_rgb)),
            "roof_median_rgb": [round(float(c), 1) for c in med_rgb],
            "roof_mean_rgb": [round(float(c), 1) for c in mean_rgb],
            "roof_lum_mean": round(lum_mean, 1),
            "roof_lum_std": round(lum_std, 1),
            "roof_lum_p90_p10": round(p90_p10, 1),
            "roof_lum_iqr": round(p75 - p25, 1),
            "roof_class": mat,
            "roof_texture": tex,
            "near_veg_frac": round(veg_frac, 3),
            "near_asphalt_frac": round(asphalt_frac, 3),
        }

        if b.get("name") or b.get("hero"):
            named_samples.append(rec)
        if len(sample_records) < 25 and src == "core" and int(mask.sum()) >= 120:
            sample_records.append(rec)

    stats = {
        "zoom": ZOOM,
        "ground_resolution_m_per_px": round(meters_per_px, 4),
        "mosaic_size_px": [W, H],
        "total_buildings_in_chunks": len(buildings),
        "buildings_in_ortho_bounds": in_ortho_count,
        "buildings_with_valid_roof_px": valid_px_count,
        "buildings_using_eroded_interior": eroded_used,
        "roof_lum_mean_quantiles": [round(float(v), 1) for v in np.percentile(lums, [5, 25, 50, 75, 95])],
        "roof_lum_std_quantiles": [round(float(v), 1) for v in np.percentile(lum_stds, [5, 25, 50, 75, 95])],
        "roof_p90_p10_quantiles": [round(float(v), 1) for v in np.percentile(p90_p10s, [5, 25, 50, 75, 95])],
        "roof_material_counts": dict(roof_mat_counts.most_common()),
        "roof_texture_counts": dict(roof_tex_counts.most_common()),
        "roof_material_by_style": {k: dict(v.most_common()) for k, v in roof_by_style.items()},
        "nearby_veg_ge_20pct": veg_near_high,
        "nearby_asphalt_ge_55pct": park_near_high,
        "near_veg_frac_quantiles": [round(float(v), 3) for v in np.percentile(veg_fracs, [10, 50, 90])],
        "near_asphalt_frac_quantiles": [round(float(v), 3) for v in np.percentile(asphalt_fracs, [10, 50, 90])],
        "named_or_hero_samples": named_samples[:40],
        "core_samples": sample_records[:25],
    }

    print(f"[ORTHO] Buildings total={len(buildings)}, in_bounds={in_ortho_count}, valid_px={valid_px_count}, eroded_interior={eroded_used}")
    print(f"[ORTHO] Roof luminance mean quantiles (p5/25/50/75/95): {stats['roof_lum_mean_quantiles']}")
    print(f"[ORTHO] Roof luminance std quantiles  (p5/25/50/75/95): {stats['roof_lum_std_quantiles']}")
    print(f"[ORTHO] Roof p90-p10 quantiles        (p5/25/50/75/95): {stats['roof_p90_p10_quantiles']}")
    print(f"[ORTHO] Roof material counts: {dict(roof_mat_counts.most_common())}")
    print(f"[ORTHO] Roof texture counts:  {dict(roof_tex_counts.most_common())}")
    print(f"[ORTHO] Nearby veg>=20%: {veg_near_high} ({veg_near_high/max(1,valid_px_count)*100:.1f}%), open_asphalt>=55%: {park_near_high} ({park_near_high/max(1,valid_px_count)*100:.1f}%)")
    if named_samples:
        print(f"[ORTHO] Named/hero buildings found in chunks: {len(named_samples)}")
        for s in named_samples[:10]:
            print(f"   - {s['name'] or s['hero']} ({s['style']}, h={s['h']}m, px={s['px_roof_used']}): {s['roof_median_hex']} [{s['roof_class']} | {s['roof_texture']}] lum_std={s['roof_lum_std']} veg={s['near_veg_frac']} asp={s['near_asphalt_frac']}")
    return stats


def analyze_osm() -> dict:
    with open(OSM_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)

    elements = data.get("elements", [])
    type_counts = Counter()
    tag_key_counts = Counter()
    specific_counts = Counter()
    nodes_by_id: dict[int, tuple[float, float]] = {}

    for el in elements:
        t = el["type"]
        type_counts[t] += 1
        if t == "node":
            nodes_by_id[el["id"]] = (el["lat"], el["lon"])
        tags = el.get("tags")
        if tags:
            for k in (
                "shop", "amenity", "tourism", "historic", "office", "craft",
                "landuse", "leisure", "railway", "building", "building:levels",
                "roof:shape", "name", "brand", "highway", "natural", "power",
            ):
                if k in tags:
                    tag_key_counts[k] += 1
            if any(k.startswith("addr:") for k in tags):
                tag_key_counts["addr:*"] += 1
            if tags.get("amenity") == "parking":
                specific_counts["amenity=parking"] += 1
            if tags.get("natural") == "tree":
                specific_counts["natural=tree"] += 1
            if tags.get("highway") == "traffic_signals":
                specific_counts["highway=traffic_signals"] += 1
            if tags.get("highway") == "crossing":
                specific_counts["highway=crossing"] += 1
            if tags.get("highway") == "street_lamp":
                specific_counts["highway=street_lamp"] += 1
            if tags.get("power") == "pole":
                specific_counts["power=pole"] += 1
            if tags.get("power") == "tower":
                specific_counts["power=tower"] += 1
            if "roof:colour" in tags:
                specific_counts["roof:colour"] += 1
            if "building:colour" in tags:
                specific_counts["building:colour"] += 1

    def element_geometry_and_center(el: dict) -> tuple[float | None, float | None, list[list[float]], float]:
        t = el["type"]
        if t == "node":
            return el["lat"], el["lon"], [], 0.0
        if t == "way":
            pts_ll = [nodes_by_id[nid] for nid in el.get("nodes", []) if nid in nodes_by_id]
            if not pts_ll:
                return None, None, [], 0.0
            is_closed = len(pts_ll) >= 4 and el["nodes"][0] == el["nodes"][-1]
            pts_xz = [latlon_to_xz(la, lo) for la, lo in (pts_ll[:-1] if is_closed else pts_ll)]
            if is_closed:
                area, cx, cz = poly_area_and_centroid_m(pts_xz)
                clat, clon = xz_to_latlon(cx, cz)
                return clat, clon, [[round(la, 6), round(lo, 6)] for la, lo in pts_ll], area
            else:
                cx = sum(p[0] for p in pts_xz) / len(pts_xz)
                cz = sum(p[1] for p in pts_xz) / len(pts_xz)
                clat, clon = xz_to_latlon(cx, cz)
                return clat, clon, [[round(la, 6), round(lo, 6)] for la, lo in pts_ll], 0.0
        if t == "relation":
            lats, lons = [], []
            ways_by_id = {w["id"]: w for w in elements if w["type"] == "way"}
            for m in el.get("members", []):
                if m["type"] == "node" and m["ref"] in nodes_by_id:
                    la, lo = nodes_by_id[m["ref"]]
                    lats.append(la)
                    lons.append(lo)
                elif m["type"] == "way" and m["ref"] in ways_by_id:
                    for nid in ways_by_id[m["ref"]].get("nodes", []):
                        if nid in nodes_by_id:
                            la, lo = nodes_by_id[nid]
                            lats.append(la)
                            lons.append(lo)
            if lats:
                return sum(lats) / len(lats), sum(lons) / len(lons), [], 0.0
        return None, None, [], 0.0

    # Pre-index ways for fast relation lookup
    ways_by_id = {el["id"]: el for el in elements if el["type"] == "way"}

    def rel_center(el: dict) -> tuple[float | None, float | None]:
        lats, lons = [], []
        for m in el.get("members", []):
            if m["type"] == "node" and m["ref"] in nodes_by_id:
                la, lo = nodes_by_id[m["ref"]]
                lats.append(la); lons.append(lo)
            elif m["type"] == "way" and m["ref"] in ways_by_id:
                for nid in ways_by_id[m["ref"]].get("nodes", []):
                    if nid in nodes_by_id:
                        la, lo = nodes_by_id[nid]
                        lats.append(la); lons.append(lo)
        if lats:
            return sum(lats) / len(lats), sum(lons) / len(lons)
        return None, None

    named_pois = []
    parking = []
    railways = []
    parks_and_leisure = []
    traffic_signals = []
    trees = []
    power_poles = []
    rich_buildings = []
    poi_cat_counts = Counter()

    for el in elements:
        tags = el.get("tags")
        if not tags:
            continue
        t = el["type"]
        if t == "relation":
            lat, lon = rel_center(el)
            pts_ll = []
            area = 0.0
        else:
            lat, lon, pts_ll, area = element_geometry_and_center(el)
        if lat is None or lon is None:
            continue
        xm, zm = latlon_to_xz(lat, lon)

        # Traffic signals
        if t == "node" and tags.get("highway") == "traffic_signals":
            traffic_signals.append({
                "id": el["id"], "lat": round(lat, 6), "lon": round(lon, 6),
                "x_m": round(xm, 2), "z_m": round(zm, 2), "tags": tags,
            })

        # Trees
        if t == "node" and tags.get("natural") == "tree":
            trees.append({
                "id": el["id"], "lat": round(lat, 6), "lon": round(lon, 6),
                "x_m": round(xm, 2), "z_m": round(zm, 2), "tags": tags,
            })

        # Power poles
        if t == "node" and tags.get("power") == "pole":
            power_poles.append({
                "id": el["id"], "lat": round(lat, 6), "lon": round(lon, 6),
                "x_m": round(xm, 2), "z_m": round(zm, 2), "tags": tags,
            })

        # Parking
        if tags.get("amenity") == "parking":
            parking.append({
                "id": el["id"], "type": t,
                "lat": round(lat, 6), "lon": round(lon, 6),
                "x_m": round(xm, 2), "z_m": round(zm, 2),
                "area_m2": round(area, 1),
                "name": tags.get("name"),
                "parking": tags.get("parking"),
                "surface": tags.get("surface"),
                "access": tags.get("access"),
                "fee": tags.get("fee"),
                "capacity": tags.get("capacity"),
                "pts_count": len(pts_ll),
                "pts_latlon": pts_ll if len(pts_ll) <= 40 else pts_ll[::2],
            })

        # Railways
        if "railway" in tags:
            railways.append({
                "id": el["id"], "type": t, "railway": tags.get("railway"),
                "name": tags.get("name"), "operator": tags.get("operator"),
                "lat": round(lat, 6), "lon": round(lon, 6),
                "x_m": round(xm, 2), "z_m": round(zm, 2),
                "pts_count": len(pts_ll),
                "tags": tags,
            })

        # Parks & leisure & key landuse
        if tags.get("leisure") in ("park", "garden", "playground", "pitch", "sports_centre", "nature_reserve", "common") or (
            tags.get("landuse") in ("recreation_ground", "forest", "grass", "meadow", "cemetery", "village_green", "commercial", "retail")
        ):
            parks_and_leisure.append({
                "id": el["id"], "type": t,
                "leisure": tags.get("leisure"), "landuse": tags.get("landuse"),
                "name": tags.get("name"),
                "lat": round(lat, 6), "lon": round(lon, 6),
                "x_m": round(xm, 2), "z_m": round(zm, 2),
                "area_m2": round(area, 1),
                "pts_count": len(pts_ll),
                "tags": tags,
            })

        # Buildings with rich semantic tags
        if "building" in tags and any(
            k in tags for k in ("name", "building:levels", "roof:shape", "roof:colour", "building:colour", "building:material", "shop", "amenity", "tourism", "historic", "office", "craft", "brand")
        ):
            rich_buildings.append({
                "id": el["id"], "type": t,
                "name": tags.get("name"),
                "brand": tags.get("brand"),
                "building": tags.get("building"),
                "levels": tags.get("building:levels"),
                "roof_shape": tags.get("roof:shape"),
                "roof_colour": tags.get("roof:colour"),
                "building_colour": tags.get("building:colour"),
                "building_material": tags.get("building:material"),
                "lat": round(lat, 6), "lon": round(lon, 6),
                "x_m": round(xm, 2), "z_m": round(zm, 2),
                "area_m2": round(area, 1),
                "tags": tags,
            })

        # Named POIs (skip pure unnamed geometry or unnamed roads)
        has_name_or_brand = bool(tags.get("name") or tags.get("brand"))
        cat_key = None
        for ck in ("shop", "amenity", "tourism", "historic", "office", "craft", "healthcare", "leisure", "railway", "building", "landuse", "man_made", "place"):
            if ck in tags:
                cat_key = f"{ck}={tags[ck]}"
                break
        if has_name_or_brand and cat_key is not None:
            addr = {k: v for k, v in tags.items() if k.startswith("addr:")}
            poi_cat_counts[cat_key.split("=")[0]] += 1
            named_pois.append({
                "id": el["id"],
                "type": t,
                "name": tags.get("name"),
                "name_en": tags.get("name:en"),
                "brand": tags.get("brand"),
                "category": cat_key,
                "lat": round(lat, 6),
                "lon": round(lon, 6),
                "x_m": round(xm, 2),
                "z_m": round(zm, 2),
                "area_m2": round(area, 1),
                "building_levels": tags.get("building:levels"),
                "roof_shape": tags.get("roof:shape"),
                "addr": addr if addr else None,
                "tags": tags,
            })

    # Sort named POIs cleanly by category then name
    named_pois.sort(key=lambda r: (r["category"], r["name"] or r["brand"] or ""))

    dump = {
        "bbox": {
            "lat_min": BBOX_LAT_MIN, "lat_max": BBOX_LAT_MAX,
            "lon_min": BBOX_LON_MIN, "lon_max": BBOX_LON_MAX,
        },
        "source": "https://overpass.private.coffee/api/interpreter",
        "cache_file": str(OSM_PATH),
        "summary": {
            "total_elements": len(elements),
            "by_type": dict(type_counts),
            "tag_key_counts": dict(tag_key_counts.most_common()),
            "specific_counts": dict(specific_counts.most_common()),
            "named_pois_count": len(named_pois),
            "named_pois_by_primary_tag": dict(poi_cat_counts.most_common()),
            "parking_count": len(parking),
            "parking_total_area_m2": round(sum(p["area_m2"] for p in parking), 1),
            "railways_count": len(railways),
            "parks_and_leisure_count": len(parks_and_leisure),
            "traffic_signals_count": len(traffic_signals),
            "trees_count": len(trees),
            "power_poles_count": len(power_poles),
            "rich_buildings_count": len(rich_buildings),
        },
        "named_pois": named_pois,
        "parking": parking,
        "railways": railways,
        "parks_and_leisure": parks_and_leisure,
        "traffic_signals": traffic_signals,
        "trees": trees,
        "power_poles": power_poles,
        "rich_buildings": rich_buildings,
    }

    print(f"[OSM] Total elements: {len(elements)} -> {dict(type_counts)}")
    print(f"[OSM] Tag counts: {dict(tag_key_counts.most_common())}")
    print(f"[OSM] Specific:   {dict(specific_counts.most_common())}")
    print(f"[OSM] Extracted: named_pois={len(named_pois)}, parking={len(parking)} ({dump['summary']['parking_total_area_m2']} m2), railways={len(railways)}, parks_leisure={len(parks_and_leisure)}, traffic_signals={len(traffic_signals)}, trees={len(trees)}, power_poles={len(power_poles)}, rich_buildings={len(rich_buildings)}")
    print("[OSM] Sample named POIs by primary tag:", dict(poi_cat_counts.most_common()))
    for r in named_pois[:15]:
        print(f"   - [{r['category']}] {r['name']} ({r['lat']}, {r['lon']})")
    return dump


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    mosaic, x0, y0, x1, y1, loaded = load_ortho_mosaic()
    ortho_stats = analyze_buildings_ortho(mosaic, x0, y0)
    ortho_stats["tiles_loaded"] = loaded
    ortho_stats["tile_range"] = {"x": [x0, x1], "y": [y0, y1]}

    with open(OUT_ORTHO_STATS, "w", encoding="utf-8") as f:
        json.dump(ortho_stats, f, ensure_ascii=False, indent=2)
    print(f"[WRITE] {OUT_ORTHO_STATS} ({OUT_ORTHO_STATS.stat().st_size:,} bytes)")

    osm_dump = analyze_osm()
    with open(OUT_POI_DUMP, "w", encoding="utf-8") as f:
        json.dump(osm_dump, f, ensure_ascii=False, indent=2)
    print(f"[WRITE] {OUT_POI_DUMP} ({OUT_POI_DUMP.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
