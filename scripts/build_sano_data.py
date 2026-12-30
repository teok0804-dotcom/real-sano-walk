#!/usr/bin/env python3
"""
Offline geospatial data builder for Real Sano Walk (Tochigi / Sano Central).
Fuses:
  1. GSI Optimal Vector Tiles (optimal_bvmap-v1, z16): BldA, RdCL, RdEdg, RailCL, Anno, WA
  2. GSI 5m/10m Elevation Tiles (dem5a_png z15 + dem_png z14 fallback)
  3. OpenStreetMap Overpass API: building levels/types, street names, landmarks, parks, signals
Outputs lightweight pre-baked 200m x 200m chunks, terrain DEM grid, minimap data,
street-facing signboard anchors, and verified collision-free fast-travel destinations.
"""

import argparse
import io
import json
import math
import os
import struct
import subprocess
import sys
from collections import defaultdict
from PIL import Image

# Origin: Sano Station South Exit Plaza
ORIGIN_LAT = 36.31620
ORIGIN_LON = 139.57895

# Walkable bounding box: Shiroyama Park (North) -> Sano Station -> City Hall -> Yakuyoke Daishi (SW)
LAT_MIN = 36.3088
LAT_MAX = 36.3208
LON_MIN = 139.5698
LON_MAX = 139.5842

METERS_PER_LAT = 110963.6
METERS_PER_LON = math.cos(math.radians(ORIGIN_LAT)) * 111319.49

CHUNK_SIZE = 200.0
OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "data"))
CACHE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".cache"))


def latlon_to_xz(lat: float, lon: float) -> tuple[float, float]:
    """Convert WGS84 (lat, lon) to right-handed Three.js meters (+X=East, +Z=South, -Z=North)."""
    x = (lon - ORIGIN_LON) * METERS_PER_LON
    z = (ORIGIN_LAT - lat) * METERS_PER_LAT
    return x, z


def tile_xy_to_latlon(z: int, tx: int, ty: int, px_frac: float, py_frac: float) -> tuple[float, float]:
    n = 2.0 ** z
    lon = (tx + px_frac) / n * 360.0 - 180.0
    lat_rad = math.atan(math.sinh(math.pi * (1.0 - 2.0 * (ty + py_frac) / n)))
    lat = math.degrees(lat_rad)
    return lat, lon


def latlon_to_tile(lat: float, lon: float, z: int) -> tuple[int, int, float, float]:
    n = 2.0 ** z
    xt = (lon + 180.0) / 360.0 * n
    lat_r = math.radians(lat)
    yt = (1.0 - math.asinh(math.tan(lat_r)) / math.pi) / 2.0 * n
    tx, ty = int(xt), int(yt)
    return tx, ty, xt - tx, yt - ty


def fetch_cached(key: str, url: str, post_data: str | None = None) -> bytes:
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, key)
    if os.path.exists(path) and os.path.getsize(path) > 0:
        with open(path, "rb") as f:
            return f.read()
    cmd = ["curl", "-4", "-sL", "-A", "RealSanoWalkBuilder/1.0", "-m", "25"]
    if post_data is not None:
        cmd += ["--data-urlencode", f"data={post_data}"]
    cmd.append(url)
    data = subprocess.check_output(cmd)
    if data:
        with open(path, "wb") as f:
            f.write(data)
    return data


# ---------------- Pure-Python Mapbox Vector Tile (.pbf) Decoder ----------------

def read_varint(buf: bytes, pos: int) -> tuple[int, int]:
    res = 0
    shift = 0
    while True:
        b = buf[pos]
        pos += 1
        res |= (b & 0x7F) << shift
        if not (b & 0x80):
            return res, pos
        shift += 7


def decode_zigzag(n: int) -> int:
    return (n >> 1) ^ -(n & 1)


def skip_field(buf: bytes, pos: int, wtype: int) -> int:
    if wtype == 0:
        _, pos = read_varint(buf, pos)
    elif wtype == 1:
        pos += 8
    elif wtype == 2:
        l, pos = read_varint(buf, pos)
        pos += l
    elif wtype == 5:
        pos += 4
    return pos


def parse_mvt_value(buf: bytes):
    pos = 0
    end = len(buf)
    while pos < end:
        tag, pos = read_varint(buf, pos)
        field, wtype = tag >> 3, tag & 7
        if field == 1 and wtype == 2:
            l, pos = read_varint(buf, pos)
            return buf[pos:pos + l].decode("utf-8", "replace")
        elif field == 2 and wtype == 5:
            return struct.unpack("<f", buf[pos:pos + 4])[0]
        elif field == 3 and wtype == 1:
            return struct.unpack("<d", buf[pos:pos + 8])[0]
        elif field in (4, 5) and wtype == 0:
            v, _ = read_varint(buf, pos)
            return v
        elif field == 6 and wtype == 0:
            v, _ = read_varint(buf, pos)
            return decode_zigzag(v)
        elif field == 7 and wtype == 0:
            v, _ = read_varint(buf, pos)
            return bool(v)
        else:
            pos = skip_field(buf, pos, wtype)
    return None


def decode_mvt_geometry(gtype: int, cmds: list[int]):
    """Returns list of paths/rings in tile extent coordinates [(x, y), ...]."""
    idx = 0
    cx, cy = 0, 0
    paths = []
    cur = []
    n = len(cmds)
    while idx < n:
        cmd_int = cmds[idx]
        idx += 1
        cmd_id = cmd_int & 0x7
        count = cmd_int >> 3
        if cmd_id == 1:  # MoveTo
            for _ in range(count):
                if cur and gtype in (1, 2):
                    paths.append(cur)
                dx = decode_zigzag(cmds[idx])
                dy = decode_zigzag(cmds[idx + 1])
                idx += 2
                cx += dx
                cy += dy
                cur = [(cx, cy)]
        elif cmd_id == 2:  # LineTo
            for _ in range(count):
                dx = decode_zigzag(cmds[idx])
                dy = decode_zigzag(cmds[idx + 1])
                idx += 2
                cx += dx
                cy += dy
                cur.append((cx, cy))
        elif cmd_id == 7:  # ClosePath
            if cur:
                if cur[0] != cur[-1]:
                    cur.append(cur[0])
                paths.append(cur)
                cur = []
    if cur:
        paths.append(cur)
    return paths


def parse_mvt(buf: bytes) -> dict:
    pos = 0
    end = len(buf)
    layers = {}
    while pos < end:
        tag, pos = read_varint(buf, pos)
        field, wtype = tag >> 3, tag & 7
        if field == 3 and wtype == 2:
            llen, pos = read_varint(buf, pos)
            lbuf = buf[pos:pos + llen]
            pos += llen
            layer = parse_mvt_layer(lbuf)
            layers[layer["name"]] = layer
        else:
            pos = skip_field(buf, pos, wtype)
    return layers


def parse_mvt_layer(buf: bytes) -> dict:
    pos = 0
    end = len(buf)
    name = ""
    extent = 4096
    keys = []
    values = []
    raw_features = []
    while pos < end:
        tag, pos = read_varint(buf, pos)
        field, wtype = tag >> 3, tag & 7
        if field == 1 and wtype == 2:
            l, pos = read_varint(buf, pos)
            name = buf[pos:pos + l].decode()
            pos += l
        elif field == 2 and wtype == 2:
            l, pos = read_varint(buf, pos)
            raw_features.append(buf[pos:pos + l])
            pos += l
        elif field == 3 and wtype == 2:
            l, pos = read_varint(buf, pos)
            keys.append(buf[pos:pos + l].decode())
            pos += l
        elif field == 4 and wtype == 2:
            l, pos = read_varint(buf, pos)
            values.append(parse_mvt_value(buf[pos:pos + l]))
            pos += l
        elif field == 5 and wtype == 0:
            extent, pos = read_varint(buf, pos)
        else:
            pos = skip_field(buf, pos, wtype)

    features = []
    for fbuf in raw_features:
        fpos = 0
        fend = len(fbuf)
        gtype = 0
        tags = []
        geom = []
        while fpos < fend:
            ftag, fpos = read_varint(fbuf, fpos)
            ffield, fwtype = ftag >> 3, ftag & 7
            if ffield == 2 and fwtype == 2:
                l, fpos = read_varint(fbuf, fpos)
                end_t = fpos + l
                while fpos < end_t:
                    v, fpos = read_varint(fbuf, fpos)
                    tags.append(v)
            elif ffield == 3 and fwtype == 0:
                gtype, fpos = read_varint(fbuf, fpos)
            elif ffield == 4 and fwtype == 2:
                l, fpos = read_varint(fbuf, fpos)
                end_g = fpos + l
                while fpos < end_g:
                    v, fpos = read_varint(fbuf, fpos)
                    geom.append(v)
            else:
                fpos = skip_field(fbuf, fpos, fwtype)
        props = {keys[tags[i]]: values[tags[i + 1]] for i in range(0, len(tags) - 1, 2)}
        paths = decode_mvt_geometry(gtype, geom)
        features.append({"type": gtype, "props": props, "paths": paths})
    return {"name": name, "extent": extent, "features": features}


# ---------------- Geometry Helpers ----------------

def poly_area_and_centroid(pts: list[tuple[float, float]]) -> tuple[float, float, float]:
    """Signed area (in XZ plane) and centroid (cx, cz)."""
    if len(pts) < 3:
        return 0.0, 0.0, 0.0
    a = 0.0
    cx = 0.0
    cz = 0.0
    n = len(pts)
    for i in range(n):
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % n]
        cross = x0 * z1 - x1 * z0
        a += cross
        cx += (x0 + x1) * cross
        cz += (z0 + z1) * cross
    if abs(a) < 1e-6:
        avg_x = sum(p[0] for p in pts) / n
        avg_z = sum(p[1] for p in pts) / n
        return 0.0, avg_x, avg_z
    area = 0.5 * a
    cx /= (6.0 * area)
    cz /= (6.0 * area)
    return area, cx, cz


def simplify_ring(pts: list[tuple[float, float]], tol: float = 0.22) -> list[tuple[float, float]]:
    """Remove near-duplicate and collinear vertices to keep mesh data ultra-compact."""
    if len(pts) > 1 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 0.05:
        pts = pts[:-1]
    cleaned = []
    for p in pts:
        if not cleaned or math.hypot(p[0] - cleaned[-1][0], p[1] - cleaned[-1][1]) >= tol:
            cleaned.append(p)
    if len(cleaned) > 2 and math.hypot(cleaned[0][0] - cleaned[-1][0], cleaned[0][1] - cleaned[-1][1]) < tol:
        cleaned.pop()
    if len(cleaned) < 3:
        return cleaned
    # Remove near-collinear points
    out = []
    m = len(cleaned)
    for i in range(m):
        p_prev = cleaned[(i - 1) % m]
        p_cur = cleaned[i]
        p_next = cleaned[(i + 1) % m]
        vx1, vz1 = p_cur[0] - p_prev[0], p_cur[1] - p_prev[1]
        vx2, vz2 = p_next[0] - p_cur[0], p_next[1] - p_cur[1]
        l1 = math.hypot(vx1, vz1)
        l2 = math.hypot(vx2, vz2)
        if l1 < 1e-4 or l2 < 1e-4:
            continue
        sin_th = abs(vx1 * vz2 - vz1 * vx2) / (l1 * l2)
        if sin_th > 0.035 or (l1 + l2) > 28.0:
            out.append(p_cur)
    return out if len(out) >= 3 else cleaned


def point_in_poly(px: float, pz: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if ((zi > pz) != (zj > pz)) and (px < (xj - xi) * (pz - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def dist_point_to_seg(px: float, pz: float, ax: float, az: float, bx: float, bz: float) -> tuple[float, float, float]:
    vx, vz = bx - ax, bz - az
    l2 = vx * vx + vz * vz
    if l2 < 1e-8:
        return math.hypot(px - ax, pz - az), ax, az
    t = max(0.0, min(1.0, ((px - ax) * vx + (pz - az) * vz) / l2))
    qx, qz = ax + t * vx, az + t * vz
    return math.hypot(px - qx, pz - qz), qx, qz


# ---------------- Elevation Sampler (GSI 5m + 10m DEM) ----------------

class DemSampler:
    def __init__(self):
        self.tiles = {}

    def _get_tile(self, kind: str, z: int, tx: int, ty: int):
        key = (kind, z, tx, ty)
        if key in self.tiles:
            return self.tiles[key]
        raw = fetch_cached(
            f"{kind}_{z}_{tx}_{ty}.png",
            f"https://cyberjapandata.gsi.go.jp/xyz/{kind}/{z}/{tx}/{ty}.png"
        )
        if raw[:4] == b"\x89PNG":
            im = Image.open(io.BytesIO(raw)).convert("RGB")
            self.tiles[key] = im
        else:
            self.tiles[key] = None
        return self.tiles[key]

    def sample_raw_latlon(self, lat: float, lon: float) -> float:
        for kind, z in [("dem5a_png", 15), ("dem_png", 14)]:
            tx, ty, fx, fy = latlon_to_tile(lat, lon, z)
            im = self._get_tile(kind, z, tx, ty)
            if im is None:
                continue
            px = min(255, max(0, int(fx * 256)))
            py = min(255, max(0, int(fy * 256)))
            r, g, b = im.getpixel((px, py))
            v = (r << 16) + (g << 8) + b
            if v != 0x800000:
                return v * 0.01 if v < 0x800000 else (v - 0x1000000) * 0.01
        return 34.53

    def sample_xz_abs(self, x: float, z: float) -> float:
        lat = ORIGIN_LAT - z / METERS_PER_LAT
        lon = ORIGIN_LON + x / METERS_PER_LON
        return self.sample_raw_latlon(lat, lon)


def build_terrain_grid(dem: DemSampler, x_min: float, x_max: float, z_min: float, z_max: float, cols: int = 88, rows: int = 88):
    base_elev = dem.sample_raw_latlon(ORIGIN_LAT, ORIGIN_LON)
    raw_grid = []
    for r in range(rows):
        zf = z_min + (z_max - z_min) * (r / (rows - 1))
        row_vals = []
        for c in range(cols):
            xf = x_min + (x_max - x_min) * (c / (cols - 1))
            h = dem.sample_xz_abs(xf, zf) - base_elev
            row_vals.append(h)
        raw_grid.append(row_vals)

    # Gentle 3x3 box smoothing so street surfaces glide smoothly while preserving Shiroyama Hill (+21m)
    smooth_grid = []
    for r in range(rows):
        s_row = []
        for c in range(cols):
            acc = 0.0
            wsum = 0.0
            for dr in (-1, 0, 1):
                for dc in (-1, 0, 1):
                    rr = min(rows - 1, max(0, r + dr))
                    cc = min(cols - 1, max(0, c + dc))
                    w = 4.0 if (dr == 0 and dc == 0) else (2.0 if (dr == 0 or dc == 0) else 1.0)
                    acc += raw_grid[rr][cc] * w
                    wsum += w
            s_row.append(round(acc / wsum, 2))
        smooth_grid.append(s_row)

    def query_y(x: float, z: float) -> float:
        u = max(0.0, min(1.0, (x - x_min) / (x_max - x_min))) * (cols - 1)
        v = max(0.0, min(1.0, (z - z_min) / (z_max - z_min))) * (rows - 1)
        c0 = min(cols - 2, int(u))
        r0 = min(rows - 2, int(v))
        du = u - c0
        dv = v - r0
        h00 = smooth_grid[r0][c0]
        h10 = smooth_grid[r0][c0 + 1]
        h01 = smooth_grid[r0 + 1][c0]
        h11 = smooth_grid[r0 + 1][c0 + 1]
        return (h00 * (1 - du) + h10 * du) * (1 - dv) + (h01 * (1 - du) + h11 * du) * dv

    return {
        "xMin": round(x_min, 1),
        "xMax": round(x_max, 1),
        "zMin": round(z_min, 1),
        "zMax": round(z_max, 1),
        "cols": cols,
        "rows": rows,
        "baseElevationM": round(base_elev, 2),
        "heights": smooth_grid,
    }, query_y


# ---------------- Main Pipeline ----------------

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify", action="store_true", help="Run integrity assertions after building")
    args = parser.parse_args()

    os.makedirs(os.path.join(OUT_DIR, "chunks"), exist_ok=True)
    x_min, z_min = latlon_to_xz(LAT_MAX, LON_MIN)  # NW corner -> min X, min Z (-Z is North)
    x_max, z_max = latlon_to_xz(LAT_MIN, LON_MAX)  # SE corner -> max X, max Z (+Z is South)
    # Pad slightly for smooth horizon
    pad = 40.0
    t_xmin, t_xmax = x_min - pad, x_max + pad
    t_zmin, t_zmax = z_min - pad, z_max + pad

    print(f"[1/5] Sampling GSI 5m/10m DEM over Sano Central ({x_max - x_min:.0f}m x {z_max - z_min:.0f}m)...")
    dem = DemSampler()
    terrain_data, sample_y = build_terrain_grid(dem, t_xmin, t_xmax, t_zmin, t_zmax)

    print("[2/5] Fetching OpenStreetMap semantic buildings, roads, parks, signals & landmarks...")
    osm_query = f"""
    [out:json][timeout:25];
    (
      way["building"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
      way["highway"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
      way["leisure"="park"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
      way["amenity"="place_of_worship"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
      node["highway"~"traffic_signals|crossing"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
      node["amenity"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
      node["shop"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
    );
    out body geom;
    """
    osm_raw = fetch_cached("osm_sano_central.json", "https://overpass.private.coffee/api/interpreter", osm_query)
    osm_json = json.loads(osm_raw.decode("utf-8"))

    osm_buildings = []
    osm_named_streets = []
    osm_parks = []
    osm_signals = []
    osm_crossings = []

    for el in osm_json.get("elements", []):
        tags = el.get("tags", {})
        if el["type"] == "way" and "geometry" in el:
            pts = [latlon_to_xz(pt["lat"], pt["lon"]) for pt in el["geometry"]]
            if "building" in tags and len(pts) >= 3:
                _, cx, cz = poly_area_and_centroid(pts)
                osm_buildings.append({"cx": cx, "cz": cz, "pts": pts, "tags": tags})
            if "highway" in tags and len(pts) >= 2:
                osm_named_streets.append({"pts": pts, "tags": tags})
            if tags.get("leisure") == "park" or (tags.get("amenity") == "place_of_worship" and len(pts) >= 3):
                kind = "park" if tags.get("leisure") == "park" else "temple_grounds"
                ring = simplify_ring(pts, 0.5)
                if len(ring) >= 3:
                    osm_parks.append({
                        "kind": kind,
                        "name": tags.get("name", ""),
                        "pts": [[round(p[0], 2), round(p[1], 2)] for p in ring]
                    })
        elif el["type"] == "node":
            x, z = latlon_to_xz(el["lat"], el["lon"])
            if x_min <= x <= x_max and z_min <= z <= z_max:
                if tags.get("highway") == "traffic_signals":
                    osm_signals.append((x, z))
                elif tags.get("highway") == "crossing":
                    osm_crossings.append((x, z))

    # Spatial index for OSM buildings (25m cells)
    osm_bldg_grid = defaultdict(list)
    for ob in osm_buildings:
        gx, gz = int(ob["cx"] // 25), int(ob["cz"] // 25)
        osm_bldg_grid[(gx, gz)].append(ob)

    print("[3/5] Decoding GSI optimal_bvmap-v1 Zoom 16 vector tiles for Central Sano...")
    tx0, ty0, _, _ = latlon_to_tile(LAT_MAX, LON_MIN, 16)
    tx1, ty1, _, _ = latlon_to_tile(LAT_MIN, LON_MAX, 16)

    raw_gsi_buildings = []
    roads = []
    railways = []
    annos = []
    water_areas = []

    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            pbf = fetch_cached(
                f"gsi_bvmap_16_{tx}_{ty}.pbf",
                f"https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/16/{tx}/{ty}.pbf"
            )
            if not pbf or pbf.startswith(b"<"):
                continue
            layers = parse_mvt(pbf)

            # Buildings (BldA)
            if "BldA" in layers:
                ext = float(layers["BldA"]["extent"])
                for feat in layers["BldA"]["features"]:
                    vt_code = feat["props"].get("vt_code", 3101)
                    for ring_px in feat["paths"]:
                        if len(ring_px) < 4:
                            continue
                        pts = []
                        for px, py in ring_px:
                            lat, lon = tile_xy_to_latlon(16, tx, ty, px / ext, py / ext)
                            pts.append(latlon_to_xz(lat, lon))
                        ring = simplify_ring(pts, 0.18)
                        if len(ring) < 3:
                            continue
                        area, cx, cz = poly_area_and_centroid(ring)
                        if abs(area) < 6.5:
                            continue
                        if not (x_min - 25 <= cx <= x_max + 25 and z_min - 25 <= cz <= z_max + 25):
                            continue
                        # Enforce counter-clockwise in XZ (positive area or consistent winding)
                        if area < 0:
                            ring = list(reversed(ring))
                            area = -area
                        raw_gsi_buildings.append({
                            "cx": cx,
                            "cz": cz,
                            "area": area,
                            "vt_code": vt_code,
                            "pts": ring,
                        })

            # Road centerlines with surveyed width (RdCL)
            if "RdCL" in layers:
                ext = float(layers["RdCL"]["extent"])
                for feat in layers["RdCL"]["features"]:
                    props = feat["props"]
                    vt_w_cm = props.get("vt_width", 0)
                    rnk = props.get("vt_rnkwidth", "")
                    rdctg = props.get("vt_rdctg", "")
                    if vt_w_cm and vt_w_cm > 80:
                        width_m = max(2.8, min(28.0, vt_w_cm / 100.0))
                    elif "13m" in rnk and "19.5" in rnk:
                        width_m = 15.5
                    elif "5.5m-13m" in rnk:
                        width_m = 8.8
                    elif "3m-5.5m" in rnk:
                        width_m = 4.6
                    else:
                        width_m = 3.5
                    for path_px in feat["paths"]:
                        if len(path_px) < 2:
                            continue
                        pts = []
                        for px, py in path_px:
                            lat, lon = tile_xy_to_latlon(16, tx, ty, px / ext, py / ext)
                            x, z = latlon_to_xz(lat, lon)
                            pts.append((x, z))
                        # Keep if any point inside padded bbox
                        if any(x_min - 40 <= p[0] <= x_max + 40 and z_min - 40 <= p[1] <= z_max + 40 for p in pts):
                            roads.append({
                                "width": round(width_m, 2),
                                "cat": rdctg,
                                "pts": [[round(p[0], 2), round(p[1], 2)] for p in pts]
                            })

            # Railways (RailCL)
            if "RailCL" in layers:
                ext = float(layers["RailCL"]["extent"])
                for feat in layers["RailCL"]["features"]:
                    for path_px in feat["paths"]:
                        if len(path_px) < 2:
                            continue
                        pts = []
                        for px, py in path_px:
                            lat, lon = tile_xy_to_latlon(16, tx, ty, px / ext, py / ext)
                            pts.append(latlon_to_xz(lat, lon))
                        if any(x_min - 40 <= p[0] <= x_max + 40 and z_min - 40 <= p[1] <= z_max + 40 for p in pts):
                            railways.append([[round(p[0], 2), round(p[1], 2)] for p in pts])

            # Water areas (WA)
            if "WA" in layers:
                ext = float(layers["WA"]["extent"])
                for feat in layers["WA"]["features"]:
                    for ring_px in feat["paths"]:
                        if len(ring_px) < 4:
                            continue
                        pts = [latlon_to_xz(*tile_xy_to_latlon(16, tx, ty, px / ext, py / ext)) for px, py in ring_px]
                        ring = simplify_ring(pts, 0.4)
                        if len(ring) >= 3 and any(x_min - 40 <= p[0] <= x_max + 40 and z_min - 40 <= p[1] <= z_max + 40 for p in ring):
                            water_areas.append([[round(p[0], 2), round(p[1], 2)] for p in ring])

            # Annotations (Anno)
            if "Anno" in layers:
                ext = float(layers["Anno"]["extent"])
                for feat in layers["Anno"]["features"]:
                    txt = feat["props"].get("vt_text", "")
                    if not txt or not feat["paths"]:
                        continue
                    px, py = feat["paths"][0][0]
                    lat, lon = tile_xy_to_latlon(16, tx, ty, px / ext, py / ext)
                    x, z = latlon_to_xz(lat, lon)
                    if x_min <= x <= x_max and z_min <= z <= z_max:
                        annos.append({"text": txt, "x": round(x, 1), "z": round(z, 1), "code": feat["props"].get("vt_code", 0)})

    # Deduplicate tile-border buildings by 1.2m centroid bucket
    dedup_buildings = []
    seen_buckets = {}
    for b in sorted(raw_gsi_buildings, key=lambda item: -item["area"]):
        bx, bz = int(round(b["cx"] / 1.4)), int(round(b["cz"] / 1.4))
        conflict = False
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                prev = seen_buckets.get((bx + dx, bz + dz))
                if prev and math.hypot(prev["cx"] - b["cx"], prev["cz"] - b["cz"]) < 1.5 and abs(prev["area"] - b["area"]) / max(prev["area"], 1.0) < 0.35:
                    conflict = True
                    break
            if conflict:
                break
        if not conflict:
            seen_buckets[(bx, bz)] = b
            dedup_buildings.append(b)

    # Match OSM street names onto major GSI road segments
    named_street_segs = []
    for st in osm_named_streets:
        nm = st["tags"].get("name", "")
        hwy = st["tags"].get("highway", "")
        if nm:
            pts = st["pts"]
            for i in range(len(pts) - 1):
                named_street_segs.append((nm, hwy, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]))

    for r in roads:
        pts = r["pts"]
        mx, mz = pts[len(pts) // 2]
        best_nm = ""
        best_d = 14.0
        for nm, _, ax, az, bx, bz in named_street_segs:
            d, _, _ = dist_point_to_seg(mx, mz, ax, az, bx, bz)
            if d < best_d:
                best_d = d
                best_nm = nm
        if best_nm:
            r["name"] = best_nm

    # Build wide-road segment spatial index (width >= 7.5m) for commercial frontage & signboard placement
    wide_road_segs = []
    for r in roads:
        if r["width"] >= 7.0:
            pts = r["pts"]
            nm = r.get("name", "")
            for i in range(len(pts) - 1):
                wide_road_segs.append((pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r["width"], nm))

    print(f"[4/5] Enriching {len(dedup_buildings)} buildings with heights, roof styles, baked AO & signboard anchors...")

    # Spatial grid for neighbor clearance (AO calculation)
    bldg_spatial = defaultdict(list)
    for idx, b in enumerate(dedup_buildings):
        bldg_spatial[(int(b["cx"] // 25), int(b["cz"] // 25))].append((idx, b))

    # Hero landmark bounding anchors so custom multi-part 3D landmark architecture aligns cleanly
    # 1. Sano Station (36.31667, 139.57898) -> (x ~ +3, z ~ -52)
    # 2. Sano City Hall (36.31436, 139.57833) -> (x ~ -55, z ~ +204)
    # 3. Sano Yakuyoke Daishi Main Hall & Gate (36.31086, 139.57189) -> (x ~ -632, z ~ +592)
    landmarks_meta = []

    enriched_buildings = []
    signboard_anchors = []

    for idx, b in enumerate(dedup_buildings):
        cx, cz = b["cx"], b["cz"]
        gx, gz = int(cx // 25), int(cz // 25)

        # Match OSM building metadata
        matched_tags = {}
        best_osm_d = 14.0
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for ob in osm_bldg_grid.get((gx + dx, gz + dz), []):
                    d = math.hypot(ob["cx"] - cx, ob["cz"] - cz)
                    if d < best_osm_d and (d < 5.5 or point_in_poly(cx, cz, ob["pts"])):
                        best_osm_d = d
                        matched_tags = ob["tags"]

        # Nearest wide road distance
        min_road_d = 999.0
        near_road_name = ""
        near_qx, near_qz = cx, cz
        for ax, az, bx, bz, rw, rnm in wide_road_segs:
            if abs(cx - 0.5 * (ax + bx)) > 70 or abs(cz - 0.5 * (az + bz)) > 70:
                continue
            d, qx, qz = dist_point_to_seg(cx, cz, ax, az, bx, bz)
            edge_d = max(0.0, d - rw * 0.5)
            if edge_d < min_road_d:
                min_road_d = edge_d
                near_road_name = rnm
                near_qx, near_qz = qx, qz

        # Nearest neighbor building edge distance (for baked street-canyon AO)
        min_nb_d = 20.0
        r_approx = math.sqrt(b["area"] / math.pi)
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for jdx, nb in bldg_spatial.get((gx + dx, gz + dz), []):
                    if jdx == idx:
                        continue
                    cd = math.hypot(nb["cx"] - cx, nb["cz"] - cz) - r_approx - math.sqrt(nb["area"] / math.pi)
                    if cd < min_nb_d:
                        min_nb_d = max(0.8, cd)

        # Determine building archetype, height, and roof style
        name = matched_tags.get("name", "")
        btag = matched_tags.get("building", "")
        amenity = matched_tags.get("amenity", "")
        tourism = matched_tags.get("tourism", "")
        shop = matched_tags.get("shop", "")
        vt_code = b["vt_code"]

        # Deterministic pseudo-random seed from coordinates
        h_seed = abs(math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1.0

        style = "residential"
        roof = "pitched"  # 'flat', 'pitched', 'temple', 'canopy'
        is_hero = ""

        if "佐野市役所" in name or (amenity == "townhall" and b["area"] > 400):
            style = "civic_modern"
            roof = "flat"
            height = 28.5
            is_hero = "city_hall"
        elif ("佐野厄除" in name or btag == "temple" or matched_tags.get("religion") == "buddhist") and math.hypot(cx - (-632), cz - 592) < 95:
            style = "temple"
            roof = "temple"
            height = 13.5 if b["area"] > 180 else 7.8
            is_hero = "yakuyoke_temple"
        elif math.hypot(cx - 4.0, cz - (-56.0)) < 48 and (vt_code in (3102, 3111) or b["area"] > 260):
            style = "station"
            roof = "flat"
            height = 12.5 if vt_code != 3111 else 5.8
            is_hero = "sano_station"
        elif tourism == "hotel" or btag == "hotel" or "ホテル" in name or "サンルート" in name:
            style = "hotel"
            roof = "flat"
            height = 21.0 + round(h_seed * 6.0, 1)
        elif "NTT" in name or "銀行" in name or amenity == "bank":
            style = "office"
            roof = "flat"
            height = 16.5 if "銀行" in name else 23.0
        elif "観光物産会館" in name or "さのまるの家" in name or "陶芸館" in name:
            style = "cultural_retail"
            roof = "pitched" if "陶芸館" in name else "flat"
            height = 9.2
        elif vt_code == 3102:  # Reinforced concrete commercial/public
            style = "commercial" if min_road_d < 22 else "office"
            roof = "flat"
            base_lv = 3 + int(h_seed * 3.2) + (1 if b["area"] > 350 else 0)
            height = base_lv * 3.55
        elif vt_code == 3111:  # Canopy / arcade
            style = "canopy"
            roof = "flat"
            height = 5.0
        else:
            if shop or amenity in ("restaurant", "cafe", "fast_food", "pharmacy") or btag in ("retail", "commercial") or (min_road_d < 15.0 and b["area"] > 75 and cz > -80):
                style = "shophouse"
                roof = "flat" if h_seed > 0.42 else "pitched"
                lv = 2 + (1 if (h_seed > 0.68 and min_road_d < 10.0) else 0)
                height = lv * 3.45
            else:
                style = "residential"
                roof = "pitched" if b["area"] < 240 else "flat"
                lv = 2 if h_seed > 0.22 else 1
                height = 3.6 + (lv - 1) * 3.1 + h_seed * 0.6

        # Override with explicit OSM building:levels / height if present (unless hero landmark)
        if not is_hero:
            if "height" in matched_tags:
                try:
                    height = max(3.5, float(str(matched_tags["height"]).replace("m", "").strip()))
                except ValueError:
                    pass
            elif "building:levels" in matched_tags:
                try:
                    lv_osm = max(1.0, float(str(matched_tags["building:levels"]).split(";")[0]))
                    height = lv_osm * (3.5 if style in ("commercial", "office", "hotel", "shophouse") else 3.15)
                except ValueError:
                    pass

        ground_y = round(sample_y(cx, cz), 2)
        ao_ground = round(min(0.92, 0.44 + 0.46 * min(min_nb_d, 10.0) / 10.0), 3)

        b_entry = {
            "id": idx,
            "cx": round(cx, 2),
            "cz": round(cz, 2),
            "y": ground_y,
            "h": round(height, 2),
            "style": style,
            "roof": roof,
            "ao": ao_ground,
            "seed": round(h_seed, 4),
            "pts": [[round(p[0], 2), round(p[1], 2)] for p in b["pts"]],
        }
        if name:
            b_entry["name"] = name
        if is_hero:
            b_entry["hero"] = is_hero
            landmarks_meta.append({
                "hero": is_hero,
                "name": name or is_hero,
                "cx": round(cx, 2),
                "cz": round(cz, 2),
                "y": ground_y,
                "h": round(height, 2),
                "area": round(b["area"], 1),
            })

        enriched_buildings.append(b_entry)

        # Attach street-facing fictionalized Sano signboard anchor on commercial/shophouse walls along major streets
        if style in ("commercial", "shophouse", "cultural_retail", "hotel") and min_road_d < 14.0 and len(signboard_anchors) < 160:
            ring = b["pts"]
            best_wall = None
            best_score = -1e9
            to_road_x, to_road_z = near_qx - cx, near_qz - cz
            rl = math.hypot(to_road_x, to_road_z) + 1e-6
            to_road_x /= rl
            to_road_z /= rl
            for i in range(len(ring)):
                p0 = ring[i]
                p1 = ring[(i + 1) % len(ring)]
                wx, wz = p1[0] - p0[0], p1[1] - p0[1]
                wlen = math.hypot(wx, wz)
                if wlen < 3.6:
                    continue
                # Outward normal for CCW polygon in XZ (+X right, +Z down): (wz, -wx) or check dot with (mid - centroid)
                mx, mz = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
                nx, nz = -wz / wlen, wx / wlen
                if (mx - cx) * nx + (mz - cz) * nz < 0:
                    nx, nz = -nx, -nz
                align = nx * to_road_x + nz * to_road_z
                score = align * 10.0 + min(wlen, 12.0) * 0.25
                if align > 0.45 and score > best_score:
                    best_score = score
                    best_wall = (mx, mz, nx, nz, wlen)
            if best_wall is not None:
                mx, mz, nx, nz, wlen = best_wall
                zone = "ekimae"
                if "例幣使" in near_road_name or (110 < cz < 380 and -260 < cx < 160):
                    zone = "ramen_street"
                elif math.hypot(cx - (-610), cz - 540) < 220 or "殿町" in near_road_name:
                    zone = "yakuyoke"
                signboard_anchors.append({
                    "x": round(mx + nx * 0.16, 2),
                    "y": round(ground_y + min(3.4, height * 0.52), 2),
                    "z": round(mz + nz * 0.16, 2),
                    "nx": round(nx, 3),
                    "nz": round(nz, 3),
                    "w": round(min(wlen * 0.72, 5.4), 2),
                    "bh": round(height, 2),
                    "zone": zone,
                    "seed": round(h_seed, 4),
                })

    # Build crosswalks & traffic signals at major intersections
    intersections = []
    # Cluster OSM traffic signals (within 26m = single intersection)
    used_sig = [False] * len(osm_signals)
    for i, (sx, sz) in enumerate(osm_signals):
        if used_sig[i]:
            continue
        grp = [(sx, sz)]
        used_sig[i] = True
        for j in range(i + 1, len(osm_signals)):
            if not used_sig[j] and math.hypot(osm_signals[j][0] - sx, osm_signals[j][1] - sz) < 28.0:
                used_sig[j] = True
                grp.append(osm_signals[j])
        ix = sum(p[0] for p in grp) / len(grp)
        iz = sum(p[1] for p in grp) / len(grp)
        # Find dominant intersecting road angle
        best_ang = 0.0
        best_w = 0.0
        for ax, az, bx, bz, rw, _ in wide_road_segs:
            d, _, _ = dist_point_to_seg(ix, iz, ax, az, bx, bz)
            if d < 18.0 and rw > best_w:
                best_w = rw
                best_ang = math.atan2(bz - az, bx - ax)
        intersections.append({
            "x": round(ix, 2),
            "y": round(sample_y(ix, iz), 2),
            "z": round(iz, 2),
            "angle": round(best_ang, 3),
            "width": round(max(8.0, best_w), 1),
        })

    # Ensure key Central Sano intersections always have crisp crosswalks + signals even if untagged in OSM
    guaranteed_crossings = [
        ("佐野駅南口前", -5.0, 26.0),
        ("佐野市役所前", -20.0, 198.0),
        ("大町・例幣使街道", -34.0, 332.0),
        ("殿町通り交差点", -232.0, 168.0),
        ("佐野厄除け大師北", -576.0, 498.0),
    ]
    for _, gx_pt, gz_pt in guaranteed_crossings:
        if all(math.hypot(it["x"] - gx_pt, it["z"] - gz_pt) > 38.0 for it in intersections):
            best_ang = 1.57
            best_w = 11.0
            for ax, az, bx, bz, rw, _ in wide_road_segs:
                d, _, _ = dist_point_to_seg(gx_pt, gz_pt, ax, az, bx, bz)
                if d < 25.0 and rw > best_w:
                    best_w = rw
                    best_ang = math.atan2(bz - az, bx - ax)
            intersections.append({
                "x": round(gx_pt, 2),
                "y": round(sample_y(gx_pt, gz_pt), 2),
                "z": round(gz_pt, 2),
                "angle": round(best_ang, 3),
                "width": round(best_w, 1),
            })

    # Helper to guarantee a spawn coordinate is completely clear of all building footprints (min 2.0m clearance)
    def ensure_safe_spawn(tx_m: float, tz_m: float) -> tuple[float, float]:
        def is_clear(px: float, pz: float) -> bool:
            for b in enriched_buildings:
                if abs(b["cx"] - px) > 45 or abs(b["cz"] - pz) > 45:
                    continue
                pts = b["pts"]
                if point_in_poly(px, pz, pts):
                    return False
                for i in range(len(pts)):
                    p0 = pts[i]
                    p1 = pts[(i + 1) % len(pts)]
                    d, _, _ = dist_point_to_seg(px, pz, p0[0], p0[1], p1[0], p1[1])
                    if d < 1.6:
                        return False
            return True

        if is_clear(tx_m, tz_m):
            return round(tx_m, 2), round(tz_m, 2)
        for radius in [2.5, 5.0, 8.0, 12.0, 16.0, 22.0, 28.0]:
            for step in range(16):
                ang = (2.0 * math.pi * step) / 16.0
                cx_t = tx_m + math.cos(ang) * radius
                cz_t = tz_m + math.sin(ang) * radius
                if is_clear(cx_t, cz_t):
                    return round(cx_t, 2), round(cz_t, 2)
        return round(tx_m, 2), round(tz_m, 2)

    raw_destinations = [
        {
            "id": "sano_station",
            "name": "佐野駅南口 駅前通り",
            "subtitle": "橋上駅舎・ペデストリアンデッキと駅前ロータリー",
            "x": -5.0,
            "z": 18.0,
            "yaw": -0.06,  # Facing South down Ekimae-dori crosswalk & commercial skyline
        },
        {
            "id": "city_hall",
            "name": "佐野市役所前 交差点",
            "subtitle": "近代的な7階建て市庁舎とケヤキ並木のメインストリート",
            "x": -11.5,
            "z": 168.0,
            "yaw": -0.85,  # Open 4-way intersection (16m clearance) framing the entire 7-story City Hall
        },
        {
            "id": "ramen_street",
            "name": "例幣使街道・大町（ラーメン横丁）",
            "subtitle": "青竹手打ち佐野らーめん・名物いもフライの看板が並ぶ歴史街道",
            "x": -36.0,
            "z": 309.6,
            "yaw": -1.62,  # Facing West straight down surveyed Reiheishi Kaido (-41.6,309.8 -> -137.8,304.5)
        },
        {
            "id": "yakuyoke_daishi",
            "name": "佐野厄除け大師（惣宗寺）前",
            "subtitle": "朱塗りの山門・黄金の鐘楼・本堂と石灯籠の参道",
            "x": -598.0,
            "z": 540.0,
            "yaw": -0.87,  # Facing Southwest straight through Sanmon Gate at Golden Bell & Main Hall
        },
        {
            "id": "shiroyama_park",
            "name": "城山公園（佐野城跡）",
            "subtitle": "駅北口にそびえる標高差約22mの緑豊かな城跡公園",
            "x": -1.5,
            "z": -270.0,
            "yaw": -3.05,  # Facing North toward park monument, gazebo, grove & Ashio mountains
        },
    ]

    destinations = []
    for d in raw_destinations:
        sx, sz = ensure_safe_spawn(d["x"], d["z"])
        destinations.append({
            **d,
            "x": sx,
            "y": round(sample_y(sx, sz), 2),
            "z": sz,
        })

    print("[5/5] Partitioning into 200m x 200m spatial chunks & writing static JSON bundles...")
    chunks = defaultdict(lambda: {"buildings": [], "roads": [], "signs": []})

    for b in enriched_buildings:
        cx_i = int(math.floor(b["cx"] / CHUNK_SIZE))
        cz_i = int(math.floor(b["cz"] / CHUNK_SIZE))
        chunks[(cx_i, cz_i)]["buildings"].append(b)

    for r in roads:
        pts = r["pts"]
        mx, mz = pts[len(pts) // 2]
        cx_i = int(math.floor(mx / CHUNK_SIZE))
        cz_i = int(math.floor(mz / CHUNK_SIZE))
        chunks[(cx_i, cz_i)]["roads"].append(r)

    for s in signboard_anchors:
        cx_i = int(math.floor(s["x"] / CHUNK_SIZE))
        cz_i = int(math.floor(s["z"] / CHUNK_SIZE))
        chunks[(cx_i, cz_i)]["signs"].append(s)

    # Pack initial 3x3 spawn chunks into chunks_core.json (for instant <200ms boot)
    # and remaining outer chunks into chunks_rest.json (1 background fetch, zero per-chunk HTTP overhead)
    spawn0 = destinations[0]
    scx = int(math.floor(spawn0["x"] / CHUNK_SIZE))
    scz = int(math.floor(spawn0["z"] / CHUNK_SIZE))

    chunks_core = {}
    chunks_rest = {}
    chunk_index = []

    for (cx_i, cz_i), payload in sorted(chunks.items()):
        ckey = f"{cx_i}_{cz_i}"
        if abs(cx_i - scx) <= 1 and abs(cz_i - scz) <= 1:
            chunks_core[ckey] = payload
        else:
            chunks_rest[ckey] = payload
        chunk_index.append({
            "cx": cx_i,
            "cz": cz_i,
            "key": ckey,
            "bCount": len(payload["buildings"]),
            "rCount": len(payload["roads"]),
        })

    with open(os.path.join(OUT_DIR, "chunks_core.json"), "w", encoding="utf-8") as f:
        json.dump(chunks_core, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT_DIR, "chunks_rest.json"), "w", encoding="utf-8") as f:
        json.dump(chunks_rest, f, ensure_ascii=False, separators=(",", ":"))

    # Write terrain.json
    with open(os.path.join(OUT_DIR, "terrain.json"), "w", encoding="utf-8") as f:
        json.dump(terrain_data, f, ensure_ascii=False, separators=(",", ":"))

    # Write compact 2D minimap.json (major roads, railways, parks, key buildings, area labels)
    minimap_buildings = [
        {"pts": b["pts"], "hero": b.get("hero", ""), "style": b["style"]}
        for b in enriched_buildings
        if b.get("hero") or b["style"] in ("civic_modern", "station", "temple", "hotel", "office", "commercial", "cultural_retail")
    ]
    minimap_data = {
        "bounds": {"xMin": round(x_min, 1), "xMax": round(x_max, 1), "zMin": round(z_min, 1), "zMax": round(z_max, 1)},
        "roads": [{"w": r["width"], "pts": r["pts"], "name": r.get("name", "")} for r in roads if r["width"] >= 4.0],
        "railways": railways,
        "parks": osm_parks,
        "water": water_areas,
        "buildings": minimap_buildings,
        "labels": [
            {"text": "佐野駅", "x": 4.0, "z": -52.0},
            {"text": "城山公園", "x": -2.0, "z": -284.0},
            {"text": "佐野市役所", "x": -55.0, "z": 204.0},
            {"text": "駅前通り", "x": -12.0, "z": 115.0},
            {"text": "例幣使街道", "x": -140.0, "z": 330.0},
            {"text": "殿町通り", "x": -245.0, "z": 165.0},
            {"text": "観光物産会館", "x": -610.0, "z": 482.0},
            {"text": "佐野厄除け大師", "x": -632.0, "z": 592.0},
        ],
    }
    with open(os.path.join(OUT_DIR, "minimap.json"), "w", encoding="utf-8") as f:
        json.dump(minimap_data, f, ensure_ascii=False, separators=(",", ":"))

    # Write meta.json
    meta = {
        "title": "Real Sano Walk",
        "city": "栃木県佐野市（中心市街地）",
        "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
        "bounds": {"xMin": round(x_min, 1), "xMax": round(x_max, 1), "zMin": round(z_min, 1), "zMax": round(z_max, 1)},
        "chunkSize": CHUNK_SIZE,
        "stats": {
            "buildings": len(enriched_buildings),
            "roads": len(roads),
            "signboards": len(signboard_anchors),
            "intersections": len(intersections),
            "chunks": len(chunk_index),
        },
        "destinations": destinations,
        "intersections": intersections,
        "parks": osm_parks,
        "railways": railways,
        "water": water_areas,
        "landmarks": landmarks_meta,
        "chunks": chunk_index,
        "attribution": "出典：国土地理院 基盤地図情報（ベクトルタイル・標高タイル）・OpenStreetMap contributors",
    }
    with open(os.path.join(OUT_DIR, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    print(f"Done! Built {len(enriched_buildings)} buildings, {len(roads)} road segments, "
          f"{len(signboard_anchors)} street-facing signboard anchors across {len(chunk_index)} chunks.")

    if args.verify:
        assert len(enriched_buildings) >= 2500, f"Expected >=2500 buildings, got {len(enriched_buildings)}"
        assert len(roads) >= 200, f"Expected >=200 road segments, got {len(roads)}"
        assert len(destinations) == 5, "Expected 5 fast-travel destinations"
        for d in destinations:
            for b in enriched_buildings:
                assert not point_in_poly(d["x"], d["z"], b["pts"]), f"Spawn {d['id']} collided with building {b['id']}"
        print("VERIFY OK: All geospatial counts and collision-free spawn assertions passed!")


if __name__ == "__main__":
    main()
