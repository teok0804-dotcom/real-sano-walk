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
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_erosion

# Origin: Sano Station South Exit Plaza
ORIGIN_LAT = 36.31620
ORIGIN_LON = 139.57895

# Walkable bounding box: Shiroyama Park (North) -> Sano Station -> City Hall -> Yakuyoke Daishi (SW)
LAT_MIN = 36.3088
LAT_MAX = 36.3208
LON_MIN = 139.5698
LON_MAX = 139.5842

# Ortho18 mosaic bounding box (matches scripts/research/analyze_ortho_and_osm.py)
ORTHO_LAT_MIN = 36.3075
ORTHO_LAT_MAX = 36.3215
ORTHO_LON_MIN = 139.5695
ORTHO_LON_MAX = 139.5865
ORTHO_ZOOM = 18
ORTHO_TILE_SIZE = 256

METERS_PER_LAT = 110963.6
METERS_PER_LON = math.cos(math.radians(ORIGIN_LAT)) * 111319.49

CHUNK_SIZE = 200.0
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "public", "data"))
CACHE_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, ".cache"))
ORTHO_DIR = os.path.join(CACHE_DIR, "ortho18")
OSM_FULL_PATH = os.path.join(CACHE_DIR, "osm_sano_full.json")
RESEARCH_DIR = os.path.join(SCRIPT_DIR, "research")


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


# ---------------- Ortho18, OBB, Color & POI Helpers ----------------

def xz_to_latlon(x: float, z: float) -> tuple[float, float]:
    lat = ORIGIN_LAT - z / METERS_PER_LAT
    lon = ORIGIN_LON + x / METERS_PER_LON
    return lat, lon


def latlon_to_tile_float(lat: float, lon: float, z: int = ORTHO_ZOOM) -> tuple[float, float]:
    n = 2.0 ** z
    xt = (lon + 180.0) / 360.0 * n
    lat_r = math.radians(lat)
    yt = (1.0 - math.asinh(math.tan(lat_r)) / math.pi) / 2.0 * n
    return xt, yt


def hex_to_rgb(hex_str: str) -> tuple[int, int, int] | None:
    if not hex_str or not isinstance(hex_str, str):
        return None
    s = hex_str.strip().lstrip("#")
    if len(s) != 6:
        return None
    try:
        return int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)
    except ValueError:
        return None


def rgb_to_hex(r: float, g: float, b: float) -> str:
    return f"#{max(0, min(255, int(round(r)))):02x}{max(0, min(255, int(round(g)))):02x}{max(0, min(255, int(round(b)))):02x}"


def normalize_ortho_albedo(r: float, g: float, b: float) -> tuple[str, float, float]:
    """
    De-brighten raw winter GSI seamlessphoto exposure (~0.74-0.82) and clamp
    snow/specular glare highlights so roof colors look natural in ACESFilmic PBR.
    """
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    mx, mn = max(r, g, b), min(r, g, b)
    sat = (mx - mn) / mx if mx > 1.0 else 0.0

    if lum > 180.0:
        target_lum = 136.0 + (lum - 180.0) * 0.28
        scale = min(0.76, target_lum / max(lum, 1.0))
    elif lum > 120.0:
        scale = 0.76
    elif lum > 75.0:
        scale = 0.80
    else:
        scale = 0.86

    nr = r * scale
    ng = g * scale
    nb = b * scale
    nlum = 0.299 * nr + 0.587 * ng + 0.114 * nb

    # Slightly preserve chromatic identity (blue steel, terracotta, green metal)
    if sat >= 0.12:
        boost = 1.18
        nr = nlum + (nr - nlum) * boost
        ng = nlum + (ng - nlum) * boost
        nb = nlum + (nb - nlum) * boost

    # Clamp glare / pitch black extremes
    nr = max(34.0, min(170.0, nr))
    ng = max(36.0, min(172.0, ng))
    nb = max(38.0, min(174.0, nb))
    return rgb_to_hex(nr, ng, nb), 0.299 * nr + 0.587 * ng + 0.114 * nb, sat


def normalize_poi_roof_hex(raw_hex: str, is_ortho_measured: bool = False) -> str:
    rgb = hex_to_rgb(raw_hex)
    if rgb is None:
        return "#6e7276"
    r, g, b = rgb
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    # Gently tame very bright POI ortho-measured hexes so they don't blow out under PBR sun
    if is_ortho_measured or lum > 195.0:
        h, _, _ = normalize_ortho_albedo(r, g, b)
        return h
    # Mild clamp for bright concrete/white roofs
    if lum > 176.0:
        scale = 172.0 / lum
        return rgb_to_hex(r * scale, g * scale, b * scale)
    return f"#{r:02x}{g:02x}{b:02x}"


def load_ortho18_mosaic():
    tx0_f, ty0_f = latlon_to_tile_float(ORTHO_LAT_MAX, ORTHO_LON_MIN, ORTHO_ZOOM)
    tx1_f, ty1_f = latlon_to_tile_float(ORTHO_LAT_MIN, ORTHO_LON_MAX, ORTHO_ZOOM)
    x0, y0 = int(tx0_f), int(ty0_f)
    x1, y1 = int(tx1_f), int(ty1_f)
    w_tiles = x1 - x0 + 1
    h_tiles = y1 - y0 + 1
    mosaic = np.zeros((h_tiles * ORTHO_TILE_SIZE, w_tiles * ORTHO_TILE_SIZE, 3), dtype=np.uint8)
    loaded = 0
    for tx in range(x0, x1 + 1):
        for ty in range(y0, y1 + 1):
            p = os.path.join(ORTHO_DIR, f"{tx}_{ty}.jpg")
            if os.path.exists(p) and os.path.getsize(p) > 0:
                arr = np.asarray(Image.open(p).convert("RGB"), dtype=np.uint8)
                px = (tx - x0) * ORTHO_TILE_SIZE
                py = (ty - y0) * ORTHO_TILE_SIZE
                mosaic[py:py + ORTHO_TILE_SIZE, px:px + ORTHO_TILE_SIZE] = arr
                loaded += 1
    print(f"  Loaded {loaded}/{w_tiles * h_tiles} z18 ortho tiles ({mosaic.shape[1]}x{mosaic.shape[0]} px)")
    return mosaic, x0, y0, loaded > 0


def sample_building_ortho(mosaic: np.ndarray, x0: int, y0: int, ring_xz: list[tuple[float, float]]) -> tuple[str, float, float, float]:
    """
    Sample building roof pixels from z18 GSI ortho mosaic using 1px interior erosion
    and glare clamping. Returns (albedo_norm_roof_hex, roof_var, norm_lum, sat).
    """
    h_mos, w_mos = mosaic.shape[:2]
    px_pts = []
    for x, z in ring_xz:
        lat, lon = xz_to_latlon(x, z)
        xt, yt = latlon_to_tile_float(lat, lon, ORTHO_ZOOM)
        px_pts.append(((xt - x0) * ORTHO_TILE_SIZE, (yt - y0) * ORTHO_TILE_SIZE))

    min_x = max(0, int(math.floor(min(p[0] for p in px_pts))) - 1)
    max_x = min(w_mos - 1, int(math.ceil(max(p[0] for p in px_pts))) + 1)
    min_y = max(0, int(math.floor(min(p[1] for p in px_pts))) - 1)
    max_y = min(h_mos - 1, int(math.ceil(max(p[1] for p in px_pts))) + 1)
    bw = max_x - min_x + 1
    bh = max_y - min_y + 1
    if bw <= 0 or bh <= 0:
        return "#6e7276", 0.14, 110.0, 0.04

    local_poly = [(p[0] - min_x, p[1] - min_y) for p in px_pts]
    mask_img = Image.new("L", (bw, bh), 0)
    ImageDraw.Draw(mask_img).polygon(local_poly, fill=1)
    mask = np.asarray(mask_img, dtype=bool)
    if mask.sum() == 0:
        cx_px = min(w_mos - 1, max(0, int(round(sum(p[0] for p in px_pts) / len(px_pts)))))
        cy_px = min(h_mos - 1, max(0, int(round(sum(p[1] for p in px_pts) / len(px_pts)))))
        r, g, b = [float(v) for v in mosaic[cy_px, cx_px]]
        hx, nl, st = normalize_ortho_albedo(r, g, b)
        return hx, 0.10, nl, st

    # 1px interior erosion to strip eaves shadows & edge asphalt leakage
    if bw >= 4 and bh >= 4:
        eroded = binary_erosion(mask, iterations=1)
        if eroded.sum() >= 6:
            mask = eroded

    patch = mosaic[min_y:max_y + 1, min_x:max_x + 1]
    pix = patch[mask].astype(np.float32)
    lum = 0.299 * pix[:, 0] + 0.587 * pix[:, 1] + 0.114 * pix[:, 2]

    # Clamp/exclude snow or bright specular glare outliers
    if len(lum) >= 16:
        non_glare = lum <= 232.0
        if non_glare.sum() >= max(6, int(0.35 * len(lum))):
            pix = pix[non_glare]
            lum = lum[non_glare]

    lum_std = float(np.std(lum)) if len(lum) > 1 else 0.0
    roof_var = round(min(1.0, lum_std / 128.0), 3)

    med_r = float(np.median(pix[:, 0]))
    med_g = float(np.median(pix[:, 1]))
    med_b = float(np.median(pix[:, 2]))
    hex_col, nlum, sat = normalize_ortho_albedo(med_r, med_g, med_b)
    return hex_col, roof_var, nlum, sat


def compute_obb(pts: list[tuple[float, float]]) -> tuple[float, float, float, float, float, float, float, float, float]:
    """
    Compute minimum-area Oriented Bounding Box in XZ plane.
    Returns (roofYaw, obb_L, obb_W, cx_obb, cz_obb, ux, uz, vx, vz)
    where (ux, uz) is the unit major ridge axis (length obb_L >= obb_W).
    """
    n = len(pts)
    if n < 3:
        cx = sum(p[0] for p in pts) / max(1, n)
        cz = sum(p[1] for p in pts) / max(1, n)
        return 0.0, 4.0, 4.0, cx, cz, 1.0, 0.0, 0.0, 1.0

    best_area = float("inf")
    best_res = (0.0, 4.0, 4.0, pts[0][0], pts[0][1], 1.0, 0.0, 0.0, 1.0)
    seen_angles = []
    for i in range(n):
        p0 = pts[i]
        p1 = pts[(i + 1) % n]
        dx = p1[0] - p0[0]
        dz = p1[1] - p0[1]
        elen = math.hypot(dx, dz)
        if elen < 0.4:
            continue
        ang = math.atan2(dz, dx) % math.pi
        if any(abs(ang - sa) < 0.015 or abs(abs(ang - sa) - math.pi) < 0.015 for sa in seen_angles):
            continue
        seen_angles.append(ang)

        ca, sa = math.cos(ang), math.sin(ang)
        us = [p[0] * ca + p[1] * sa for p in pts]
        vs = [-p[0] * sa + p[1] * ca for p in pts]
        umin, umax = min(us), max(us)
        vmin, vmax = min(vs), max(vs)
        lu = umax - umin
        lv = vmax - vmin
        area = lu * lv
        if area < best_area:
            best_area = area
            uc = 0.5 * (umin + umax)
            vc = 0.5 * (vmin + vmax)
            cx_obb = uc * ca - vc * sa
            cz_obb = uc * sa + vc * ca
            if lu >= lv:
                yaw = ang
                ux, uz = ca, sa
                vx, vz = -sa, ca
                obb_L, obb_W = lu, lv
            else:
                yaw = (ang + 0.5 * math.pi)
                ux, uz = -sa, ca
                vx, vz = -ca, -sa
                obb_L, obb_W = lv, lu
            # Normalize yaw into [-pi/2, pi/2)
            while yaw >= 0.5 * math.pi:
                yaw -= math.pi
            while yaw < -0.5 * math.pi:
                yaw += math.pi
            best_res = (yaw, obb_L, obb_W, cx_obb, cz_obb, ux, uz, vx, vz)

    return best_res


def pick_wall_hex(style: str, zone: str, seed: float) -> str:
    """Harmonized Japanese architectural plaster/siding/tile wall colors by style & district."""
    if style == "temple":
        return "#ebe5d8" if seed > 0.35 else "#7c2c23"
    if style == "civic_modern":
        return "#c6a98e"
    if style == "station":
        return "#d5d8d3"
    if style == "hotel":
        return ["#dcd8ce", "#d4cfc4", "#c9c4ba"][int(seed * 3) % 3]
    if style == "canopy":
        return "#7d8286"
    if style == "cultural_retail":
        return "#dfd7c7"
    if style == "commercial":
        if zone == "ekimae":
            pal = ["#dedad1", "#d4cec4", "#c8c5be", "#e4ded3", "#bfb9ae", "#d8d1c5"]
        else:
            pal = ["#dad5cb", "#cfc9be", "#e2ddd2", "#c6c0b4", "#d6cec0"]
        return pal[int(seed * len(pal)) % len(pal)]
    if style == "office":
        pal = ["#d2d4d0", "#c6c9c5", "#dad7cf", "#c2c0ba", "#d9dbd7"]
        return pal[int(seed * len(pal)) % len(pal)]
    if style == "shophouse":
        if zone in ("ramen_street", "yakuyoke"):
            pal = ["#e6dfd0", "#dfd4c1", "#d8ccb8", "#ebe4d6", "#cbbba4", "#6e5c4d"]
        else:
            pal = ["#e4dfd3", "#d8d0c3", "#ebe6da", "#ccc3b4", "#ded7c9", "#c8c2b7"]
        return pal[int(seed * len(pal)) % len(pal)]
    # Residential Japanese plaster/siding/stucco palette
    if zone == "yakuyoke":
        pal = ["#e6e0d2", "#ddd5c4", "#d2c8b6", "#ece6da", "#c5b9a6", "#e1d7c6"]
    elif zone == "ramen_street":
        pal = ["#e5dfd3", "#dad2c3", "#cec5b6", "#ebe6dc", "#d6cdc0", "#c6beb2"]
    else:
        pal = ["#e8e4da", "#ddd8cc", "#d3cec2", "#cbc5b8", "#e2dcd0", "#d8d3c8", "#c2beb5", "#dad1c2"]
    return pal[int(seed * len(pal)) % len(pal)]


def normalize_roof_shape(raw_roof: str, fallback: str = "flat") -> str:
    r = (raw_roof or "").lower()
    if "temple" in r or "irimoya" in r:
        return "temple"
    if "hipped" in r:
        return "hipped"
    if "gabled" in r or "gable" in r or "kura" in r or "metal_pitched" in r or "pitched" in r:
        return "gabled"
    if "canopy" in r:
        return "canopy"
    if "shed" in r:
        return "shed"
    if "flat" in r or "parapet" in r:
        return "flat"
    return fallback


# ---------------- Photo-Spec Blueprints & 12-Archetype Pipeline ----------------

ARCHETYPE_STR_TO_ID = {
    # Canonical 0..11 names
    "siding_house_modern": 0,
    "japanese_hipped_house": 1,
    "showa_mortar_shophouse": 2,
    "kanban_kenchiku": 3,
    "kura_machiya": 4,
    "tile_zakkyo_commercial": 5,
    "rc_bank_civic": 6,
    "roadside_retail_box": 7,
    "apartment_manshon": 8,
    "corrugated_shed_garage": 9,
    "temple_shrine_hall": 10,
    "school_public_wing": 11,
    # Photo-spec aliases across all 7 JSON blueprints
    "modern_house": 0,
    "shophouse": 2,
    "modern_cafe_shop": 2,
    "ramen_shophouse": 2,
    "kanban_shop": 3,
    "kanban_corrugated": 3,
    "kanban_mortar": 3,
    "kanban_tile": 3,
    "kanban_clapboard": 3,
    "machiya_kanban": 3,
    "machiya": 4,
    "machiya_shop": 4,
    "kura": 4,
    "commercial": 5,
    "hotel_modern": 5,
    "cultural_brick": 6,
    "retro_corrugated": 9,
    "modern_garage": 9,
    "warehouse_modern": 9,
    "temple": 10,
    "temple_pagoda_2f": 10,
    "modern_temple_hall": 10,
    "shrine": 10,
    "temple_gate": 10,
    "belfry": 10,
    "temple_hall": 10,
}

# Fallback mapping for photo_spec_cityhall_takasago.json which uses `style` strings
CITYHALL_STYLE_TO_ARCH_ID = {
    "residential_modern": 0,
    "shophouse": 2,
    "shophouse_traditional": 4,
    "kanban_kenchiku": 3,
    "kanban_kenchiku_art_deco": 3,
    "cultural_retail": 4,
    "commercial": 5,
    "commercial_mansard": 5,
    "commercial_modern": 5,
    "hotel_modern": 5,
    "bank_modern": 6,
    "civic_hero_custom": 6,
    "office_modern": 6,
    "telecom_hero_custom": 6,
    "residential_mansion_brick": 8,
    "residential_mansion_senior": 8,
}

PHOTO_SPEC_ORDER = (
    "photo_spec_cityhall_takasago.json",
    "photo_spec_daishi_south.json",
    "photo_spec_station.json",
    "photo_spec_taisho_shiroyama.json",
    "photo_spec_ekimae.json",
    "photo_spec_yorozucho_tono.json",
    "photo_spec_honcho_oomachi.json",
)

# Confirmed duplicate/erroneous overlapping OSM polygons, ghost buildings & station stair shards
BASE_SUPPRESSED_BLDG_IDS = {
    # Pre-existing station / duplicate shards
    2912, 334, 5246, 6183, 6381, 6427, 6460, 6195,
    # All 8 cross-audit ghost buildings (loc_fix_01..06, loc_fix_11)
    3305, 3929, 4074, 6131, 6234, 4704, 4213, 4628,
    # loc_fix_08_oomachi.json duplicates/absorbed canopies/slivers (#240)
    752, 1913, 3865, 5191, 6426,
    # loc_fix_09..11 / corridorSouthAndTaisho.js absorbed canopy stubs
    4504, 4892, 5558,
    # Hero/POI duplicate overlapping footprint partners (sano_spatial_engine.mjs --audit)
    71,    # unnamed duplicate inside b.id=2 カワチ薬品 佐野朝日店 (503.34m2)
    99,    # 水子地蔵尊堂（南翼） duplicate overlapping b.id=503 (182.36m2)
    1772,  # 優華 南側ウィング（重複整理対象） overlapping b.id=3539 (64.55m2)
    4247,  # unnamed duplicate inside b.id=1172 青竹手打ち佐野ラーメン Ra (44.17m2)
    3082,  # unnamed duplicate overlapping b.id=4849 栃木県立 佐野東高等学校 (27.26m2)
    4077,  # unnamed canopy stub overlapping synthesized b.id=9002 足利銀行 佐野支店 (23.4m2)
}

# Exact hero exclusion map (landmarks rendered by src/world/landmarks.js)
HERO_BY_ID = {
    6: "sano_station",
    135: "sano_station",
    4432: "sano_station",
    1: "city_hall",
    3080: "araiya_honmachi",
    2141: "araiya_honmachi",
    10: "ntt_sano",
    466: "sano_church",
    4621: "sano_church",
    90: "yakuyoke_temple",
    3696: "daishi_sanmon",
    4274: "daishi_bell_tower",
    484: "daishi_toshogu",
    503: "daishi_reimeiden",
    99: "daishi_reimeiden",
    27: "bussankan",
    53: "shiroyama_kinenkan",
    1582: "shiroyama_kitademaru",
    4488: "shiroyama_kitademaru",
}

# Photo-verified displaced POI -> exact real building ID overrides (supports synthetic IDs >= 9001)
POI_FORCED_BLDG_ID = {
    "ekimae_ashikaga_bank": 9002,  # 足利銀行 佐野支店（高砂町2808）(loc_fix_04)
    "ekimae_super_hotel": 9001,    # 天然温泉 秀郷の湯 スーパーホテル佐野藤岡 (corridorSouthAndTaisho / loc_fix_04)
    "araiya_honcho": 3080,         # 味噌まんじゅう 新井屋 佐野本町店
    "sano_library": 5,             # 佐野市立図書館（佐野館）
    "cherry_cake_omachi": 2273,    # ケーキの店 チェリー
    "donguri_omachi": 58,          # Café どんぐり（北棟・社会福祉法人 とちのみ会）(loc_fix_08)
    "wagashi_jusanya": 1835,       # 十三屋
    "ramen_daishian": 715,         # 佐野ラーメン 大師庵 (loc_fix_09; was mislinked to 815)
    "imofry_daishidori": 535,      # 佐野名物 いもフライ（厄除け大師通り）(loc_fix_09)
    "ramen_ra_tenmyo": 1172,       # 青竹手打ち佐野ラーメンの店 Ra（ラー）
    "konuma_gofuku": 1260,         # 小沼呉服店
    "myoonji_temple": 145,         # 天満山 妙音寺
}

# Open parks / plazas / roadside monuments detached from unrelated nearby buildings
POI_DETACH_BLDG_IDS = {
    "sano_road_milestone",       # 佐野町道路元標 (detached from 1674 相沢電機商会)
    "daishi_tanaka_shozo_grave", # 田中正造墓所 (detached from 4274 鐘楼堂)
    "ekimae_ekinan_park",        # 駅南公園 (detached from 3900)
    "shiroyama_sannomaru",       # 城山公園 三の丸広場 (detached from 5727)
    "shiroyama_horikiri_bridge", # 本丸・二の丸間の堀切と木橋 (detached from 4388)
    "shiroyama_honmaru",         # 佐野城跡 本丸 (detached from 4488)
}

# Authoritative post-photo_spec attribute overrides from loc_fix_01..12 (#222, #228, #229, #240)
LOC_FIX_BLDG_OVERRIDES = {
    # Critical swap verified by loc_fix_04 photos t05801/t05811 (overrides loc_fix_02)
    336:  {"name": "鈴木〇〇店", "levels": 2, "h": 7.0, "roof": "gabled", "style": "shophouse"},
    1605: {"name": "くすり 小菅薬局", "levels": 2, "h": 7.2, "roof": "flat", "style": "shophouse"},
    # loc_fix_04 northern building attributes
    166:  {"name": "まちなか活性化ビル 佐野未来館", "levels": 4, "h": 14.8, "roof": "flat"},
    3764: {"levels": 2, "h": 6.8},
    2318: {"name": "アコム / 佐野プラザ", "archId": 5, "wallHex": "#6d9bc3"},
    1009: {"name": "KAIRIN予備校 佐野校（1F 飯野商店）", "levels": 4, "h": 14.2, "wallHex": "#b88fa0", "roof": "flat"},
    3171: {"roof": "gabled", "roofYaw": 0.0, "roofH": 2.15, "levels": 2, "h": 6.9},
    555:  {"roof": "flat", "wallHex": "#9e826c", "roofHex": "#b4ada6"},
    266:  {"roof": "gabled", "wallHex": "#e2ded5", "roofHex": "#4d5155"},
    348:  {"roof": "gabled", "wallHex": "#5a3b2e", "roofHex": "#45484c"},
    2657: {"roof": "gabled", "roofYaw": 1.57},
    42:   {"levels": 8, "h": 25.5},
    441:  {"roof": "hipped", "wallHex": "#dbd0a6"},
    1134: {"name": "永楽屋書店（東棟）"},
    4292: {"roof": "gabled"},
    3259: {"levels": 3, "h": 9.8},
    4315: {"levels": 3, "h": 10.2, "roof": "shed"},
    4191: {"levels": 3, "h": 9.6, "roof": "flat"},
    962:  {"levels": 3, "h": 10.2},
    682:  {"name": "マルダイビル（明光義塾 佐野教室）"},
    2097: {"name": "養老乃瀧 佐野市役所前店"},
    956:  {"levels": 3, "h": 9.2},
    2900: {"name": "高砂・相生町 2F町家（スーパーホテル西隣）", "levels": 2, "h": 7.0, "roof": "gabled"},
    # loc_fix_06
    1541: {"name": "万町南側 モルタル看板建築（大坂屋東隣）"},
    # loc_fix_08_oomachi.json (#240)
    58:   {"name": "Café どんぐり（社会福祉法人 とちのみ会）"},
    219:  {"name": "大町南側 2F木造バルコニー店舗（どんぐり西隣）"},
    2909: {"name": "若菜美容室 西隣・白漆喰2F町家"},
    923:  {"name": "日野政酒店（松乃梅）", "levels": 2, "h": 7.2, "roof": "gabled"},
    3035: {"name": "金子折箱店（金子結納店・喜久屋）"},
    549:  {"name": "備長炭焼 鶏屋（やきとり 80円）"},
    145:  {"name": "天満山 妙音寺 本堂"},
    89:   {"name": "妙音寺学園 育成館幼稚園"},
    674:  {"name": "栃木情報センター・みちのく研修センター"},
    177:  {"name": "アカサカ釣具（FISHING TACKLE AKASAKA）"},
    # loc_fix_09_daishi_kanai.json
    715:  {"name": "佐野ラーメン 大師庵"},
    535:  {"name": "佐野名物 いもフライ（厄除け大師通り）"},
    # Protect synthesized missing buildings from stale POI height/level overwrites
    9001: {"name": "天然温泉 秀郷の湯 スーパーホテル佐野藤岡", "levels": 7, "h": 23.0, "roof": "flat", "style": "hotel", "archId": 7},
    9002: {"name": "足利銀行 佐野支店（高砂町2808）", "levels": 4, "h": 16.0, "roof": "flat", "style": "office", "archId": 6},
}

# Verified explicit frontEdge overrides (loc_fix_04, #222, #228, sano_spatial_engine.mjs --audit)
LOC_FIX_FRONT_EDGE_OVERRIDES = {
    555:  12,
    2153: 4,
    5279: 1,
    5029: 2,
    4379: 0,
    4639: 2,
    4389: 2,
    3565: 0,
    1420: 0,
    # Spatial audit facing-away fixes (#217)
    3900: 2,
    2227: 2,
    4274: 2,
    503:  2,
    223:  2,
    1172: 1,
}

# Missing OSM/GSI buildings synthesized with explicit IDs >= 9001 (zero shifting of existing IDs)
SYNTHETIC_BUILDINGS = [
    {
        "id": 9001,
        "name": "天然温泉 秀郷の湯 スーパーホテル佐野藤岡",
        # Aligned with corridorSouthAndTaisho.js (cx=347.0, cz=354.5, w=13.0, d=43.0, 7F h=23.0m)
        "pts": [[340.5, 333.0], [353.5, 333.0], [353.5, 376.0], [340.5, 376.0]],
        "h": 23.0,
        "levels": 7,
        "style": "hotel",
        "roof": "flat",
        "wallHex": "#e4ded2",
        "roofHex": "#6b7075",
        "archId": 7,
        "frontEdgeDir": "north",
    },
    {
        "id": 9002,
        "name": "足利銀行 佐野支店（高砂町2808）",
        # loc_fix_04 / #222: core:0_1, cx=150.0, cz=360.5, 34x28m, 4F h=16.0m, archId=6
        "pts": [[133.0, 346.5], [167.0, 346.5], [167.0, 374.5], [133.0, 374.5]],
        "h": 16.0,
        "levels": 4,
        "style": "office",
        "roof": "flat",
        "wallHex": "#d9d8d2",
        "roofHex": "#62686e",
        "archId": 6,
        "frontEdgeDir": "north",
    },
    {
        "id": 9003,
        "name": "駅前東側 2F店舗（way/737395259）",
        # loc_fix_04 / #222: core:0_-1, x=[46.8,55.4], z=[0.2,11.2], 2F h=7.0m
        "pts": [[46.8, 0.2], [55.4, 0.2], [55.4, 11.2], [46.8, 11.2]],
        "h": 7.0,
        "levels": 2,
        "style": "shophouse",
        "roof": "hipped",
        "wallHex": "#d8d1c2",
        "roofHex": "#585552",
        "archId": 3,
        "frontEdgeDir": "west",
    },
    {
        "id": 9004,
        "name": "駅前北側店舗・駐車場棟",
        # loc_fix_04 / #222: core:-1_0, x=[-37.0,-21.5], z=[99.0,108.2]
        "pts": [[-37.0, 99.0], [-21.5, 99.0], [-21.5, 108.2], [-37.0, 108.2]],
        "h": 6.8,
        "levels": 2,
        "style": "commercial",
        "roof": "flat",
        "wallHex": "#d8d3c9",
        "roofHex": "#5e6266",
        "archId": 5,
        "frontEdgeDir": "east",
    },
]

# Post-snap exact POI patches (loc_fix_04, loc_fix_08, loc_fix_09, #222)
LOC_FIX_POI_PATCHES = {
    "ekimae_sano_city_hall": {
        "wx": -50.5, "wz": 232.0, "nx": 0.03, "nz": 1.0,
    },
    "sano_road_milestone": {
        "bldgId": None, "x": -53.73, "z": 296.38, "wx": -53.73, "wz": 296.38, "nx": 0.0, "nz": 1.0,
    },
    "ekimae_super_hotel": {
        "wx": 349.5, "wz": 327.0, "nx": 0.0, "nz": -1.0,
    },
    "ekimae_qualier": {
        "address": "栃木県佐野市高砂町22",
    },
    "ekimae_sano_godo_taxi": {
        "address": "栃木県佐野市若松町145",
    },
    "ekimae_iino_shoten": {
        "name": "KAIRIN予備校 佐野校（1F 飯野商店）",
        "levels": 4,
    },
    "ekimae_teraoka_realestate": {
        "roof_shape": "gabled",
    },
    "ekimae_7eleven_station": {
        "roof_shape": "flat", "wall_hex": "#9e826c", "roof_hex": "#b4ada6",
    },
    "ekimae_emma_tapioca": {
        "levels": 3,
    },
    "ekimae_hotel_select_inn": {
        "sign_bg_hex": "#2e8b46", "sign_fg_hex": "#f8e04b",
    },
    "daishi_tanaka_shozo_grave": {
        "bldgId": None, "x": -609.9, "z": 619.2, "wx": -609.9, "wz": 619.2,
    },
    "sano_library": {
        "sign_bg_hex": "#c9a28d",
    },
    "cherry_cake_omachi": {
        "sign_bg_hex": "#f3efe4", "sign_fg_hex": "#8e3824",
    },
    "donguri_omachi": {
        "name": "Café どんぐり（社会福祉法人 とちのみ会）",
        "bldgId": 58,
    },
    "izakaya_tsumugi": {
        "promo_desc": "2013年撮影時は『ms.you cafe』（大町バス停前）、現在は『紬 tsumugi』。",
    },
    "osm_way_321399617": {
        "snap_to_bldg_centroid": True,
    },
    "osm_way_345643334": {
        "snap_to_bldg_centroid": True,
    },
}

# Verified missing POIs from loc_fix_08_oomachi.json & loc_fix_04_cityhall_takasago.json
LOC_FIX_EXTRA_POIS = [
    {"id": "ashikaga_bank_honcho_former", "name": "足利銀行 旧佐野支店（本町旧店舗）", "bldgId": 45, "category": "retail_bank", "address": "栃木県佐野市本町", "sign_bg_hex": "#1f3c68", "sign_fg_hex": "#fff9ee"},
    {"id": "kosuge_yakkyoku", "name": "くすり 小菅薬局", "bldgId": 1605, "category": "retail_bank", "address": "栃木県佐野市高砂町", "sign_bg_hex": "#1f6c53", "sign_fg_hex": "#fff9ee"},
    {"id": "suzuki_shoten_ekimae", "name": "鈴木〇〇店", "bldgId": 336, "category": "retail_bank", "address": "栃木県佐野市高砂町", "sign_bg_hex": "#2e353c", "sign_fg_hex": "#fff9ee"},
    {"id": "aizawa_denki", "name": "相沢電機商会", "bldgId": 1674, "category": "retail_bank", "address": "栃木県佐野市高砂町", "sign_bg_hex": "#1f3c68", "sign_fg_hex": "#fff9ee"},
    {"id": "ikuseikan_kindergarten", "name": "妙音寺学園 育成館幼稚園（認定こども園）", "bldgId": 89, "category": "civic_hotel", "address": "栃木県佐野市大町2989", "sign_bg_hex": "#4a6fa5", "sign_fg_hex": "#fff9ee"},
    {"id": "wakana_beauty", "name": "若菜美容室", "bldgId": 1391, "category": "retail_bank", "address": "栃木県佐野市大町", "sign_bg_hex": "#6a4c60", "sign_fg_hex": "#fff9ee"},
    {"id": "hagino_sekizai", "name": "萩野石材店", "bldgId": 1409, "category": "retail_bank", "address": "栃木県佐野市大町", "sign_bg_hex": "#3d4248", "sign_fg_hex": "#fff9ee"},
    {"id": "hinomasa_saketen", "name": "日野政酒店（松乃梅）", "bldgId": 923, "category": "retail_bank", "address": "栃木県佐野市大町", "sign_bg_hex": "#283a4a", "sign_fg_hex": "#fff9ee"},
    {"id": "yajima_yakuhin", "name": "矢島薬品（くすり）", "bldgId": 824, "category": "retail_bank", "address": "栃木県佐野市大町", "sign_bg_hex": "#1f6c53", "sign_fg_hex": "#fff9ee"},
    {"id": "silver_barber_katsura", "name": "シルバー理容室（理容かつら）", "bldgId": 2324, "category": "retail_bank", "address": "栃木県佐野市大町", "sign_bg_hex": "#2e353c", "sign_fg_hex": "#fff9ee"},
    {"id": "kaneko_oribako", "name": "金子折箱店（金子結納店・喜久屋）", "bldgId": 3035, "category": "retail_bank", "address": "栃木県佐野市大町", "sign_bg_hex": "#5c3428", "sign_fg_hex": "#fff9ee"},
    {"id": "tochigi_info_center", "name": "栃木情報センター・みちのく研修センター", "bldgId": 674, "category": "civic_hotel", "address": "栃木県佐野市大町", "sign_bg_hex": "#1e4b85", "sign_fg_hex": "#fff9ee"},
    {"id": "toriyasan_ohashi", "name": "備長炭焼 鶏屋（やきとり 80円）", "bldgId": 549, "category": "cafe_food", "address": "栃木県佐野市大町", "sign_bg_hex": "#d9a621", "sign_fg_hex": "#1f1d1a"},
]

HISTORIC_STREETS = ("例幣使", "本町", "万町", "大祝町", "殿町", "金屋", "天明", "仲町")
SHOPPING_STREETS = ("駅前通り", "ギオン", "大正通り", "二条通り", "あいさつ", "三日月", "大町", "高砂")


def _clean_override_name(nm: str) -> str:
    if not nm:
        return ""
    s = str(nm).strip()
    # Strip internal editorial notes like "（西翼・要名前修正: 旧誤ラベル'さのまるの家'）"
    if "要名前修正" in s:
        s = s.split("・要名前修正")[0]
        if s.count("（") > s.count("）"):
            s += "）"
    return s


def _normalize_override_entry(raw: dict, fallback_id: int | None = None) -> dict | None:
    bid = raw.get("id", fallback_id)
    if bid is None:
        return None
    try:
        bid = int(bid)
    except (TypeError, ValueError):
        return None

    out: dict = {"id": bid}
    if raw.get("name"):
        out["name"] = _clean_override_name(raw["name"])

    # Action / suppression / hero flags
    action = str(raw.get("action", "")).lower().strip()
    if action:
        out["action"] = action
    if raw.get("suppress_duplicate_of") is not None:
        out["action"] = "suppress"
    if raw.get("hero"):
        out["hero"] = str(raw["hero"])
    elif raw.get("hero_key"):
        out["hero_key"] = str(raw["hero_key"])

    # Resolve archId (explicit integer > archetype string > style string)
    arch_raw = raw.get("archId") if raw.get("archId") is not None else raw.get("arch_id")
    if arch_raw is not None:
        try:
            ai = int(arch_raw)
            if 0 <= ai <= 11:
                out["archId"] = ai
        except (TypeError, ValueError):
            pass
    if "archId" not in out and raw.get("archetype"):
        at = str(raw["archetype"]).strip().lower()
        if at in ARCHETYPE_STR_TO_ID:
            out["archId"] = ARCHETYPE_STR_TO_ID[at]
    if "archId" not in out and raw.get("style"):
        st = str(raw["style"]).strip().lower()
        if st in CITYHALL_STYLE_TO_ARCH_ID:
            out["archId"] = CITYHALL_STYLE_TO_ARCH_ID[st]

    # Numeric geometry hints
    if raw.get("levels") is not None:
        try:
            lv = int(round(float(raw["levels"])))
            if lv >= 1:
                out["levels"] = lv
        except (TypeError, ValueError):
            pass
    if raw.get("h") is not None:
        try:
            hv = float(raw["h"])
            if hv >= 2.0:
                out["h"] = round(hv, 2)
        except (TypeError, ValueError):
            pass

    # Colors (camelCase & snake_case)
    wall_hex = raw.get("wallHex") or raw.get("wall_hex")
    if wall_hex and isinstance(wall_hex, str) and wall_hex.startswith("#") and len(wall_hex) == 7:
        out["wallHex"] = wall_hex.lower()
    roof_hex = raw.get("roofHex") or raw.get("roof_hex")
    if roof_hex and isinstance(roof_hex, str) and roof_hex.startswith("#") and len(roof_hex) == 7:
        out["roofHex"] = roof_hex.lower()
    accent_hex = raw.get("accentHex") or raw.get("accent_hex")
    if accent_hex and isinstance(accent_hex, str) and accent_hex.startswith("#") and len(accent_hex) == 7:
        out["accentHex"] = accent_hex.lower()

    # Roof shape (camelCase & snake_case)
    roof_raw = raw.get("roof") or raw.get("roof_shape")
    if roof_raw:
        r_low = str(roof_raw).lower().strip()
        if "mansard" in r_low:
            out["roof"] = "flat"
        elif "barrel" in r_low or "curved_gable" in r_low:
            out["roof"] = "gabled"
        elif "sawtooth" in r_low or "flat_canopy" in r_low:
            out["roof"] = "canopy"
        else:
            out["roof"] = normalize_roof_shape(r_low, "")
            if not out["roof"]:
                out.pop("roof", None)

    if "balcony" in raw and raw["balcony"] is not None:
        out["balcony"] = bool(raw["balcony"])
    if "awning" in raw and raw["awning"] is not None:
        out["awning"] = raw["awning"]
    fed = raw.get("frontEdgeDir") or raw.get("front_edge_dir")
    if fed and str(fed).lower().strip() in ("north", "south", "east", "west"):
        out["frontEdgeDir"] = str(fed).lower().strip()
    return out


def load_photo_spec_overrides() -> tuple[dict[int, dict], set[int], dict[str, int]]:
    """Load and normalize building_id_overrides from all 7 photo_spec_*.json blueprints."""
    overrides: dict[int, dict] = {}
    suppressed: set[int] = set(BASE_SUPPRESSED_BLDG_IDS)
    counts_by_file: dict[str, int] = {}

    if not os.path.isdir(RESEARCH_DIR):
        return overrides, suppressed, counts_by_file

    spec_files = []
    seen = set()
    for fn in PHOTO_SPEC_ORDER:
        fp = os.path.join(RESEARCH_DIR, fn)
        if os.path.exists(fp):
            spec_files.append(fp)
            seen.add(fn)
    for fn in sorted(os.listdir(RESEARCH_DIR)):
        if fn.startswith("photo_spec_") and fn.endswith(".json") and fn not in seen:
            spec_files.append(os.path.join(RESEARCH_DIR, fn))

    for fp in spec_files:
        bn = os.path.basename(fp)
        with open(fp, "r", encoding="utf-8") as f:
            spec = json.load(f)
        raw_ov = spec.get("building_id_overrides", {})
        entries = []
        if isinstance(raw_ov, dict):
            for k, v in raw_ov.items():
                if isinstance(v, dict):
                    fb = int(k) if str(k).isdigit() else None
                    entries.append((fb, v))
        elif isinstance(raw_ov, list):
            for item in raw_ov:
                if isinstance(item, dict):
                    entries.append((None, item))

        n_loaded = 0
        for fb, item in entries:
            norm = _normalize_override_entry(item, fb)
            if norm is None:
                continue
            bid = norm["id"]
            if norm.get("action") == "suppress":
                suppressed.add(bid)
            prev = overrides.get(bid, {})
            # Incremental merge: preserve richer fields (e.g. accentHex/frontEdgeDir) across files
            merged = dict(prev)
            for mk, mv in norm.items():
                if mk == "action" and prev.get("action") == "suppress":
                    continue
                if mv is not None and mv != "":
                    merged[mk] = mv
            overrides[bid] = merged
            n_loaded += 1
        counts_by_file[bn] = n_loaded

    return overrides, suppressed, counts_by_file


def load_railway_crossings() -> list[dict]:
    """Load the 12 in-bounds railway level crossings (踏切) from photo_spec_taisho_shiroyama.json."""
    fp = os.path.join(RESEARCH_DIR, "photo_spec_taisho_shiroyama.json")
    if not os.path.exists(fp):
        return []
    with open(fp, "r", encoding="utf-8") as f:
        spec = json.load(f)
    out = []
    for c in spec.get("railway_crossings", []):
        if not c.get("inside_bounds", False):
            continue
        out.append({
            "id": c["id"],
            "name": c["name"],
            "x": round(float(c["x"]), 2),
            "z": round(float(c["z"]), 2),
            "line": c.get("line", ""),
            "roadWidth": round(float(c.get("road_width_m", 6.5)), 2),
            "railYaw": round(float(c.get("rail_yaw_rad", 0.0)), 4),
            "roadYaw": round(float(c.get("road_yaw_rad", 0.0)), 4),
            "gateType": c.get("gate_type", "standard_bar"),
        })
    return out


def compute_front_edge_idx(
    ring: list[tuple[float, float]] | list[list[float]],
    near_qx: float,
    near_qz: float,
    front_edge_dir: str | None = None,
) -> int:
    """Pick footprint edge index facing either explicit cardinal frontEdgeDir or nearest road point."""
    n = len(ring)
    if n < 3:
        return 0

    if front_edge_dir in ("north", "south", "east", "west"):
        dir_map = {
            "north": (0.0, -1.0),
            "south": (0.0, 1.0),
            "east": (1.0, 0.0),
            "west": (-1.0, 0.0),
        }
        tx, tz = dir_map[front_edge_dir]
        # Determine ring orientation so outward normal is exact (positive signed area in x,z -> (dz, -dx))
        sarea = 0.0
        for i in range(n):
            x0, z0 = ring[i][0], ring[i][1]
            x1, z1 = ring[(i + 1) % n][0], ring[(i + 1) % n][1]
            sarea += x0 * z1 - x1 * z0
        orient = 1.0 if sarea >= 0.0 else -1.0

        best_i = 0
        best_score = -1e9
        for i in range(n):
            p0 = ring[i]
            p1 = ring[(i + 1) % n]
            dx, dz = p1[0] - p0[0], p1[1] - p0[1]
            seg_len = math.hypot(dx, dz)
            if seg_len < 0.8:
                continue
            nx = (dz / seg_len) * orient
            nz = (-dx / seg_len) * orient
            dot = nx * tx + nz * tz
            # Prefer full facade edges over tiny corner chamfers
            len_bonus = min(seg_len, 8.0) * 0.03 - (0.35 if seg_len < 2.8 else 0.0)
            score = dot + len_bonus
            if score > best_score:
                best_score = score
                best_i = i
        return best_i

    best_i = 0
    best_score = 1e9
    for i in range(n):
        p0 = ring[i]
        p1 = ring[(i + 1) % n]
        dx, dz = p1[0] - p0[0], p1[1] - p0[1]
        seg_len = math.hypot(dx, dz)
        if seg_len < 0.8:
            continue
        mx, mz = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
        d = math.hypot(mx - near_qx, mz - near_qz)
        score = d + (4.0 if seg_len < 3.2 else 0.0)
        if score < best_score:
            best_score = score
            best_i = i
    return best_i


def _rgb01_from_hex(hx: str) -> tuple[float, float, float]:
    if not hx or len(hx) != 7 or not hx.startswith("#"):
        return (0.44, 0.45, 0.47)
    return (int(hx[1:3], 16) / 255.0, int(hx[3:5], 16) / 255.0, int(hx[5:7], 16) / 255.0)


def assign_arch_id(
    b_id: int,
    style: str,
    roof: str,
    levels: int,
    area: float,
    obb_L: float,
    obb_W: float,
    vt_code: int,
    ortho_hex: str,
    roof_var: float,
    ortho_lum: float,
    ortho_sat: float,
    min_road_d: float,
    near_road_name: str,
    zone: str,
    name: str,
    btag: str,
    amenity: str,
    shop: str,
    tourism: str,
    poi_id: str,
    h_seed: float,
    photo_ov: dict | None = None,
) -> int:
    # 0. Explicit photo_spec_*.json override (highest priority)
    if photo_ov and "archId" in photo_ov:
        return int(photo_ov["archId"])

    aspect = obb_L / max(0.8, obb_W)
    r, g, b = _rgb01_from_hex(ortho_hex)
    is_blue_kawara = (b - r > 0.055) and (ortho_lum < 140.0)
    is_terra_kawara = (r - b > 0.055) and (ortho_lum < 140.0)
    is_dark_roof = ortho_lum < 88.0
    is_bright_metal = ortho_lum > 143.0
    on_historic = any(k in (near_road_name or "") for k in HISTORIC_STREETS)
    on_shopping = any(k in (near_road_name or "") for k in SHOPPING_STREETS)
    is_real_shop = bool(
        shop or poi_id
        or amenity in ("restaurant", "cafe", "fast_food", "pharmacy", "bar", "pub")
        or btag in ("retail", "commercial")
    )

    # 1. Temple / Shrine Hall (10)
    if style == "temple" or btag in ("temple", "shrine") or amenity == "place_of_worship":
        return 10

    # 2. School / Public Wing (11)
    if (
        amenity in ("school", "kindergarten", "college", "library", "community_centre", "public_building")
        or btag in ("school", "civic", "public")
        or any(k in (name or "") for k in ("小学校", "中学校", "高校", "学校", "公民館", "こども園", "保育園", "幼稚園", "図書館"))
        or (vt_code == 3102 and area >= 420.0 and aspect >= 2.1 and levels in (2, 3, 4))
    ):
        return 11

    # 3. Canopy / Carport (3111) & Standalone Corrugated Shed/Garage (9)
    if vt_code == 3111 or style == "canopy":
        return 9
    if (
        btag in ("warehouse", "garage", "garages", "shed", "industrial")
        or (area < 34.0 and levels == 1 and not is_real_shop)
        or (roof == "shed" and levels == 1 and not is_real_shop)
        or (area < 52.0 and levels == 1 and is_bright_metal and aspect >= 1.5 and min_road_d > 7.5 and not is_real_shop)
    ):
        return 9

    # 4. Apartment / Manshon (8)
    if (
        btag in ("apartments", "dormitory")
        or tourism == "hotel"
        or any(k in (name or "") for k in ("アパート", "マンション", "ハイツ", "コーポ", "レジデンス", "メゾン", "ホテル"))
        or (levels >= 3 and aspect >= 1.75 and area >= 145.0 and not is_real_shop)
        or (levels == 2 and aspect >= 2.35 and area >= 135.0 and not is_real_shop and (roof == "flat" or is_dark_roof))
    ):
        return 8

    # 5. RC Bank / Civic / Clinic / Office (6)
    if (
        style in ("office", "civic_modern", "station")
        or amenity in ("bank", "clinic", "hospital", "post_office", "police")
        or any(k in (name or "") for k in ("銀行", "信用金庫", "郵便局", "医院", "クリニック", "病院", "NTT"))
        or (vt_code == 3102 and roof == "flat" and area >= 180.0 and not is_real_shop)
    ):
        return 6

    # 6. Roadside Retail Box (7)
    if (
        shop in ("convenience", "supermarket", "chemist", "drugstore")
        or any(k in (name or "") for k in ("セブン", "ローソン", "ファミリーマート", "カワチ", "ツルハ", "ウエルシア", "薬局", "ドラッグ"))
        or (levels == 1 and area >= 130.0 and roof == "flat" and (is_real_shop or min_road_d < 16.0))
    ):
        return 7

    # 7. Tiled Zakkyo Commercial 2-4F+ (5)
    if (
        (levels >= 3 and roof == "flat" and (vt_code == 3102 or is_real_shop or on_shopping or on_historic))
        or (levels >= 2 and vt_code == 3102 and min_road_d < 18.0 and (on_shopping or zone == "ekimae" or is_real_shop))
        or (style == "commercial" and roof == "flat" and levels >= 2)
    ):
        return 5

    # 8. Kura / Machiya (4) — Historic merchant districts ONLY
    if (
        style == "cultural_retail"
        or (
            on_historic
            and min_road_d < 14.0
            and 55.0 <= area <= 220.0
            and levels <= 2
            and roof in ("gabled", "hipped")
            and (is_dark_roof or h_seed < 0.14)
        )
    ):
        return 4

    # 9. Kanban-Kenchiku (3) — Flat parapet shop facade hiding pitched roof
    if (
        (on_historic or on_shopping or zone in ("ramen_street", "yakuyoke"))
        and min_road_d < 12.5
        and levels in (2, 3)
        and 42.0 <= area <= 190.0
        and (is_real_shop or (aspect >= 1.15 and h_seed < 0.28))
        and roof in ("gabled", "hipped", "flat")
    ):
        return 3

    # 10. Showa Mortar Shophouse (2) — Verified real shops OR true shopping-street frontage
    if is_real_shop or ((on_shopping or on_historic) and min_road_d < 11.0 and area >= 60.0 and h_seed < 0.42):
        return 2

    # 11. Japanese Hipped / Kawara House (1) vs Modern Siding House (0)
    if (
        roof in ("hipped", "gabled")
        and (
            is_blue_kawara
            or is_terra_kawara
            or (is_dark_roof and roof == "hipped" and h_seed < 0.72)
            or (roof == "hipped" and zone in ("yakuyoke", "ramen_street") and h_seed < 0.48)
            or (roof == "hipped" and h_seed < 0.24)
            or (roof == "gabled" and is_dark_roof and h_seed < 0.36)
        )
    ):
        return 1

    return 0


def normalize_poi_category(raw_cat: str, name: str = "") -> str:
    c = (raw_cat or "").lower()
    nm = name or ""
    if ("ramen" in c or "ラーメン" in nm or "らーめん" in nm or "中華そば" in nm
            or "藤谷" in nm or "優華" in nm or "かまだや" in nm or "満州園" in nm
            or "精養軒" in nm or "ほりこし" in nm or "晴れる屋" in nm):
        return "ramen"
    if "imofur" in c or "imofry" in c or "いもフライ" in nm or "イモフライ" in nm or "焼きそば" in nm:
        return "imofry"
    if ("wagashi" in c or "bakery" in c or "sweets" in c
            or "まんじゅう" in nm or "大福" in nm or "せんべい" in nm
            or "ケーキ" in nm or "パン" in nm or "大坂屋" in nm or "みかわや" in nm or "十三屋" in nm):
        return "sweets"
    if any(k in c for k in ("temple", "shrine", "heritage", "museum", "monument", "historic", "culture")):
        return "temple_heritage"
    if any(k in c for k in ("park", "civic_pavilion")):
        return "park_sight"
    if any(k in c for k in ("hotel", "civic", "public_", "transport", "transit", "school", "education", "telecom")):
        return "civic_hotel"
    if c == "pub" or any(k in c for k in ("restaurant", "cafe", "izakaya", "street_food", "local_gourmet")):
        return "cafe_food"
    return "retail_bank"


def build_rt_props(
    b_id: int,
    area: float,
    levels: int,
    roof: str,
    style: str,
    seed: float,
    cx: float,
    cz: float,
    pts: list[tuple[float, float]],
    obb: tuple[float, float, float, float, float, float, float, float, float],
) -> list[dict]:
    """Generate deterministic HVAC chillers, elevator penthouses & water tanks on flat roofs."""
    if roof != "flat" or area < 55.0:
        return []
    if style == "residential" and area < 90.0:
        return []
    if style in ("canopy", "temple"):
        return []

    _, obb_L, obb_W, ox_c, oz_c, ux, uz, vx, vz = obb
    if obb_L < 5.5 or obb_W < 4.5:
        return []

    def local_to_world_off(lu: float, lv: float) -> tuple[float, float]:
        wx = ox_c + lu * ux + lv * vx
        wz = oz_c + lu * uz + lv * vz
        return wx - cx, wz - cz

    def inside_safe(wx_off: float, wz_off: float, pad: float = 0.85) -> bool:
        tx, tz = cx + wx_off, cz + wz_off
        if not point_in_poly(tx, tz, pts):
            return False
        for i in range(len(pts)):
            p0 = pts[i]
            p1 = pts[(i + 1) % len(pts)]
            d, _, _ = dist_point_to_seg(tx, tz, p0[0], p0[1], p1[0], p1[1])
            if d < pad:
                return False
        return True

    def hrand(k: int) -> float:
        return abs(math.sin((b_id + 1) * 12.9898 + k * 78.233 + seed * 43.17) * 43758.5453) % 1.0

    props = []
    half_L = max(1.0, obb_L * 0.5 - 2.0)
    half_W = max(0.8, obb_W * 0.5 - 1.8)

    # Elevator / stair penthouse (塔屋) on taller/larger buildings
    if (levels >= 3 and area >= 120.0) or (area >= 260.0 and levels >= 2):
        pw = round(min(4.2, max(2.4, obb_L * 0.22)), 2)
        pd = round(min(3.4, max(2.0, obb_W * 0.26)), 2)
        ph = round(2.25 + hrand(1) * 0.65, 2)
        for attempt in range(5):
            lu = (hrand(10 + attempt) - 0.5) * 1.1 * half_L
            lv = (hrand(20 + attempt) - 0.5) * 0.9 * half_W
            ox, oz = local_to_world_off(lu, lv)
            if inside_safe(ox, oz, max(1.2, 0.5 * max(pw, pd) * 0.5)):
                props.append({"t": "penthouse", "ox": round(ox, 2), "oz": round(oz, 2), "w": pw, "d": pd, "h": ph})
                break

    # HVAC rooftop chillers (1-3 units depending on area)
    n_hvac = 1 if area < 120 else (2 if area < 280 else 3)
    for k in range(n_hvac):
        hw = round(1.35 + hrand(30 + k) * 0.85, 2)
        hd = round(0.95 + hrand(40 + k) * 0.55, 2)
        hh = round(0.82 + hrand(50 + k) * 0.42, 2)
        for attempt in range(6):
            lu = (hrand(60 + k * 7 + attempt) * 2.0 - 1.0) * half_L
            lv = (hrand(90 + k * 7 + attempt) * 2.0 - 1.0) * half_W
            ox, oz = local_to_world_off(lu, lv)
            if inside_safe(ox, oz, 0.85):
                # Avoid overlapping previous props
                if all(math.hypot(ox - pr["ox"], oz - pr["oz"]) > 2.2 for pr in props):
                    props.append({"t": "hvac", "ox": round(ox, 2), "oz": round(oz, 2), "w": hw, "d": hd, "h": hh})
                    break

    # Elevated rooftop water tank (高置水槽) on mid-sized commercial/hotel/office
    if area >= 95.0 and levels >= 2 and hrand(150) > 0.34:
        tr = round(0.68 + hrand(151) * 0.28, 2)
        th = round(1.35 + hrand(152) * 0.55, 2)
        for attempt in range(6):
            lu = (hrand(160 + attempt) * 2.0 - 1.0) * half_L
            lv = (hrand(170 + attempt) * 2.0 - 1.0) * half_W
            ox, oz = local_to_world_off(lu, lv)
            if inside_safe(ox, oz, 0.85):
                if all(math.hypot(ox - pr["ox"], oz - pr["oz"]) > 2.1 for pr in props):
                    props.append({"t": "tank", "ox": round(ox, 2), "oz": round(oz, 2), "r": tr, "h": th})
                    break

    return props


def _clean_poi_match_name(name: str) -> str:
    s = (name or "").replace("　", " ").strip()
    for ch in ("（", "）", "(", ")", "・", " ", "/", "／", "店", "支店", "本店", "佐野"):
        s = s.replace(ch, "")
    return s.lower()


def load_and_merge_verified_pois(x_min: float, x_max: float, z_min: float, z_max: float) -> list[dict]:
    """
    Merge pois_ekimae.json, pois_reiheishi.json, and pois_daishi_castle.json,
    deduplicating cross-file entries and excluding closed / obsolete / out-of-bounds items.
    """
    sources = [
        ("ekimae", os.path.join(RESEARCH_DIR, "pois_ekimae.json")),
        ("reiheishi", os.path.join(RESEARCH_DIR, "pois_reiheishi.json")),
        ("daishi_castle", os.path.join(RESEARCH_DIR, "pois_daishi_castle.json")),
    ]
    raw_items = []
    for src_tag, path in sources:
        if not os.path.exists(path):
            continue
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        for p in data.get("pois", []):
            status = str(p.get("status", "active")).lower()
            name = p.get("name", "")
            if status in ("closed", "permanently_closed", "relocated_inside_city_hall"):
                continue
            if "閉店" in name or "廃業" in name:
                continue
            lat = p.get("lat")
            lon = p.get("lon")
            if lat is None or lon is None:
                continue
            x, z = latlon_to_xz(float(lat), float(lon))
            if not (-820.0 <= x <= 470.0 and -510.0 <= z <= 820.0):
                continue
            # Pure parking lots live in chunk parking[] polygons, not storefront POIs
            raw_cat = str(p.get("category", "")).lower()
            if raw_cat == "parking":
                continue
            raw_items.append({"src": src_tag, "raw": p, "x": x, "z": z})

    # Deduplicate cross-file entries (same name core within 65m, or exact same landmark within 28m)
    merged = []
    # Prioritize ekimae -> reiheishi -> daishi_castle so verified ortho_measured heights stay rich
    def norm_item(it: dict) -> dict:
        p = it["raw"]
        raw_cat = str(p.get("category", ""))
        name = p.get("name", "")
        cat = normalize_poi_category(raw_cat, name)
        lv = p.get("levels")
        lv_int = int(lv) if (lv is not None and lv >= 0) else None
        h_m = p.get("height_m")
        h_val = float(h_m) if (h_m is not None and float(h_m) > 0) else None
        roof_raw = p.get("roof_shape", "")
        is_ortho_hex = (p.get("roof_hex_source") == "ortho_measured")
        rhex = normalize_poi_roof_hex(p.get("roof_hex", ""), is_ortho_hex) if p.get("roof_hex") else ""
        whex = p.get("wall_hex", "") or ""
        sign_fg = p.get("sign_text_hex") or p.get("sign_fg_hex") or ""
        sign_bg = p.get("sign_bg_hex") or ""
        # Pick crisp contrasting foreground if missing
        if not sign_fg:
            bg_rgb = hex_to_rgb(sign_bg)
            if bg_rgb:
                bl = 0.299 * bg_rgb[0] + 0.587 * bg_rgb[1] + 0.114 * bg_rgb[2]
                sign_fg = "#1d2228" if bl > 155 else "#fff9ee"
            else:
                sign_fg = "#fff9ee"
        if not sign_bg:
            sign_bg = {
                "ramen": "#8c1f1a",
                "imofry": "#b55618",
                "sweets": "#4a3328",
                "cafe_food": "#2e353c",
                "temple_heritage": "#2d3238",
                "park_sight": "#2f5741",
                "retail_bank": "#1f3c68",
                "civic_hotel": "#26374b",
            }.get(cat, "#26374b")

        # Keep clean concise sign_text
        sign_text = p.get("sign_text") or name
        if len(sign_text) > 22:
            sign_text = name if len(name) <= 22 else sign_text[:20]

        # Build concise Japanese sign_sub
        sign_sub = ""
        if cat == "ramen":
            sign_sub = "青竹手打ち 佐野らーめん"
        elif cat == "imofry":
            sign_sub = "佐野名物 いもフライ"
        elif cat == "sweets":
            sign_sub = "佐野銘菓・手作り"
        elif "bank" in raw_cat or "銀行" in name or "信用金庫" in name:
            sign_sub = "ATM・窓口営業"
        elif "hotel" in raw_cat or "ホテル" in name:
            sign_sub = "ご宿泊・フロント"
        elif "convenience" in raw_cat or "セブン" in name:
            sign_sub = "24時間営業"
        elif "izakaya" in raw_cat or "pub" in raw_cat:
            sign_sub = "地酒・居酒屋"
        elif "cafe" in raw_cat:
            sign_sub = "珈琲・カフェ"
        elif "bakery" in raw_cat:
            sign_sub = "焼きたてパン・洋菓子"
        elif "books" in raw_cat or "書店" in name:
            sign_sub = "書籍・文具"
        elif "clinic" in raw_cat or "medical" in raw_cat or "歯科" in name or "医院" in name:
            sign_sub = "診療案内・受付"
        elif "restaurant" in raw_cat or "soba" in name or "そば" in name:
            sign_sub = "お食事処"
        elif cat == "temple_heritage":
            sign_sub = "文化財・史跡" if "heritage" in raw_cat or "historic" in raw_cat else "佐野市観光スポット"
        elif cat == "park_sight":
            sign_sub = "佐野市 公園・見どころ"
        elif "post_office" in raw_cat:
            sign_sub = "郵便・貯金・保険"
        elif "観光物産会館" in name:
            sign_sub = "特産品・いもフライ・おみやげ"
        elif "佐野市役所" in name:
            sign_sub = "佐野市役所・1F さのまるの家"

        # Derive storefront_type
        st_type = p.get("storefront_type") or p.get("archetype") or ""
        if not st_type:
            if cat == "ramen":
                st_type = "ramen_noren"
            elif cat in ("sweets", "imofry"):
                st_type = "traditional_shop"
            elif cat == "temple_heritage":
                st_type = "temple_heritage"
            elif cat == "park_sight":
                st_type = "park_plaza"
            elif "hotel" in raw_cat:
                st_type = "hotel_lobby"
            elif "bank" in raw_cat:
                st_type = "bank_facade"
            else:
                st_type = "modern_shop"

        return {
            "id": p.get("id", f"poi_{it['src']}_{len(merged)}"),
            "name": name,
            "address": p.get("address", ""),
            "category": cat,
            "raw_category": raw_cat,
            "x": it["x"],
            "z": it["z"],
            "lat": float(p["lat"]),
            "lon": float(p["lon"]),
            "levels": lv_int,
            "height_m": h_val,
            "roof_shape": normalize_roof_shape(roof_raw, "flat" if (lv_int or 2) >= 3 else "gabled") if roof_raw else "",
            "roof_raw": roof_raw,
            "roof_hex": rhex,
            "wall_hex": whex,
            "sign_style": p.get("sign_style", "fascia"),
            "sign_bg_hex": sign_bg,
            "sign_fg_hex": sign_fg,
            "sign_text": sign_text,
            "sign_sub": sign_sub,
            "storefront_type": st_type,
            "promo_desc": (p.get("promo_desc") or "").strip(),
            "secondary_sign": p.get("secondary_sign", "") or "",
            "src": it["src"],
            "match_key": _clean_poi_match_name(name),
            "is_park_or_monument": (lv_int == 0) or raw_cat in ("park", "park_plaza", "historic", "historic_site", "historic_structure", "monument"),
            "is_custom_hero_struct": p.get("id") in (
                "ekimae_sano_station", "sano_station_north_bridge", "ekimae_sano_city_hall", "sano_city_hall",
                "daishi_sanmon", "daishi_hondo", "daishi_bell_tower", "daishi_toshogu_karamon",
                "daishi_mizuko_jizo", "daishi_tanaka_shozo_grave", "daishi_pagoda_osouji",
                "sano_road_milestone",
            ),
        }

    # Explicit alias groups for known cross-file duplicates
    ALIAS_GROUPS = {
        "ekimae_sano_city_hall": "city_hall",
        "sano_city_hall": "city_hall",
        "ekimae_tax_office": "tax_office",
        "sano_tax_office": "tax_office",
        "ekimae_tochigi_bank": "tochigi_bank",
        "tochigi_bank_sano": "tochigi_bank",
        "ekimae_ntt_sano_bldg": "ntt_sano",
        "ntt_sano_building": "ntt_sano",
        "ekimae_ashikaga_bank": "ashikaga_bank",
        "ashikaga_bank_sano": "ashikaga_bank",
        "ekimae_gunma_bank": "gunma_bank",
        "gunma_bank_sano": "gunma_bank",
        "ekimae_sano_miraikan": "miraikan",
        "tamura_koichi_ceramic": "miraikan",
        "ekimae_kamadaya": "kamadaya",
        "kamadaya_iga": "kamadaya",
        "ekimae_7eleven_station": "7eleven_wakamatsu",
        "seven_eleven_wakamatsu": "7eleven_wakamatsu",
        "ekimae_soba_kurita": "soba_kurita",
        "kurita_soba_wakamatsu": "soba_kurita",
        "ekimae_rep_cafe": "rep_cafe",
        "rep_cafe_wakamatsu": "rep_cafe",
        "ekimae_yazawa_honten": "yazawa_honten",
        "yazawa_honten_unagi": "yazawa_honten",
        "ekimae_chakoya": "chakoya",
        "chakoya_iga": "chakoya",
        "ekimae_emma_tapioca": "emma_tapioca",
        "emma_tapioca_sano": "emma_tapioca",
        "ekimae_eirakuya_books": "eirakuya_books",
        "eirakuya_books": "eirakuya_books",
        "ekimae_magotaro_shrine_park": "magotaro",
        "magotaro_shrine": "magotaro",
    }

    seen_aliases = {}
    for it in raw_items:
        cand = norm_item(it)
        alias = ALIAS_GROUPS.get(cand["id"])
        dup_idx = None
        if alias and alias in seen_aliases:
            dup_idx = seen_aliases[alias]
        else:
            for idx, ex in enumerate(merged):
                d = math.hypot(ex["x"] - cand["x"], ex["z"] - cand["z"])
                mk_a, mk_b = ex["match_key"], cand["match_key"]
                if d < 12.0 and (mk_a == mk_b or (len(mk_a) >= 3 and mk_a in mk_b) or (len(mk_b) >= 3 and mk_b in mk_a)):
                    dup_idx = idx
                    break
                if d < 65.0 and len(mk_a) >= 4 and mk_a == mk_b:
                    dup_idx = idx
                    break
        if dup_idx is not None:
            ex = merged[dup_idx]
            # Enrich missing fields from duplicate record without losing ortho/height precision
            if ex["height_m"] is None and cand["height_m"] is not None:
                ex["height_m"] = cand["height_m"]
            if ex["levels"] is None and cand["levels"] is not None:
                ex["levels"] = cand["levels"]
            if not ex["wall_hex"] and cand["wall_hex"]:
                ex["wall_hex"] = cand["wall_hex"]
            if not ex["roof_hex"] and cand["roof_hex"]:
                ex["roof_hex"] = cand["roof_hex"]
            if not ex["roof_shape"] and cand["roof_shape"]:
                ex["roof_shape"] = cand["roof_shape"]
            if len(cand["promo_desc"]) > len(ex["promo_desc"]):
                ex["promo_desc"] = cand["promo_desc"]
            if not ex["secondary_sign"] and cand["secondary_sign"]:
                ex["secondary_sign"] = cand["secondary_sign"]
            if ex["category"] == "retail_bank" and cand["category"] != "retail_bank":
                ex["category"] = cand["category"]
            # Special merge note for 佐野未来館 + 田村耕一陶芸館
            if alias == "miraikan":
                ex["levels"] = 4
                ex["height_m"] = 15.0
                ex["name"] = "佐野未来館（田村耕一陶芸館）"
                ex["sign_text"] = "佐野未来館 田村耕一陶芸館"
                ex["sign_sub"] = "人間国宝・陶芸展示・まちなか交流"
            elif alias == "ntt_sano":
                ex["levels"] = 4
                ex["height_m"] = 16.5
            elif alias == "city_hall":
                ex["levels"] = 7
                ex["height_m"] = 28.5
                ex["sign_sub"] = "佐野市役所・1F さのまるの家"
        else:
            if alias:
                seen_aliases[alias] = len(merged)
            merged.append(cand)

    # Supplement with any active named shops/amenities from osm_poi_dump.json not already covered
    dump_path = os.path.join(RESEARCH_DIR, "osm_poi_dump.json")
    added_osm = 0
    if os.path.exists(dump_path):
        with open(dump_path, "r", encoding="utf-8") as f:
            dump = json.load(f)
        for op in dump.get("named_pois", []):
            cat_raw = op.get("category", "")
            nm = (op.get("name") or "").strip()
            if not nm or cat_raw.startswith(("railway=", "place=", "man_made=")):
                continue
            if any(bad in nm for bad in ("廃業", "閉店", "日光軒", "さのまるの家", "マンション", "電波塔", "神の家", "大橋")):
                continue
            ox, oz = float(op["x_m"]), float(op["z_m"])
            if not (-820.0 <= ox <= 470.0 and -510.0 <= oz <= 820.0):
                continue
            # Skip if already represented within 40m (or same name within 80m)
            mk = _clean_poi_match_name(nm)
            if any(math.hypot(m["x"] - ox, m["z"] - oz) < 40.0 or (len(mk) >= 3 and (mk in m["match_key"] or m["match_key"] in mk) and math.hypot(m["x"] - ox, m["z"] - oz) < 90.0) for m in merged):
                continue
            # Map OSM category
            raw_c = cat_raw.split("=", 1)[-1]
            cat = normalize_poi_category(raw_c, nm)
            is_park = raw_c in ("park", "pitch")
            bg = {
                "ramen": "#8c1f1a", "imofry": "#b55618", "sweets": "#4a3328",
                "cafe_food": "#2e353c", "temple_heritage": "#2d3238",
                "park_sight": "#2f5741", "retail_bank": "#1f3c68", "civic_hotel": "#26374b",
            }.get(cat, "#26374b")
            lv_o = op.get("building_levels")
            lv_int = int(float(str(lv_o).split(";")[0])) if lv_o else (0 if is_park else 2)
            sub = "佐野市 施設・店舗"
            if raw_c in ("dentist", "doctors"):
                sub = "診療案内・受付"
            elif raw_c == "school":
                sub = "教育施設"
            elif raw_c == "post_office":
                sub = "郵便・貯金・保険"
            elif raw_c == "pharmacy":
                sub = "処方箋・日用品"
            elif is_park:
                sub = "佐野市 公園"
            merged.append({
                "id": f"osm_{op['type']}_{op['id']}",
                "name": nm,
                "address": "",
                "category": cat,
                "raw_category": raw_c,
                "x": ox,
                "z": oz,
                "lat": float(op["lat"]),
                "lon": float(op["lon"]),
                "levels": lv_int,
                "height_m": None,
                "roof_shape": "flat" if raw_c in ("school", "post_office") else "",
                "roof_raw": "",
                "roof_hex": "",
                "wall_hex": "",
                "sign_style": "monument" if (is_park or cat == "temple_heritage") else "fascia",
                "sign_bg_hex": bg,
                "sign_fg_hex": "#fff9ee",
                "sign_text": nm if len(nm) <= 20 else nm[:19],
                "sign_sub": sub,
                "storefront_type": "park_plaza" if is_park else "modern_shop",
                "promo_desc": f"佐野市中心市街地の実在スポット「{nm}」。",
                "secondary_sign": "",
                "src": "osm_extra",
                "match_key": mk,
                "is_park_or_monument": is_park,
                "is_custom_hero_struct": False,
            })
            added_osm += 1

    print(f"  Merged verified POIs: {len(merged)} total ({added_osm} extra active from osm_poi_dump)")
    return merged


def _wall_clearance_penalty(
    mx: float,
    mz: float,
    nx: float,
    nz: float,
    skip_bldg_id: int | None,
    bldg_grid: dict | None,
    all_buildings: list[dict] | None,
) -> float:
    """
    Test outward clearance ray (mx + nx * d, mz + nz * d) for d in [1.2, 2.5, 4.2, 6.0]
    against all other building polygons. Heavily penalize narrow side/back gaps.
    """
    if bldg_grid is None or all_buildings is None:
        return 0.0
    probe_x = mx + nx * 3.0
    probe_z = mz + nz * 3.0
    gx, gz = int(probe_x // 32), int(probe_z // 32)
    nearby = []
    for dx in (-2, -1, 0, 1, 2):
        for dz in (-2, -1, 0, 1, 2):
            for bi in bldg_grid.get((gx + dx, gz + dz), []):
                nb = all_buildings[bi]
                if skip_bldg_id is not None and nb["id"] == skip_bldg_id:
                    continue
                nearby.append(nb)
    if not nearby:
        return 0.0
    for d, pen in ((1.2, 36.0), (2.5, 28.0), (4.2, 18.0), (6.0, 12.0)):
        tx = mx + nx * d
        tz = mz + nz * d
        for nb in nearby:
            if abs(nb["cx"] - tx) > 45.0 or abs(nb["cz"] - tz) > 45.0:
                continue
            if point_in_poly(tx, tz, nb["pts"]):
                return pen
    return 0.0


def find_street_facing_wall(
    cx: float,
    cz: float,
    ring: list[tuple[float, float]],
    target_qx: float,
    target_qz: float,
    min_wall_len: float = 2.6,
    self_bldg_id: int | None = None,
    bldg_grid: dict | None = None,
    all_buildings: list[dict] | None = None,
) -> tuple[float, float, float, float, float] | None:
    to_rx = target_qx - cx
    to_rz = target_qz - cz
    rl = math.hypot(to_rx, to_rz)
    if rl < 1e-6:
        return None
    to_rx /= rl
    to_rz /= rl
    best = None
    best_score = -1e9
    for i in range(len(ring)):
        p0 = ring[i]
        p1 = ring[(i + 1) % len(ring)]
        wx, wz = p1[0] - p0[0], p1[1] - p0[1]
        wlen = math.hypot(wx, wz)
        if wlen < min_wall_len:
            continue
        mx, mz = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
        nx, nz = -wz / wlen, wx / wlen
        if (mx - cx) * nx + (mz - cz) * nz < 0:
            nx, nz = -nx, -nz
        align = nx * to_rx + nz * to_rz
        pen = _wall_clearance_penalty(mx, mz, nx, nz, self_bldg_id, bldg_grid, all_buildings)
        align_bonus = 4.0 if (align > 0.25 and pen == 0.0) else 0.0
        score = align * 10.0 + align_bonus + min(wlen, 14.0) * 0.25 - pen
        if score > best_score:
            best_score = score
            best = (mx, mz, nx, nz, wlen)
    if best is None:
        # Fallback: pick longest wall edge closest to road target with best clearance
        for i in range(len(ring)):
            p0 = ring[i]
            p1 = ring[(i + 1) % len(ring)]
            wx, wz = p1[0] - p0[0], p1[1] - p0[1]
            wlen = math.hypot(wx, wz)
            if wlen < 1.5:
                continue
            mx, mz = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
            nx, nz = -wz / wlen, wx / wlen
            if (mx - cx) * nx + (mz - cz) * nz < 0:
                nx, nz = -nx, -nz
            d = math.hypot(mx - target_qx, mz - target_qz)
            pen = _wall_clearance_penalty(mx, mz, nx, nz, self_bldg_id, bldg_grid, all_buildings)
            score = -d + min(wlen, 10.0) * 0.2 - pen
            if score > best_score:
                best_score = score
                best = (mx, mz, nx, nz, wlen)
    return best


def build_poi_attachments(poi: dict, b_h: float, wall_span: float) -> tuple[str, dict]:
    cat = poi["category"]
    raw_cat = poi["raw_category"]
    name = poi["name"]
    levels = max(1, int(poi.get("levels") or round(b_h / 3.45)))

    if poi.get("is_park_or_monument") or poi.get("is_custom_hero_struct"):
        return "monument", {}

    attach = {
        "fascia": {
            "w": round(min(max(2.6, wall_span * 0.72), 6.2), 2),
            "h": 0.98 if levels >= 2 else 0.86,
            "yOff": round(min(3.35, max(2.65, b_h * 0.52)), 2),
        }
    }
    style = "fascia"

    # Vertical projecting sleeve sign (袖看板) on ALL 2F+ commercial/ramen/soba/cafe/wagashi/izakaya/bank/juku/clinic/hotel POIs
    is_juku = (
        any(k in raw_cat.lower() for k in ("juku", "cram", "tutor"))
        or any(k in name for k in ("ゼミ", "予備校", "塾", "QUALIER", "スクール"))
    )
    is_school_building = (
        raw_cat.lower() in ("school", "education", "park_shrine")
        and not is_juku
    )
    wants_sleeve = (
        levels >= 2
        and b_h >= 5.2
        and (
            cat in ("ramen", "imofry", "sweets", "cafe_food", "retail_bank", "civic_hotel")
            or is_juku
        )
        and not is_school_building
        and not any(k in name for k in ("中学校", "小学校", "高等学校", "高校"))
    )
    if wants_sleeve:
        attach["sleeve"] = {
            "w": 0.88,
            "h": 3.1,
            "yOff": round(min(5.2, max(3.6, b_h * 0.62)), 2),
            "proj": 0.96,
        }
        style = "fascia_sleeve"

    # Freestanding illuminated roadside pole sign (ポール看板) for 1F shops & roadside stores
    if levels == 1 and cat in ("ramen", "imofry", "sweets", "cafe_food", "retail_bank"):
        attach["pole_sign"] = {
            "w": 1.15,
            "h": 1.75,
            "poleH": 4.5,
        }

    # Traditional noren curtains
    if cat in ("ramen", "sweets", "imofry") or any(k in name for k in ("そば", "うなぎ", "うどん", "居酒屋", "寿司", "ちゃこや", "紬", "ホームラン", "若葉", "小暮食堂", "吾妻")):
        n_col = "#8c211d" if cat == "ramen" else ("#3d352e" if cat == "sweets" else ("#b5541a" if cat == "imofry" else "#23364f"))
        attach["noren"] = {
            "w": round(min(max(1.8, wall_span * 0.42), 2.8), 2),
            "h": 0.72,
            "color": n_col,
            "count": 4,
        }
        if style == "fascia":
            style = "noren_nobori"

    # Roadside nobori flags
    if cat in ("ramen", "imofry") or "観光物産会館" in name or "大師庵" in name or "新井屋" in name or "大坂屋" in name:
        nb_col = "#c93822" if cat == "ramen" else ("#d46a18" if cat == "imofry" else "#1f4d7a")
        nb_txt = "佐野らーめん" if cat == "ramen" else ("いもフライ" if cat == "imofry" else "佐野名物")
        attach["nobori"] = {"count": 2, "color": nb_col, "text": nb_txt}

    # Fabric awning (軒先テント) for cafes, bakeries, convenience, bookstores, sweets
    if any(k in raw_cat for k in ("cafe", "bakery", "books", "convenience", "retail")) or "パン" in name or "ケーキ" in name or "珈琲" in name or "喫茶" in name:
        aw_col = "#1c6b3d" if "セブン" in name else (poi["sign_bg_hex"] if cat == "cafe_food" else "#7a3b2e")
        attach["awning"] = {
            "w": round(min(max(2.4, wall_span * 0.66), 4.8), 2),
            "d": 1.05,
            "color": aw_col,
            "yOff": 2.75,
        }

    return style, attach


# ---------------- Main Pipeline ----------------

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify", action="store_true", help="Run integrity assertions after building")
    args = parser.parse_args()

    os.makedirs(os.path.join(OUT_DIR, "chunks"), exist_ok=True)
    x_min, z_min = latlon_to_xz(LAT_MAX, LON_MIN)  # NW corner -> min X, min Z (-Z is North)
    x_max, z_max = latlon_to_xz(LAT_MIN, LON_MAX)  # SE corner -> max X, max Z (+Z is South)
    pad = 40.0
    t_xmin, t_xmax = x_min - pad, x_max + pad
    t_zmin, t_zmax = z_min - pad, z_max + pad

    print(f"[1/6] Sampling GSI 5m/10m DEM over Sano Central ({x_max - x_min:.0f}m x {z_max - z_min:.0f}m)...")
    dem = DemSampler()
    terrain_data, sample_y = build_terrain_grid(dem, t_xmin, t_xmax, t_zmin, t_zmax)

    print("[2/6] Loading z18 GSI ortho mosaic & OpenStreetMap buildings, roads, parks, signals, parking...")
    ortho_mosaic, ortho_x0, ortho_y0, has_ortho = load_ortho18_mosaic()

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
                        "pts": [[round(p[0], 2), round(p[1], 2)] for p in ring],
                    })
        elif el["type"] == "node":
            x, z = latlon_to_xz(el["lat"], el["lon"])
            if x_min <= x <= x_max and z_min <= z <= z_max:
                if tags.get("highway") == "traffic_signals":
                    osm_signals.append((x, z))
                elif tags.get("highway") == "crossing":
                    osm_crossings.append((x, z))

    # Extract real OSM amenity=parking polygons from cached osm_sano_full.json
    known_parking_names = [
        ("佐野厄除け大師 境内参拝者駐車場", -618.6, 552.2),
        ("佐野厄除け大師 無料大駐車場（北）", -574.0, 498.0),
        ("佐野厄除け大師 南西無料駐車場", -668.3, 687.8),
        ("城山公園駅北駐車場", 67.5, -134.5),
        ("佐野市役所 駐車場", -54.9, 280.1),
    ]
    osm_parkings = []
    if os.path.exists(OSM_FULL_PATH):
        with open(OSM_FULL_PATH, "r", encoding="utf-8") as f:
            osm_full = json.load(f)
        node_ll = {e["id"]: (e["lat"], e["lon"]) for e in osm_full.get("elements", []) if e["type"] == "node" and "lat" in e}
        for e in osm_full.get("elements", []):
            tags = e.get("tags", {})
            if e["type"] != "way" or tags.get("amenity") != "parking":
                continue
            pts = [latlon_to_xz(*node_ll[nid]) for nid in e.get("nodes", []) if nid in node_ll]
            ring = simplify_ring(pts, 0.25)
            if len(ring) < 3:
                continue
            area, cx, cz = poly_area_and_centroid(ring)
            if area < 0:
                ring = list(reversed(ring))
                area = -area
            if area < 45.0:
                continue
            if not (t_xmin <= cx <= t_xmax and t_zmin <= cz <= t_zmax):
                continue
            # Exclude inner 惣宗寺 ceremonial courtyard parking (way/450070937: cx=-616.55, cz=561.47)
            # while keeping external tourist parking lots outside the precinct
            if int(e["id"]) == 450070937 or (-650.0 < cx < -600.0 and 528.0 < cz < 625.0):
                continue
            yaw, _, _, _, _, _, _, _, _ = compute_obb(ring)
            surface = tags.get("surface", "asphalt")
            if surface not in ("asphalt", "gravel", "concrete"):
                surface = "asphalt"
            pname = tags.get("name", "")
            if not pname:
                best_d = 45.0
                for kn, kx, kz in known_parking_names:
                    kd = math.hypot(cx - kx, cz - kz)
                    if kd < best_d:
                        best_d = kd
                        pname = kn
            osm_parkings.append({
                "id": int(e["id"]),
                "name": pname or "駐車場",
                "surface": surface,
                "cx": round(cx, 2),
                "cz": round(cz, 2),
                "y": round(sample_y(cx, cz), 2),
                "yaw": round(yaw, 4),
                "area": round(area, 1),
                "stalls": (surface != "gravel" and area >= 120.0),
                "pts": [[round(p[0], 2), round(p[1], 2)] for p in ring],
            })
    # Add missing 佐野市万町駐車場 (SW corner of 例幣使街道 × 殿町通り, photo_spec_yorozucho_tono.json)
    if not any(-275.0 <= pk["cx"] <= -230.0 and 305.0 <= pk["cz"] <= 345.0 for pk in osm_parkings):
        yp_ring = [[-269.0, 310.0], [-235.0, 310.0], [-235.0, 338.0], [-269.0, 338.0]]
        yp_cx, yp_cz = -252.0, 324.0
        osm_parkings.append({
            "id": 990001001,
            "name": "佐野市万町駐車場",
            "surface": "asphalt",
            "cx": yp_cx,
            "cz": yp_cz,
            "y": round(sample_y(yp_cx, yp_cz), 2),
            "yaw": 0.0,
            "area": round(34.0 * 28.0, 1),
            "stalls": True,
            "pts": yp_ring,
        })
    print(f"  Extracted {len(osm_parkings)} real OSM/verified parking polygons inside terrain bounds")

    # Spatial index for OSM buildings (25m cells)
    osm_bldg_grid = defaultdict(list)
    for ob in osm_buildings:
        gx, gz = int(ob["cx"] // 25), int(ob["cz"] // 25)
        osm_bldg_grid[(gx, gz)].append(ob)

    print("[3/6] Decoding GSI optimal_bvmap-v1 Zoom 16 vector tiles for Central Sano...")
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
                f"https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/16/{tx}/{ty}.pbf",
            )
            if not pbf or pbf.startswith(b"<"):
                continue
            layers = parse_mvt(pbf)

            if "BldA" in layers:
                ext = float(layers["BldA"]["extent"])
                for feat in layers["BldA"]["features"]:
                    vt_code = feat["props"].get("vt_code", 3101)
                    for ring_px in feat["paths"]:
                        if len(ring_px) < 4:
                            continue
                        pts = [latlon_to_xz(*tile_xy_to_latlon(16, tx, ty, px / ext, py / ext)) for px, py in ring_px]
                        ring = simplify_ring(pts, 0.18)
                        if len(ring) < 3:
                            continue
                        area, cx, cz = poly_area_and_centroid(ring)
                        if abs(area) < 6.5:
                            continue
                        if not (x_min - 25 <= cx <= x_max + 25 and z_min - 25 <= cz <= z_max + 25):
                            continue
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
                        pts = [latlon_to_xz(*tile_xy_to_latlon(16, tx, ty, px / ext, py / ext)) for px, py in path_px]
                        if any(x_min - 40 <= p[0] <= x_max + 40 and z_min - 40 <= p[1] <= z_max + 40 for p in pts):
                            roads.append({
                                "width": round(width_m, 2),
                                "cat": rdctg,
                                "pts": [[round(p[0], 2), round(p[1], 2)] for p in pts],
                            })

            if "RailCL" in layers:
                ext = float(layers["RailCL"]["extent"])
                for feat in layers["RailCL"]["features"]:
                    for path_px in feat["paths"]:
                        if len(path_px) < 2:
                            continue
                        pts = [latlon_to_xz(*tile_xy_to_latlon(16, tx, ty, px / ext, py / ext)) for px, py in path_px]
                        if any(x_min - 40 <= p[0] <= x_max + 40 and z_min - 40 <= p[1] <= z_max + 40 for p in pts):
                            railways.append([[round(p[0], 2), round(p[1], 2)] for p in pts])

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

            if "Anno" in layers:
                ext = float(layers["Anno"]["extent"])
                for feat in layers["Anno"]["features"]:
                    txt = feat["props"].get("vt_text", "")
                    if not txt or not feat["paths"]:
                        continue
                    px, py = feat["paths"][0][0]
                    x, z = latlon_to_xz(*tile_xy_to_latlon(16, tx, ty, px / ext, py / ext))
                    if x_min <= x <= x_max and z_min <= z <= z_max:
                        annos.append({"text": txt, "x": round(x, 1), "z": round(z, 1), "code": feat["props"].get("vt_code", 0)})

    # Deduplicate tile-border buildings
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

    # Match OSM street names onto GSI road segments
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

    # Trim erroneous asphalt segments inside civic/temple pedestrian precincts:
    # 1. 駅前通り north of z=26.5 (South Plaza fountain & double-ring monument)
    # 2. 佐野厄除け大師 temple courtyard (x in [-706, -628], z in [536, 628])
    # 3. 佐野駅 城山公園口 North Exit park apron (x in [-26, 6], z in [-132, -100])
    def _in_daishi_courtyard(x: float, z: float) -> bool:
        return -706.0 <= x <= -628.0 and 536.0 <= z <= 628.0

    def _in_north_exit_apron(x: float, z: float) -> bool:
        return -26.0 <= x <= 6.0 and -132.0 <= z <= -100.0

    trimmed_roads = []
    dropped_daishi_roads = 0
    dropped_north_roads = 0
    trimmed_north_roads = 0
    for r in roads:
        pts = r["pts"]
        if len(pts) < 2:
            continue
        mx_idx, mz_idx = pts[len(pts) // 2]
        mx_true = 0.5 * (pts[0][0] + pts[-1][0])
        mz_true = 0.5 * (pts[0][1] + pts[-1][1])
        if len(pts) == 2:
            if -20.0 <= mx_true <= 4.0 and max(pts[0][1], pts[1][1]) <= 26.5 and min(pts[0][1], pts[1][1]) >= 0.0 and "駅前通り" in r.get("name", ""):
                continue
        if _in_daishi_courtyard(mx_idx, mz_idx) or _in_daishi_courtyard(mx_true, mz_true):
            dropped_daishi_roads += 1
            continue
        if _in_north_exit_apron(mx_idx, mz_idx) or _in_north_exit_apron(mx_true, mz_true):
            dropped_north_roads += 1
            continue
        if any(_in_north_exit_apron(p[0], p[1]) for p in pts):
            if len(pts) == 2:
                dropped_north_roads += 1
                continue
            kept_pts = [p for p in pts if not _in_north_exit_apron(p[0], p[1])]
            if len(kept_pts) < 2:
                dropped_north_roads += 1
                continue
            r = dict(r)
            r["pts"] = kept_pts
            trimmed_north_roads += 1
        trimmed_roads.append(r)
    print(f"  Trimmed roads: Daishi dropped={dropped_daishi_roads}, North Exit dropped={dropped_north_roads}, North Exit clipped={trimmed_north_roads}")
    roads = trimmed_roads

    # Add missing 三日月通り north half (例幣使街道 z=303.2 -> southern tip z=384.39)
    roads.append({
        "width": 4.1,
        "cat": "市区町村道等",
        "name": "三日月通り",
        "pts": [[-186.5, 303.2], [-184.12, 384.39]],
    })

    # Trim 19.3m duplicate overlapping 例幣使街道 segment in chunk -4_1 (loc_fix_08_oomachi.json)
    trimmed_reiheishi = 0
    for r in roads:
        pts = r.get("pts", [])
        if (
            len(pts) == 3
            and "例幣使" in r.get("name", "")
            and abs(pts[0][0] - (-794.97)) < 1.0
            and abs(pts[-1][0] - (-765.13)) < 1.0
        ):
            r["pts"] = [pts[0], [-784.38, 272.16]]
            trimmed_reiheishi += 1
    if trimmed_reiheishi:
        print(f"  Trimmed {trimmed_reiheishi} overlapping 例幣使街道 road segment(s) (-4_1 19.3m dedup)")

    # Build intersections early so roads can mark yellow_solid near major junctions
    wide_road_segs = []
    all_road_segs = []
    for r in roads:
        pts = r["pts"]
        nm = r.get("name", "")
        cat = r.get("cat", "")
        for i in range(len(pts) - 1):
            all_road_segs.append((pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r["width"], nm, cat))
            if r["width"] >= 7.0:
                wide_road_segs.append((pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r["width"], nm))

    intersections = []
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

    # Enrich road metadata (lanes, centerLine, hasSidewalk, swWidth, undergroundPower)
    NAMED_SW_CORRIDORS = ("駅前通り", "例幣使街道", "県道215号", "県道67号", "殿町通り", "大師通り", "シンボルロード")
    for r in roads:
        w = r["width"]
        nm = r.get("name", "")
        cat = r.get("cat", "")
        pts = r["pts"]
        mx, mz = pts[len(pts) // 2]

        # Enrich road metadata (lanes, centerLine, hasSidewalk, swWidth, undergroundPower, surface, shoulderHex, bikeLaneHex, hasBraille)
        p0, pN = pts[0], pts[-1]
        mx_true = 0.5 * (p0[0] + pN[0])
        mz_true = 0.5 * (p0[1] + pN[1])
        is_ns = abs(pN[1] - p0[1]) > abs(pN[0] - p0[0])
        is_ew = not is_ns

        # Correct OSM street-name mismatches discovered during photo survey
        if is_ew and -135.0 <= mx_true <= -14.0 and 74.0 <= mz_true <= 88.0:
            nm = "駅前一番街"
            r["name"] = nm
        elif is_ew and w >= 8.0 and 265.0 <= mz_true <= 325.0 and -830.0 <= mx_true <= -42.0 and (
            any(k in nm for k in ("例幣使街道", "あいさつ通り", "本町", "大町", "昭和通り")) or nm == ""
        ):
            nm = "例幣使街道"
            r["name"] = nm
        elif is_ns and -242.0 <= mx <= -225.0 and 155.0 <= mz <= 303.0 and w >= 5.5:
            nm = "殿町通り"
            r["name"] = nm
        elif is_ns and -172.0 <= mx <= -162.0 and 198.0 <= mz <= 305.0:
            nm = "ギオン小路"
            r["name"] = nm
        elif is_ns and -192.0 <= mx <= -180.0 and 300.0 <= mz <= 426.0 and w < 5.5:
            nm = "三日月通り"
            r["name"] = nm
        elif is_ns and -385.0 <= mx <= -350.0 and 415.0 <= mz <= 815.0 and w >= 8.0:
            nm = "大祝町通り"
            r["name"] = nm
        elif is_ew and -742.0 <= mx <= -495.0 and 385.0 <= mz <= 416.0 and w >= 8.0:
            nm = "仲町通り"
            r["name"] = nm

        if w >= 13.0:
            lanes = 4
        elif w >= 5.8:
            lanes = 2
        else:
            lanes = 1

        near_isect = any(math.hypot(mx - it["x"], mz - it["z"]) < 36.0 for it in intersections)
        is_arterial = any(k in cat for k in ("国道", "都道府県道", "県道", "主要地方道")) or any(k in nm for k in ("駅前通り", "例幣使街道"))
        if lanes == 1:
            center_line = "none"
        elif near_isect or (is_arterial and w >= 7.5):
            center_line = "yellow_solid"
        else:
            center_line = "dashed"

        has_sw = (w >= 7.5) or any(k in nm for k in NAMED_SW_CORRIDORS)
        sw_w = round(max(1.6, min(3.0, w * 0.22)), 2) if has_sw else 0.0

        # Underground utility lines on Ekimae-dori (県道215号佐野停車場線, Sano Station South Exit -> City Hall)
        is_ekimae_ug = (
            ("駅前通り" in nm or "佐野停車場" in nm)
            or (-65.0 <= mx <= 40.0 and -12.0 <= mz <= 225.0 and w >= 9.0)
        )

        # ---- Photo-verified corridor overrides ----
        # 0. 駅前一番街 (E-W bar alley west of 駅前通り, t05704.jpg): brick paver, no centerline, no braille
        if nm == "駅前一番街":
            lanes = 1
            center_line = "none"
            has_sw = False
            sw_w = 0.0
            r["surface"] = "brick_paver"
            r["noBraille"] = True
            is_ekimae_ug = False

        # 1. 駅前通り (N-S, z=26.5..312): 2-lane (~11.0m carriage + 2.5m sidewalks each side = 16.0m total)
        elif is_ns and "駅前通り" in nm and -45.0 <= mx <= 2.0 and 26.5 <= mz <= 312.0 and w >= 13.0:
            r["width"] = 16.0
            lanes = 2
            has_sw = True
            sw_w = 2.5
            center_line = "orange_dashed" if mz < 165.0 else "yellow_solid"
            is_ekimae_ug = True

        # 2. 殿町通り (N-S, z=155..303): white dashed centerline (fix erroneous yellow_solid)
        elif nm == "殿町通り" and is_ns and 150.0 <= mz <= 305.0:
            lanes = 2
            center_line = "white_dashed"

        # 3. ギオン小路 (N-S pedestrian-priority brick paver shared street)
        elif nm == "ギオン小路":
            lanes = 1
            center_line = "none"
            has_sw = False
            sw_w = 0.0
            r["surface"] = "brick_paver"
            r["noBraille"] = True

        # 4. 三日月通り (narrow single-lane alley)
        elif nm == "三日月通り":
            lanes = 1
            center_line = "none"
            has_sw = False
            sw_w = 0.0

        # 5. 日光例幣使街道 / あいさつ通り / 本町 / 大町 & 高砂町中央通り (県道67号 E-W)
        elif is_ew and "例幣使街道" in nm and w >= 8.0:
            lanes = 2
            r["shoulderHex"] = "#8c4a46"
            if -830.0 <= mx_true <= -42.0 and 265.0 <= mz_true <= 325.0:
                center_line = "double_orange_solid"
            else:
                center_line = "yellow_solid"

        # 6. 大祝町通り（江戸街道, z=460..810）: yellow solid centerline
        elif nm == "大祝町通り" and is_ns and 450.0 <= mz <= 815.0:
            lanes = 2
            center_line = "yellow_solid"

        # 7. 仲町通り (east of x=-737.7, z=385..416): blue bicycle lane stripe
        elif nm == "仲町通り" and is_ew and mx > -737.7:
            r["bikeLaneHex"] = "#2a77b5"

        # Yellow tactile braille blocks ONLY on modern civic boulevards (駅前通り, 市役所 perimeter, station rotary approaches)
        is_historic_reiheishi = any(k in nm for k in ("例幣使街道", "例幣使", "あいさつ通り"))
        is_brick_or_no_braille = (r.get("surface") == "brick_paver") or bool(r.get("noBraille"))
        is_ekimae_boulevard = ("駅前通り" in nm or "佐野停車場" in nm) and not is_brick_or_no_braille
        is_cityhall_perimeter = (-115.0 <= mx_true <= 25.0 and 165.0 <= mz_true <= 325.0)
        is_station_rotary = (-85.0 <= mx_true <= 85.0 and -110.0 <= mz_true <= 45.0)
        r["hasBraille"] = bool(
            has_sw
            and not is_historic_reiheishi
            and not is_brick_or_no_braille
            and (is_ekimae_boulevard or is_cityhall_perimeter or is_station_rotary)
        )

        r["lanes"] = lanes
        r["centerLine"] = center_line
        r["hasSidewalk"] = has_sw
        r["swWidth"] = sw_w
        if is_ekimae_ug:
            r["undergroundPower"] = True
        r.pop("_stationConnector", None)

    print(f"[4/6] Enriching {len(dedup_buildings)} buildings with ortho18 roofs, OBB ridge angles & calibrated Sano heights...")

    bldg_spatial = defaultdict(list)
    for idx, b in enumerate(dedup_buildings):
        bldg_spatial[(int(b["cx"] // 25), int(b["cz"] // 25))].append((idx, b))

    # Build enriched buildings base pass
    enriched_buildings = []
    bldg_meta = []  # parallel helper metadata (min_road_d, near_road_name, near_qx, near_qz, zone, obb)
    landmarks_meta = []

    for idx, b in enumerate(dedup_buildings):
        cx, cz = b["cx"], b["cz"]
        gx, gz = int(cx // 25), int(cz // 25)
        ring = b["pts"]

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

        # Nearest neighbor building clearance (initial heuristic AO before Blender BVH bake)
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

        # Zone classification
        if "例幣使" in near_road_name or (110 < cz < 380 and -260 < cx < 160):
            zone = "ramen_street"
        elif math.hypot(cx - (-610), cz - 540) < 220 or "殿町" in near_road_name:
            zone = "yakuyoke"
        else:
            zone = "ekimae"

        # OBB ridge orientation + ortho18 roof color sampling
        obb = compute_obb(ring)
        roof_yaw, obb_L, obb_W, _, _, _, _, _, _ = obb
        if has_ortho:
            ortho_hex, roof_var, ortho_lum, ortho_sat = sample_building_ortho(ortho_mosaic, ortho_x0, ortho_y0, ring)
        else:
            ortho_hex, roof_var, ortho_lum, ortho_sat = "#6f7377", 0.14, 112.0, 0.04

        name = matched_tags.get("name", "")
        btag = matched_tags.get("building", "")
        amenity = matched_tags.get("amenity", "")
        tourism = matched_tags.get("tourism", "")
        shop = matched_tags.get("shop", "")
        vt_code = b["vt_code"]
        area = b["area"]

        h_seed = abs(math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1.0
        style = "residential"
        roof = "gabled"
        is_hero = ""
        levels = 2
        height = 6.8

        # Exact hero exclusion map (ONLY exact OSM footprints replaced by src/world/landmarks.js)
        is_hero = HERO_BY_ID.get(idx, "")
        if is_hero == "city_hall":
            style = "civic_modern"
            roof = "flat"
            levels = 7
            height = 31.0
        elif is_hero == "yakuyoke_temple":
            style = "temple"
            roof = "temple"
            levels = 2
            height = 13.5
        elif is_hero == "sano_station":
            style = "station"
            roof = "flat"
            levels = 2 if vt_code != 3111 else 1
            height = 12.5 if area > 220 and vt_code != 3111 else 5.8
        elif is_hero == "ntt_sano":
            style = "office"
            roof = "flat"
            levels = 4
            height = 17.2
        elif is_hero == "araiya_honmachi":
            style = "cultural_retail"
            roof = "gabled"
            levels = 2
            height = 7.4
        elif is_hero == "sano_church":
            style = "cultural_retail"
            roof = "gabled"
            levels = 2
            height = 7.5
        elif is_hero == "daishi_sanmon":
            style = "temple"
            roof = "gabled"
            levels = 1
            height = 8.6
        elif is_hero == "daishi_bell_tower":
            style = "temple"
            roof = "gabled"
            levels = 1
            height = 9.2
        elif is_hero == "daishi_toshogu":
            style = "temple"
            roof = "temple"
            levels = 1
            height = 9.1
        elif is_hero == "daishi_reimeiden":
            style = "temple"
            roof = "temple"
            levels = 2
            height = 10.9
        elif is_hero == "bussankan":
            style = "cultural_retail"
            roof = "flat"
            levels = 2
            height = 9.7
        elif is_hero == "shiroyama_kinenkan":
            style = "cultural_retail"
            roof = "gabled"
            levels = 1
            height = 7.6
        elif is_hero == "shiroyama_kitademaru":
            style = "canopy"
            roof = "hipped"
            levels = 1
            height = 5.8
        elif tourism == "hotel" or btag == "hotel" or "ホテル" in name or "サンルート" in name or "スーパーホテル" in name:
            style = "hotel"
            roof = "flat"
            if "サンルート" in name:
                levels, height = 6, 21.8
            elif "スーパーホテル" in name:
                levels, height = 7, 23.0
            elif "セレクトイン" in name:
                levels, height = 5, 17.5
            else:
                levels = 5 if h_seed < 0.5 else 6
                height = levels * 3.55
        elif "NTT" in name:
            style = "office"
            roof = "flat"
            levels = 4
            height = 16.5
        elif "未来館" in name or "陶芸館" in name:
            style = "cultural_retail"
            roof = "flat"
            levels = 4
            height = 15.0
        elif "銀行" in name or amenity == "bank":
            style = "office"
            roof = "flat"
            levels = 3 if area >= 220 else 2
            height = 12.0 if levels == 3 else 8.4
        elif "観光物産会館" in name:
            style = "cultural_retail"
            roof = "hipped"
            levels = 2
            height = 9.0
        elif vt_code == 3111:
            # Carports, canopies, bike sheds, awnings -> lightweight 1F structures (2.4-2.9m)
            style = "canopy"
            roof = "canopy"
            levels = 1
            height = round(2.4 + h_seed * 0.5, 2)
        elif vt_code == 3102:
            # Calibrated RC commercial/office/public heights: avoid Ekimae-dori box-canyon inflation!
            style = "commercial" if min_road_d < 22 else "office"
            if area < 280.0:
                levels = 2 if h_seed < 0.62 else 3
                height = round(levels * 3.45, 2)  # 6.9m - 10.35m
                roof = "flat" if (roof_var < 0.24 or h_seed > 0.35) else ("hipped" if h_seed > 0.18 else "gabled")
            elif area < 380.0:
                levels = 3 if h_seed < 0.68 else 4
                height = round(levels * 3.50, 2)  # 10.5m - 14.0m
                roof = "flat"
            else:
                levels = 4 + min(2, int(h_seed * 2.3))
                height = round(levels * 3.55, 2)  # 14.2m - 21.3m
                roof = "flat"
        else:
            if shop or amenity in ("restaurant", "cafe", "fast_food", "pharmacy") or btag in ("retail", "commercial") or (min_road_d < 15.0 and area > 75 and cz > -80):
                style = "shophouse"
                levels = 2 if h_seed < 0.80 else 3
                height = round(levels * 3.40, 2)
                if roof_var < 0.15 and h_seed > 0.42:
                    roof = "flat"
                else:
                    roof = "gabled" if h_seed < 0.62 else "hipped"
            else:
                style = "residential"
                levels = 2 if h_seed > 0.24 else 1
                height = round(3.8 + (levels - 1) * 2.95 + h_seed * 0.45, 2)
                if area < 24.0 and levels == 1:
                    roof = "shed"
                elif area >= 240.0 and roof_var < 0.18:
                    roof = "flat"
                elif h_seed < 0.54:
                    roof = "gabled"
                else:
                    roof = "hipped"

        # Override with explicit OSM building:levels / height if present (unless hero landmark)
        if not is_hero:
            if "height" in matched_tags:
                try:
                    hv = max(2.6, float(str(matched_tags["height"]).replace("m", "").strip()))
                    height = hv
                    levels = max(1, int(round(hv / 3.4)))
                except ValueError:
                    pass
            elif "building:levels" in matched_tags:
                try:
                    lv_osm = max(1, int(round(float(str(matched_tags["building:levels"]).split(";")[0]))))
                    levels = lv_osm
                    height = round(lv_osm * (3.5 if style in ("commercial", "office", "hotel", "shophouse") else 3.15), 2)
                except ValueError:
                    pass

        # Compute ridge rise & eave overhang
        if roof == "flat":
            roof_h = 0.0
            eave = 0.0
        elif roof == "canopy":
            roof_h = 0.22
            eave = 0.22
        elif roof == "shed":
            roof_h = round(min(0.95, max(0.38, obb_W * 0.12)), 2)
            eave = 0.28
        elif roof == "temple":
            roof_h = round(min(3.5, max(2.1, obb_W * 0.28)), 2)
            eave = 0.95
        else:  # gabled / hipped
            roof_h = round(min(2.8, max(1.3, obb_W * 0.23)), 2)
            eave = round(0.42 + h_seed * 0.20, 2)

        wall_hex = pick_wall_hex(style, zone, h_seed)
        ground_y = round(sample_y(cx, cz), 2)
        ao_ground = round(min(0.92, 0.44 + 0.46 * min(min_nb_d, 10.0) / 10.0), 3)

        b_entry = {
            "id": idx,
            "cx": round(cx, 2),
            "cz": round(cz, 2),
            "y": ground_y,
            "h": round(height, 2),
            "levels": int(levels),
            "style": style,
            "roof": roof,
            "roofYaw": round(roof_yaw, 4),
            "roofH": roof_h,
            "eave": eave,
            "roofHex": ortho_hex,
            "wallHex": wall_hex,
            "roofVar": roof_var,
            "ao": ao_ground,
            "seed": round(h_seed, 4),
            "pts": [[round(p[0], 2), round(p[1], 2)] for p in ring],
        }
        if name:
            b_entry["name"] = name
        if is_hero:
            b_entry["hero"] = is_hero

        enriched_buildings.append(b_entry)
        bldg_meta.append({
            "area": area,
            "min_road_d": min_road_d,
            "near_road_name": near_road_name,
            "near_qx": near_qx,
            "near_qz": near_qz,
            "zone": zone,
            "obb": obb,
            "ring": ring,
            "vt_code": vt_code,
            "ortho_hex": ortho_hex,
            "roof_var": roof_var,
            "ortho_lum": ortho_lum,
            "ortho_sat": ortho_sat,
            "btag": btag,
            "amenity": amenity,
            "shop": shop,
            "tourism": tourism,
        })

    # Load all 7 photo_spec_*.json overrides (dict & list formats, camelCase & snake_case)
    photo_overrides, suppressed_bldg_ids, override_counts_by_file = load_photo_spec_overrides()
    print(f"  Loaded {len(photo_overrides)} unique photo_spec overrides ({sum(override_counts_by_file.values())} total entries across {len(override_counts_by_file)} files), {len(suppressed_bldg_ids)} suppressed IDs")

    # Suppress any non-hero GSI building inside the central 佐野厄除け大師 courtyard (x in [-696, -628], z in [542, 624])
    # so ONLY photo-accurate custom 3D temple halls (90, 3696, 4274, 484, 503, 99) occupy the temple courtyard.
    DAISHI_HERO_IDS = {90, 3696, 4274, 484, 503, 99}
    daishi_suppressed = []
    for b in enriched_buildings:
        if b["id"] not in DAISHI_HERO_IDS and -696.0 <= b["cx"] <= -628.0 and 542.0 <= b["cz"] <= 624.0:
            suppressed_bldg_ids.add(b["id"])
            daishi_suppressed.append(b["id"])
    print(f"  Suppressed {len(daishi_suppressed)} non-hero buildings inside Daishi central courtyard: {sorted(daishi_suppressed)}")

    # Apply all photo_spec_*.json building overrides (authoritative over OSM & coarse POI guesses)
    photo_applied_count = 0
    for idx, b in enumerate(enriched_buildings):
        ov = photo_overrides.get(b["id"])
        if not ov or b["id"] in suppressed_bldg_ids:
            continue
        bm = bldg_meta[idx]
        obb_W = bm["obb"][2]
        if "name" in ov:
            b["name"] = ov["name"]
        if "levels" in ov:
            b["levels"] = int(ov["levels"])
        if "h" in ov:
            b["h"] = round(float(ov["h"]), 2)
        elif "levels" in ov:
            b["h"] = round(int(ov["levels"]) * 3.45, 2)
        if "wallHex" in ov:
            b["wallHex"] = ov["wallHex"]
        if "roofHex" in ov:
            b["roofHex"] = ov["roofHex"]
        if "accentHex" in ov:
            b["accentHex"] = ov["accentHex"]
        if "roof" in ov:
            b["roof"] = ov["roof"]
            if b["roof"] == "flat":
                b["roofH"] = 0.0
                b["eave"] = 0.0
            elif b["roof"] == "canopy":
                b["roofH"] = 0.22
                b["eave"] = 0.22
            elif b["roof"] == "shed":
                b["roofH"] = round(min(0.95, max(0.38, obb_W * 0.12)), 2)
                b["eave"] = 0.28
            elif b["roof"] == "temple":
                b["roofH"] = round(min(3.5, max(2.1, obb_W * 0.28)), 2)
                b["eave"] = 0.95
            else:
                b["roofH"] = round(min(2.8, max(1.3, obb_W * 0.23)), 2)
                b["eave"] = round(0.48 + b["seed"] * 0.16, 2)
        photo_applied_count += 1
    print(f"  Applied {photo_applied_count} authoritative photo_spec overrides to enriched buildings")

    # Apply authoritative post-photo_spec overrides from loc_fix_01..12 (#222, #228, #229, #240)
    loc_ov_applied = 0
    for idx, b in enumerate(enriched_buildings):
        lov = LOC_FIX_BLDG_OVERRIDES.get(b["id"])
        if not lov or b["id"] in suppressed_bldg_ids:
            continue
        bm = bldg_meta[idx]
        obb_W = bm["obb"][2]
        for k in ("name", "levels", "h", "style", "wallHex", "roofHex", "accentHex", "roofYaw", "roofH", "archId"):
            if k in lov:
                b[k] = lov[k]
        if "roof" in lov:
            b["roof"] = lov["roof"]
            if b["roof"] == "flat":
                b["roofH"] = 0.0
                b["eave"] = 0.0
            elif b["roof"] == "canopy":
                b["roofH"] = 0.22
                b["eave"] = 0.22
            elif b["roof"] == "shed":
                b["roofH"] = float(lov.get("roofH", round(min(0.95, max(0.38, obb_W * 0.12)), 2)))
                b["eave"] = 0.28
            elif b["roof"] == "temple":
                b["roofH"] = float(lov.get("roofH", round(min(3.5, max(2.1, obb_W * 0.28)), 2)))
                b["eave"] = 0.95
            else:
                b["roofH"] = float(lov.get("roofH", round(min(2.8, max(1.3, obb_W * 0.23)), 2)))
                b["eave"] = round(0.48 + b["seed"] * 0.16, 2)
        if "roofH" in lov:
            b["roofH"] = round(float(lov["roofH"]), 2)
        if "h" in lov:
            b["h"] = round(float(lov["h"]), 2)
        if "levels" in lov:
            b["levels"] = int(lov["levels"])
        loc_ov_applied += 1
    print(f"  Applied {loc_ov_applied} authoritative loc_fix_01..12 building overrides")

    # Synthesize missing OSM/GSI buildings with explicit IDs >= 9001 (zero shifting of existing IDs)
    existing_ids = {b["id"] for b in enriched_buildings}
    synth_added = 0
    for sb in SYNTHETIC_BUILDINGS:
        sid = int(sb["id"])
        if sid in existing_ids:
            continue
        ring = [(float(p[0]), float(p[1])) for p in sb["pts"]]
        area, cx, cz = poly_area_and_centroid(ring)
        obb = compute_obb(ring)
        roof_yaw, obb_L, obb_W = obb[0], obb[1], obb[2]
        near_d, near_rn, near_qx, near_qz = 999.0, "", cx, cz
        for ax, az, bx, bz, rw, rnm in wide_road_segs:
            d, qx, qz = dist_point_to_seg(cx, cz, ax, az, bx, bz)
            ed = max(0.0, d - rw * 0.5)
            if ed < near_d:
                near_d, near_rn, near_qx, near_qz = ed, rnm, qx, qz
        if near_d >= 999.0:
            for ax, az, bx, bz, rw, rnm, _rcat in all_road_segs:
                d, qx, qz = dist_point_to_seg(cx, cz, ax, az, bx, bz)
                ed = max(0.0, d - rw * 0.5)
                if ed < near_d:
                    near_d, near_rn, near_qx, near_qz = ed, rnm, qx, qz
        h_seed = abs(math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1.0
        roof = sb.get("roof", "flat")
        roof_h = 0.0 if roof == "flat" else round(min(2.8, max(1.3, obb_W * 0.23)), 2)
        eave = 0.0 if roof == "flat" else 0.48
        enriched_buildings.append({
            "id": sid,
            "name": sb["name"],
            "cx": round(cx, 2),
            "cz": round(cz, 2),
            "y": round(sample_y(cx, cz), 2),
            "h": round(float(sb["h"]), 2),
            "levels": int(sb["levels"]),
            "style": sb.get("style", "commercial"),
            "roof": roof,
            "roofYaw": round(roof_yaw, 4),
            "roofH": roof_h,
            "eave": eave,
            "roofHex": sb.get("roofHex", "#62686e"),
            "wallHex": sb.get("wallHex", "#ded9ce"),
            "roofVar": 0.12,
            "ao": 0.78,
            "seed": round(h_seed, 4),
            "pts": [[round(p[0], 2), round(p[1], 2)] for p in ring],
            "archId": int(sb.get("archId", 6)),
        })
        bldg_meta.append({
            "area": area,
            "min_road_d": near_d,
            "near_road_name": near_rn,
            "near_qx": near_qx,
            "near_qz": near_qz,
            "zone": "ekimae",
            "obb": obb,
            "ring": ring,
            "vt_code": 3102,
            "ortho_hex": sb.get("roofHex", "#62686e"),
            "roof_var": 0.12,
            "ortho_lum": 110.0,
            "ortho_sat": 0.06,
            "btag": sb.get("style", "commercial"),
            "amenity": "",
            "shop": "",
            "tourism": "",
            "synth_front_dir": sb.get("frontEdgeDir"),
            "synth_arch_id": sb.get("archId"),
        })
        synth_added += 1
    if synth_added:
        print(f"  Synthesized {synth_added} missing OSM/GSI buildings: {[s['id'] for s in SYNTHETIC_BUILDINGS]}")

    # Re-index enriched buildings spatially for fast POI snapping (skipping suppressed polygons)
    eb_grid = defaultdict(list)
    id_to_idx: dict[int, int] = {}
    for idx, b in enumerate(enriched_buildings):
        if b["id"] in suppressed_bldg_ids:
            continue
        id_to_idx[b["id"]] = idx
        eb_grid[(int(b["cx"] // 32), int(b["cz"] // 32))].append(idx)

    print("[5/6] Deduplicating & snapping verified Sano POIs onto building facades...")
    merged_pois = load_and_merge_verified_pois(x_min, x_max, z_min, z_max)

    # Inject verified missing POIs from loc_fix_04 & loc_fix_08 (#222, #240)
    existing_poi_ids = {p["id"] for p in merged_pois}
    extra_pois_added = 0
    for ep in LOC_FIX_EXTRA_POIS:
        if ep["id"] in existing_poi_ids:
            continue
        t_idx = id_to_idx.get(ep["bldgId"])
        if t_idx is None:
            continue
        tb = enriched_buildings[t_idx]
        lat_e, lon_e = xz_to_latlon(tb["cx"], tb["cz"])
        merged_pois.append({
            "id": ep["id"],
            "name": ep["name"],
            "address": ep.get("address", ""),
            "category": ep.get("category", "retail_bank"),
            "raw_category": ep.get("category", "retail_bank"),
            "x": tb["cx"],
            "z": tb["cz"],
            "lat": lat_e,
            "lon": lon_e,
            "levels": tb["levels"],
            "height_m": tb["h"],
            "roof_shape": tb["roof"],
            "roof_raw": tb["roof"],
            "roof_hex": tb["roofHex"],
            "wall_hex": tb["wallHex"],
            "sign_style": "fascia",
            "sign_bg_hex": ep.get("sign_bg_hex", "#1f3c68"),
            "sign_fg_hex": ep.get("sign_fg_hex", "#fff9ee"),
            "sign_text": ep["name"][:20],
            "sign_sub": "",
            "storefront_type": "modern_shop",
            "promo_desc": f"佐野市の実在施設「{ep['name']}」（現地写真監査追加）。",
            "secondary_sign": "",
            "src": "reiheishi",
            "match_key": _clean_poi_match_name(ep["name"]),
            "is_park_or_monument": False,
            "is_custom_hero_struct": False,
            "forced_bldg_id": ep["bldgId"],
        })
        existing_poi_ids.add(ep["id"])
        extra_pois_added += 1
    if extra_pois_added:
        print(f"  Added {extra_pois_added} verified missing POIs from loc_fix_04/08")

    sano_pois_out = []
    poi_override_owner = {}  # b_idx -> (dist, src_prio, poi_id)
    poi_signboard_anchors = []
    matched_bldg_ids_for_signs = set()

    for poi in merged_pois:
        px, pz = poi["x"], poi["z"]
        gx, gz = int(px // 32), int(pz // 32)
        src_prio = {"ekimae": 0, "reiheishi": 1, "daishi_castle": 2, "osm_extra": 3}.get(poi["src"], 3)

        # Force-snap photo-verified displaced POIs (or detach open parks/monuments)
        forced_bid = poi.get("forced_bldg_id") if poi.get("forced_bldg_id") is not None else POI_FORCED_BLDG_ID.get(poi["id"])
        forced_idx = id_to_idx.get(forced_bid) if forced_bid is not None else None
        best_idx = None
        best_score = 1e9
        best_inside = False
        if poi["id"] in POI_DETACH_BLDG_IDS:
            best_idx = None
        elif forced_idx is not None:
            best_idx = forced_idx
            best_inside = True
            px = enriched_buildings[best_idx]["cx"]
            pz = enriched_buildings[best_idx]["cz"]
            poi["x"], poi["z"] = px, pz
        else:
            # Find best matching building within 32m
            for dx in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    for b_idx in eb_grid.get((gx + dx, gz + dz), []):
                        b = enriched_buildings[b_idx]
                        ring = bldg_meta[b_idx]["ring"]
                        inside = point_in_poly(px, pz, ring)
                        d = 0.0 if inside else math.hypot(b["cx"] - px, b["cz"] - pz)
                        if not inside and d > 32.0:
                            continue
                        # Avoid grabbing tiny canopies (<20m2) for real shops/buildings
                        bm_area = bldg_meta[b_idx]["area"]
                        pen = 0.0
                        if b["style"] == "canopy" and not poi["is_park_or_monument"]:
                            pen += 18.0
                        if bm_area < 20.0 and not poi["is_park_or_monument"]:
                            pen += 14.0
                        if b.get("hero") and not poi["is_custom_hero_struct"] and poi["id"] not in ("ekimae_sano_city_hall", "sano_city_hall", "araiya_honcho"):
                            pen += 22.0
                        sc = d + pen
                        if sc < best_score:
                            best_score = sc
                            best_idx = b_idx
                            best_inside = inside

        # Nearest road point: strongly prioritize wide/named main corridors within 38m
        # (3.5x priority bonus) so Ekimae-dori / Reiheishi Kaido shops face the main avenue
        # instead of narrow side alleys.
        MAIN_CORRIDORS = ("駅前通り", "例幣使街道", "殿町通り", "大師通り", "昭和通り")
        near_rqx, near_rqz = px, pz + 6.0
        near_rnm = ""
        best_main_sc = 1e9
        best_main = None
        best_any_sc = 1e9
        best_any = None
        search_cx, search_cz = (enriched_buildings[best_idx]["cx"], enriched_buildings[best_idx]["cz"]) if best_idx is not None else (px, pz)
        for ax, az, bx, bz, rw, rnm, rcat in all_road_segs:
            if abs(search_cx - 0.5 * (ax + bx)) > 65 or abs(search_cz - 0.5 * (az + bz)) > 65:
                continue
            d, qx, qz = dist_point_to_seg(search_cx, search_cz, ax, az, bx, bz)
            edge_d = max(0.0, d - rw * 0.5)
            is_named_main = any(k in rnm for k in MAIN_CORRIDORS)
            is_main = (rw >= 9.0) or (is_named_main and rw >= 7.5)
            is_pref = any(k in rcat for k in ("都道府県道", "国道", "主要地方道"))

            sc_any = edge_d - min(rw, 16.0) * 0.25
            if sc_any < best_any_sc:
                best_any_sc = sc_any
                best_any = (qx, qz, rnm)

            if is_main and d <= 38.0:
                # 3.5x priority bonus for main corridors; favor prefectural arterials (e.g. N-S Ekimae-dori)
                # and named boulevards over unnamed municipal cross-streets at corner lots.
                sc_main = (edge_d / 3.5) - (3.8 if is_pref else 0.0) - (1.0 if is_named_main else 0.0) - min(rw, 20.0) * 0.06
                if sc_main < best_main_sc:
                    best_main_sc = sc_main
                    best_main = (qx, qz, rnm)

        if best_main is not None:
            near_rqx, near_rqz, near_rnm = best_main
        elif best_any is not None:
            near_rqx, near_rqz, near_rnm = best_any

        bldg_id = None
        wx, wz = px, pz
        nx, nz = 0.0, 1.0
        wall_span = 6.0
        b_h = float(poi["height_m"] or ((poi["levels"] or 2) * 3.45))
        b_levels = int(poi["levels"] or 2)
        b_roof = poi["roof_shape"] or "flat"
        b_rhex = poi["roof_hex"] or "#6e7276"
        b_whex = poi["wall_hex"] or "#ded9ce"

        if best_idx is not None:
            b = enriched_buildings[best_idx]
            bm = bldg_meta[best_idx]
            bldg_id = b["id"]
            photo_ov = photo_overrides.get(bldg_id, {})

            # Apply building override from verified POI (only if close <= 18m or inside, and not a park/monument)
            can_override = (
                not poi["is_park_or_monument"]
                and (best_inside or math.hypot(b["cx"] - px, b["cz"] - pz) <= 18.0)
                and (not poi["is_custom_hero_struct"] or b.get("hero"))
            )
            if can_override:
                prev_own = poi_override_owner.get(best_idx)
                own_key = (0 if forced_bid is not None else (0 if best_inside else 1), src_prio, math.hypot(b["cx"] - px, b["cz"] - pz))
                loc_ov = LOC_FIX_BLDG_OVERRIDES.get(b["id"], {})
                if prev_own is None or own_key < prev_own[0]:
                    poi_override_owner[best_idx] = (own_key, poi["id"])
                    if "name" not in photo_ov and "name" not in loc_ov:
                        b["name"] = poi["name"]
                    b["poiId"] = poi["id"]
                    if "levels" not in photo_ov and "levels" not in loc_ov and poi["levels"] is not None and poi["levels"] >= 1:
                        b["levels"] = int(poi["levels"])
                    if "h" not in photo_ov and "h" not in loc_ov:
                        if poi["height_m"] is not None and poi["height_m"] >= 2.5:
                            b["h"] = round(float(poi["height_m"]), 2)
                        elif "levels" not in photo_ov and "levels" not in loc_ov and poi["levels"] is not None and poi["levels"] >= 1:
                            mult = 3.55 if poi["category"] in ("civic_hotel", "retail_bank") else 3.40
                            b["h"] = round(float(poi["levels"]) * mult, 2)
                    if "roof" not in photo_ov and "roof" not in loc_ov and poi["roof_shape"] and not b.get("hero"):
                        b["roof"] = poi["roof_shape"]
                        obb_W = bm["obb"][2]
                        if b["roof"] == "flat":
                            b["roofH"] = 0.0
                            b["eave"] = 0.0
                        elif b["roof"] == "temple":
                            b["roofH"] = round(min(3.5, max(2.1, obb_W * 0.28)), 2)
                            b["eave"] = 0.95
                        elif b["roof"] == "shed":
                            b["roofH"] = round(min(0.95, max(0.38, obb_W * 0.12)), 2)
                            b["eave"] = 0.28
                        else:
                            b["roofH"] = round(min(2.8, max(1.3, obb_W * 0.23)), 2)
                            b["eave"] = 0.48
                    if "roofHex" not in photo_ov and "roofHex" not in loc_ov and poi["roof_hex"]:
                        b["roofHex"] = poi["roof_hex"]
                    if "wallHex" not in photo_ov and "wallHex" not in loc_ov and poi["wall_hex"]:
                        b["wallHex"] = poi["wall_hex"]
                    # Update style if POI gives stronger semantic hint
                    if not b.get("hero") and "style" not in loc_ov and b["style"] in ("residential", "canopy"):
                        if poi["category"] in ("ramen", "imofry", "sweets", "cafe_food"):
                            b["style"] = "shophouse"
                        elif poi["category"] == "retail_bank":
                            b["style"] = "office" if ("銀行" in poi["name"] or "信用金庫" in poi["name"]) else "commercial"
                        elif poi["category"] == "civic_hotel":
                            b["style"] = "hotel" if "ホテル" in poi["name"] else "office"

            # Anchor street-facing facade wall (penalizing narrow side/back alleys within 6.0m)
            wall = find_street_facing_wall(
                b["cx"], b["cz"], bm["ring"], near_rqx, near_rqz,
                self_bldg_id=b["id"], bldg_grid=eb_grid, all_buildings=enriched_buildings,
            )
            if wall is not None:
                mx, mz, wnx, wnz, wlen = wall
                wx, wz = mx, mz
                nx, nz = wnx, wnz
                wall_span = wlen
            else:
                vx, vz = near_rqx - b["cx"], near_rqz - b["cz"]
                vl = math.hypot(vx, vz) + 1e-6
                nx, nz = vx / vl, vz / vl
                wx, wz = b["cx"] + nx * 3.0, b["cz"] + nz * 3.0
                wall_span = 6.0

            b_h = b["h"]
            b_levels = b["levels"]
            b_roof = b["roof"]
            b_rhex = b["roofHex"]
            b_whex = b["wallHex"]
        else:
            vx, vz = near_rqx - px, near_rqz - pz
            vl = math.hypot(vx, vz) + 1e-6
            nx, nz = vx / vl, vz / vl
            wx, wz = px, pz

        # Apply exact post-snap patches from loc_fix_01..12 before sign/nearest-road validation
        ppatch = LOC_FIX_POI_PATCHES.get(poi["id"])
        if ppatch:
            if ppatch.get("snap_to_bldg_centroid") and best_idx is not None:
                b = enriched_buildings[best_idx]
                px, pz = b["cx"], b["cz"]
            if "bldgId" in ppatch:
                bldg_id = ppatch["bldgId"]
                if bldg_id is None:
                    best_idx = None
                elif bldg_id in id_to_idx:
                    best_idx = id_to_idx[bldg_id]
                    b = enriched_buildings[best_idx]
                    px, pz = b["cx"], b["cz"]
            if "x" in ppatch:
                px = float(ppatch["x"])
            if "z" in ppatch:
                pz = float(ppatch["z"])
            if "wx" in ppatch:
                wx = float(ppatch["wx"])
            if "wz" in ppatch:
                wz = float(ppatch["wz"])
            if "nx" in ppatch:
                nx = float(ppatch["nx"])
            if "nz" in ppatch:
                nz = float(ppatch["nz"])
            for pk in ("name", "address", "levels", "roof_shape", "roof_hex", "wall_hex", "sign_bg_hex", "sign_fg_hex", "promo_desc"):
                if pk in ppatch:
                    poi[pk] = ppatch[pk]
            if "levels" in ppatch:
                b_levels = int(ppatch["levels"])
            if "roof_shape" in ppatch:
                b_roof = ppatch["roof_shape"]
            if "roof_hex" in ppatch:
                b_rhex = ppatch["roof_hex"]
            if "wall_hex" in ppatch:
                b_whex = ppatch["wall_hex"]

        # Ensure sign normal (nx, nz) does not face away from the actual nearest road (eliminates poi_sign_facing_away)
        nr_d, nr_qx, nr_qz = 1e9, wx, wz
        for ax, az, bx, bz, _rw, _rnm, _rcat in all_road_segs:
            if abs(wx - 0.5 * (ax + bx)) > 70 or abs(wz - 0.5 * (az + bz)) > 70:
                continue
            d_s, qx_s, qz_s = dist_point_to_seg(wx, wz, ax, az, bx, bz)
            if d_s < nr_d:
                nr_d, nr_qx, nr_qz = d_s, qx_s, qz_s
        if nr_d < 60.0:
            vx_n, vz_n = nr_qx - wx, nr_qz - wz
            vl_n = math.hypot(vx_n, vz_n)
            if vl_n > 1e-3:
                n_len = math.hypot(nx, nz) or 1.0
                dot_n = (nx / n_len) * (vx_n / vl_n) + (nz / n_len) * (vz_n / vl_n)
                if dot_n < -0.15:
                    if best_idx is not None:
                        b = enriched_buildings[best_idx]
                        bm = bldg_meta[best_idx]
                        wall2 = find_street_facing_wall(
                            b["cx"], b["cz"], bm["ring"], nr_qx, nr_qz,
                            self_bldg_id=b["id"], bldg_grid=eb_grid, all_buildings=enriched_buildings,
                        )
                        if wall2 is not None:
                            w2x, w2z, w2nx, w2nz, w2span = wall2
                            d2, q2x, q2z = 1e9, w2x, w2z
                            for ax, az, bx, bz, _rw, _rnm, _rcat in all_road_segs:
                                if abs(w2x - 0.5 * (ax + bx)) > 70 or abs(w2z - 0.5 * (az + bz)) > 70:
                                    continue
                                d_t, qx_t, qz_t = dist_point_to_seg(w2x, w2z, ax, az, bx, bz)
                                if d_t < d2:
                                    d2, q2x, q2z = d_t, qx_t, qz_t
                            vx2, vz2 = q2x - w2x, q2z - w2z
                            vl2 = math.hypot(vx2, vz2)
                            dot2 = ((w2nx * vx2 + w2nz * vz2) / vl2) if vl2 > 1e-3 else 1.0
                            if dot2 >= -0.15:
                                wx, wz, nx, nz, wall_span = w2x, w2z, w2nx, w2nz, w2span
                            else:
                                # Fall back to nearest-road direction from the building's road-facing side
                                nx, nz = vx_n / vl_n, vz_n / vl_n
                                wx, wz = b["cx"] + nx * 3.0, b["cz"] + nz * 3.0
                        else:
                            nx, nz = vx_n / vl_n, vz_n / vl_n
                            wx, wz = b["cx"] + nx * 3.0, b["cz"] + nz * 3.0
                    else:
                        nx, nz = vx_n / vl_n, vz_n / vl_n

        ground_y = round(sample_y(wx, wz), 2)
        sign_style, attach = build_poi_attachments(poi, b_h, wall_span)

        poi_entry = {
            "id": poi["id"],
            "name": poi["name"],
            "address": poi["address"],
            "category": poi["category"],
            "x": round(px, 2),
            "y": ground_y,
            "z": round(pz, 2),
            "wx": round(wx, 2),
            "wz": round(wz, 2),
            "nx": round(nx, 3),
            "nz": round(nz, 3),
            "wallSpan": round(wall_span, 2),
            "bldgId": bldg_id,
            "levels": b_levels,
            "roof_shape": b_roof,
            "roof_hex": b_rhex,
            "wall_hex": b_whex,
            "sign_style": sign_style,
            "sign_bg_hex": poi["sign_bg_hex"],
            "sign_fg_hex": poi["sign_fg_hex"],
            "sign_text": poi["sign_text"],
            "sign_sub": poi["sign_sub"],
            "storefront_type": poi["storefront_type"],
            "promo_desc": poi["promo_desc"],
            "attach": attach,
        }
        sano_pois_out.append(poi_entry)

        # Push real verified storefront signs FIRST into chunk signs[]
        if bldg_id is not None and attach.get("fascia"):
            matched_bldg_ids_for_signs.add(bldg_id)
            zone = bldg_meta[best_idx]["zone"]
            poi_signboard_anchors.append({
                "poiId": poi["id"],
                "x": round(wx + nx * 0.16, 2),
                "y": round(ground_y + attach["fascia"]["yOff"], 2),
                "z": round(wz + nz * 0.16, 2),
                "nx": round(nx, 3),
                "nz": round(nz, 3),
                "w": round(attach["fascia"]["w"], 2),
                "bh": round(b_h, 2),
                "zone": zone,
                "category": poi["category"],
                "sign_style": sign_style,
                "sign_text": poi["sign_text"],
                "sign_sub": poi["sign_sub"],
                "bgHex": poi["sign_bg_hex"],
                "fgHex": poi["sign_fg_hex"],
                "seed": enriched_buildings[best_idx]["seed"],
            })

    # Assign archId (0..11) and frontEdge on every building, enforce style/roof consistency,
    # and filter out suppressed duplicate/shard polygons WITHOUT shifting surviving b["id"] values!
    arch_dist = defaultdict(int)
    active_buildings = []
    active_bldg_meta = []
    suppressed_dropped = []
    for b_idx, b in enumerate(enriched_buildings):
        bm = bldg_meta[b_idx]
        if b["id"] in suppressed_bldg_ids:
            suppressed_dropped.append(b["id"])
            continue
        ov = photo_overrides.get(b["id"])
        obb_L, obb_W = bm["obb"][1], bm["obb"][2]
        arch_id = assign_arch_id(
            b_id=b["id"],
            style=b["style"],
            roof=b["roof"],
            levels=b["levels"],
            area=bm["area"],
            obb_L=obb_L,
            obb_W=obb_W,
            vt_code=bm["vt_code"],
            ortho_hex=bm["ortho_hex"],
            roof_var=bm["roof_var"],
            ortho_lum=bm["ortho_lum"],
            ortho_sat=bm["ortho_sat"],
            min_road_d=bm["min_road_d"],
            near_road_name=bm["near_road_name"],
            zone=bm["zone"],
            name=b.get("name", ""),
            btag=bm["btag"],
            amenity=bm["amenity"],
            shop=bm["shop"],
            tourism=bm["tourism"],
            poi_id=b.get("poiId", ""),
            h_seed=b["seed"],
            photo_ov=ov,
        )
        if bm.get("synth_arch_id") is not None:
            arch_id = int(bm["synth_arch_id"])
        elif b["id"] in LOC_FIX_BLDG_OVERRIDES and "archId" in LOC_FIX_BLDG_OVERRIDES[b["id"]]:
            arch_id = int(LOC_FIX_BLDG_OVERRIDES[b["id"]]["archId"])
        front_edge = compute_front_edge_idx(
            b["pts"], bm["near_qx"], bm["near_qz"],
            front_edge_dir=bm.get("synth_front_dir") or (ov.get("frontEdgeDir") if ov else None),
        )
        if b["id"] in LOC_FIX_FRONT_EDGE_OVERRIDES:
            fe_ov = int(LOC_FIX_FRONT_EDGE_OVERRIDES[b["id"]])
            if 0 <= fe_ov < len(b["pts"]):
                front_edge = fe_ov
        b["archId"] = int(arch_id)
        b["frontEdge"] = int(front_edge)
        arch_dist[arch_id] += 1

        # Step D consistency (never overwrite explicit photo_spec / loc_fix roof/style or hero flags)
        loc_ov_d = LOC_FIX_BLDG_OVERRIDES.get(b["id"], {})
        if not b.get("hero") and "style" not in loc_ov_d and bm.get("synth_arch_id") is None:
            if arch_id in (0, 1, 9, 11) and b["style"] != "canopy":
                b["style"] = "residential"
            elif arch_id == 10:
                b["style"] = "temple"
            elif arch_id == 4 and (not ov or "roof" not in ov) and "roof" not in loc_ov_d:
                b["roof"] = "gabled"
                b["roofH"] = round(min(2.8, max(1.3, obb_W * 0.23)), 2)
                b["eave"] = max(0.65, b["eave"])
            elif arch_id in (5, 6, 7, 11) and (not ov or "roof" not in ov) and "roof" not in loc_ov_d and (b["levels"] >= 3 or b["roof"] == "flat"):
                b["roof"] = "flat"
                b["roofH"] = 0.0
                b["eave"] = 0.0
            elif arch_id == 3 and (not ov or "roof" not in ov) and "roof" not in loc_ov_d and b["roof"] == "flat":
                b["roof"] = "gabled"
                b["roofH"] = round(min(2.4, max(1.1, obb_W * 0.20)), 2)
                b["eave"] = max(0.42, b["eave"])

        # Force peripheral non-hero buildings on 佐野厄除け大師 outer rim (x in [-712, -622], z in [526, 638])
        # to cohesive temple_shrine_hall styling (white 漆喰 #eeece6, dark いぶし瓦 #32363c, hipped roof)
        if b["id"] not in DAISHI_HERO_IDS and -712.0 <= b["cx"] <= -622.0 and 526.0 <= b["cz"] <= 638.0:
            if arch_id != 10:
                arch_dist[arch_id] -= 1
                arch_dist[10] += 1
            arch_id = 10
            b["archId"] = 10
            b["style"] = "temple"
            b["roof"] = "hipped"
            b["wallHex"] = "#eeece6"
            b["roofHex"] = "#32363c"
            b["roofH"] = round(min(2.8, max(1.3, obb_W * 0.23)), 2)
            b["eave"] = max(0.70, b["eave"])

        active_buildings.append(b)
        active_bldg_meta.append(bm)

    enriched_buildings = active_buildings
    bldg_meta = active_bldg_meta
    print(f"  Suppressed {len(suppressed_dropped)} duplicate/shard polygons: {sorted(suppressed_dropped)}")
    print(f"  Archetype distribution (N={len(enriched_buildings)}): { {k: arch_dist[k] for k in sorted(arch_dist)} }")

    # Rebuild spatial index over surviving active buildings only
    eb_grid = defaultdict(list)
    for idx, b in enumerate(enriched_buildings):
        eb_grid[(int(b["cx"] // 32), int(b["cz"] // 32))].append(idx)

    # Recompute hero landmarks metadata and rooftop mechanicals AFTER POI & photo overrides
    for b_idx, b in enumerate(enriched_buildings):
        bm = bldg_meta[b_idx]
        if b.get("hero"):
            landmarks_meta.append({
                "hero": b["hero"],
                "name": b.get("name", b["hero"]),
                "cx": b["cx"],
                "cz": b["cz"],
                "y": b["y"],
                "h": b["h"],
                "area": round(bm["area"], 1),
            })
        rt = build_rt_props(
            b["id"], bm["area"], b["levels"], b["roof"], b["style"],
            b["seed"], b["cx"], b["cz"], bm["ring"], bm["obb"],
        )
        if rt:
            b["rtProps"] = rt

    # Fill remaining corridor signboards up to 320 total, prioritized by proximity to hero corridors
    SIGN_CAP = 320
    signboard_anchors = list(poi_signboard_anchors)
    corridor_candidates = []
    for idx, b in enumerate(enriched_buildings):
        if b["id"] in matched_bldg_ids_for_signs or b.get("hero"):
            continue
        bm = bldg_meta[idx]
        if b["style"] not in ("commercial", "shophouse", "cultural_retail", "hotel", "office"):
            continue
        if bm["min_road_d"] >= 14.0:
            continue
        cx, cz = b["cx"], b["cz"]
        # Distance to hero corridors (Ekimae-dori, Reiheishi Kaido, Daishi-dori)
        d_ekimae, _, _ = dist_point_to_seg(cx, cz, -5.0, -5.0, -28.0, 320.0)
        d_reiheishi, _, _ = dist_point_to_seg(cx, cz, 120.0, 315.0, -640.0, 295.0)
        d_daishi, _, _ = dist_point_to_seg(cx, cz, -575.0, 480.0, -640.0, 610.0)
        d_tonomachi, _, _ = dist_point_to_seg(cx, cz, -20.0, 175.0, -390.0, 160.0)
        prio = min(d_ekimae, d_reiheishi, d_daishi, d_tonomachi) + bm["min_road_d"] * 0.5
        corridor_candidates.append((prio, idx))

    corridor_candidates.sort(key=lambda item: item[0])
    for _, idx in corridor_candidates:
        if len(signboard_anchors) >= SIGN_CAP:
            break
        b = enriched_buildings[idx]
        bm = bldg_meta[idx]
        wall = find_street_facing_wall(
            b["cx"], b["cz"], bm["ring"], bm["near_qx"], bm["near_qz"], min_wall_len=3.6,
            self_bldg_id=b["id"], bldg_grid=eb_grid, all_buildings=enriched_buildings,
        )
        if wall is None:
            continue
        mx, mz, nx, nz, wlen = wall
        signboard_anchors.append({
            "x": round(mx + nx * 0.16, 2),
            "y": round(b["y"] + min(3.4, b["h"] * 0.52), 2),
            "z": round(mz + nz * 0.16, 2),
            "nx": round(nx, 3),
            "nz": round(nz, 3),
            "w": round(min(wlen * 0.72, 5.4), 2),
            "bh": round(b["h"], 2),
            "zone": bm["zone"],
            "seed": b["seed"],
        })

    # Safe spawn helper (accelerated with eb_grid spatial index)
    def is_clear(px: float, pz: float, min_dist: float = 1.6) -> bool:
        gx, gz = int(px // 32), int(pz // 32)
        for dx in (-2, -1, 0, 1, 2):
            for dz in (-2, -1, 0, 1, 2):
                for bi in eb_grid.get((gx + dx, gz + dz), []):
                    b = enriched_buildings[bi]
                    if abs(b["cx"] - px) > 45 or abs(b["cz"] - pz) > 45:
                        continue
                    pts = b["pts"]
                    if point_in_poly(px, pz, pts):
                        return False
                    for i in range(len(pts)):
                        p0 = pts[i]
                        p1 = pts[(i + 1) % len(pts)]
                        d, _, _ = dist_point_to_seg(px, pz, p0[0], p0[1], p1[0], p1[1])
                        if d < min_dist:
                            return False
        return True

    def is_los_clear(x0: float, z0: float, x1: float, z1: float, skip_bldg_id: int | None = None) -> bool:
        dist = math.hypot(x1 - x0, z1 - z0)
        if dist < 1e-4:
            return True
        steps = max(4, int(dist / 0.45))
        mx, mz = 0.5 * (x0 + x1), 0.5 * (z0 + z1)
        rad = max(2, int((dist * 0.5) // 32) + 2)
        gx, gz = int(mx // 32), int(mz // 32)
        nearby = []
        for dx in range(-rad, rad + 1):
            for dz in range(-rad, rad + 1):
                for bi in eb_grid.get((gx + dx, gz + dz), []):
                    b = enriched_buildings[bi]
                    if skip_bldg_id is not None and b["id"] == skip_bldg_id:
                        continue
                    nearby.append(b)
        if not nearby:
            return True
        for s in range(1, steps):
            t = s / steps
            px = x0 + (x1 - x0) * t
            pz = z0 + (z1 - z0) * t
            for b in nearby:
                if abs(b["cx"] - px) > 45 or abs(b["cz"] - pz) > 45:
                    continue
                if point_in_poly(px, pz, b["pts"]):
                    return False
        return True

    GRAND_LANDMARK_KEYWORDS = (
        "山門", "本堂", "鐘楼堂", "東照宮", "佐野市観光物産会館", "佐野市役所",
        "さのまるの家", "佐野未来館", "NTT", "ぱるぽーと", "城山記念館", "佐野教会",
    )
    GRAND_LANDMARK_IDS = {
        "ekimae_sano_station", "sano_station_north_bridge", "ekimae_palport",
        "ekimae_sano_city_hall", "sano_city_hall", "ekimae_sano_miraikan",
        "ekimae_ntt_sano_bldg", "sano_bussan_kaikan", "shiroyama_kinennkan",
        "sano_church", "daishi_sanmon", "daishi_hondo", "daishi_bell_tower",
        "daishi_toshogu_karamon", "daishi_reimeiden",
    }

    def compute_poi_warp(p: dict) -> tuple[float, float, float, float, str]:
        pid = p.get("id", "")
        nm = p.get("name", "")
        cat = p.get("category", "")
        lv = int(p.get("levels") or 2)
        is_grand = (
            pid in GRAND_LANDMARK_IDS
            or any(k in nm for k in GRAND_LANDMARK_KEYWORDS)
            or lv >= 4
            or cat == "temple_heritage"
        )
        target_dist = 14.5 if is_grand else 9.5
        warp_pitch = 0.09 if is_grand else 0.05

        wx_p, wz_p = float(p["wx"]), float(p["wz"])
        nx_p, nz_p = float(p["nx"]), float(p["nz"])
        nl = math.hypot(nx_p, nz_p)
        if nl > 1e-4:
            nx_p /= nl
            nz_p /= nl
        else:
            nx_p, nz_p = 0.0, 1.0
        skip_id = p.get("bldgId")
        los_tx = wx_p + nx_p * 0.4
        los_tz = wz_p + nz_p * 0.4

        def valid_warp(cx_w: float, cz_w: float) -> bool:
            return is_clear(cx_w, cz_w, min_dist=0.95) and is_los_clear(cx_w, cz_w, los_tx, los_tz, skip_id)

        # 1. Primary search along outward wall normal & angles [-35..+35 deg]
        dist_candidates = [target_dist, target_dist - 2.0, target_dist + 2.0, 7.5, 6.0]
        angle_degs = [0, 12, -12, 24, -24, 35, -35]
        for d in dist_candidates:
            if d < 3.5:
                continue
            for deg in angle_degs:
                ang = math.radians(deg)
                ca, sa = math.cos(ang), math.sin(ang)
                rx = nx_p * ca - nz_p * sa
                rz = nx_p * sa + nz_p * ca
                cx_w = wx_p + rx * d
                cz_w = wz_p + rz * d
                if valid_warp(cx_w, cz_w):
                    yaw_w = math.atan2(wx_p - cx_w, wz_p - cz_w)
                    return round(cx_w, 2), round(cz_w, 2), round(yaw_w, 4), warp_pitch, "fan"

        # 2. Fallback: nearest road centerline point with unobstructed line-of-sight
        road_cands = []
        for ax, az, bx, bz, rw, rnm, _ in all_road_segs:
            if abs(wx_p - 0.5 * (ax + bx)) > 55 or abs(wz_p - 0.5 * (az + bz)) > 55:
                continue
            seg_len = math.hypot(bx - ax, bz - az)
            n_samples = max(1, int(seg_len / 3.5))
            for k in range(n_samples + 1):
                t = k / n_samples
                rx = ax + (bx - ax) * t
                rz = az + (bz - az) * t
                dist_w = math.hypot(rx - wx_p, rz - wz_p)
                if 3.2 <= dist_w <= 38.0:
                    # Slightly prefer road points on the front side of the wall and close to target_dist
                    dot_front = ((rx - wx_p) * nx_p + (rz - wz_p) * nz_p) / max(dist_w, 1e-4)
                    sc = abs(dist_w - target_dist) + (0.0 if dot_front > 0.1 else 8.0) - min(rw, 16.0) * 0.12
                    road_cands.append((sc, rx, rz))
        road_cands.sort(key=lambda item: item[0])
        for _, rx, rz in road_cands:
            if valid_warp(rx, rz):
                yaw_w = math.atan2(wx_p - rx, wz_p - rz)
                return round(rx, 2), round(rz, 2), round(yaw_w, 4), warp_pitch, "road"

        # 3. Last-resort full 360 radial clear+LOS search
        for d in [4.5, 5.5, 8.5, 11.5, 16.0, 20.0, 25.0, 3.5]:
            for step in range(24):
                ang = (2.0 * math.pi * step) / 24.0
                cx_w = wx_p + math.cos(ang) * d
                cz_w = wz_p + math.sin(ang) * d
                if valid_warp(cx_w, cz_w):
                    yaw_w = math.atan2(wx_p - cx_w, wz_p - cz_w)
                    return round(cx_w, 2), round(cz_w, 2), round(yaw_w, 4), warp_pitch, "radial"

        # Should never reach here unless POI is completely encased
        fallback_x = wx_p + nx_p * target_dist
        fallback_z = wz_p + nz_p * target_dist
        yaw_w = math.atan2(wx_p - fallback_x, wz_p - fallback_z)
        return round(fallback_x, 2), round(fallback_z, 2), round(yaw_w, 4), warp_pitch, "fallback"

    warp_modes = defaultdict(int)
    warp_ok_count = 0
    warp_fail_list = []
    for p in sano_pois_out:
        wx_out, wz_out, yaw_out, pitch_out, wmode = compute_poi_warp(p)
        p["warpX"] = wx_out
        p["warpZ"] = wz_out
        p["warpYaw"] = yaw_out
        p["warpPitch"] = pitch_out
        warp_modes[wmode] += 1
        los_tx = float(p["wx"]) + float(p["nx"]) * 0.4
        los_tz = float(p["wz"]) + float(p["nz"]) * 0.4
        if is_clear(wx_out, wz_out, min_dist=0.95) and is_los_clear(wx_out, wz_out, los_tx, los_tz, p.get("bldgId")):
            warp_ok_count += 1
        else:
            warp_fail_list.append((p["id"], wmode, wx_out, wz_out))
    print(f"  Precomputed POI warps: {warp_ok_count}/{len(sano_pois_out)} clear+LOS ({dict(warp_modes)})")
    if warp_fail_list:
        print(f"  WARNING warp failures: {warp_fail_list[:10]}")

    def ensure_safe_spawn(tx_m: float, tz_m: float) -> tuple[float, float]:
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
            "name": "佐野駅南口広場",
            "subtitle": "橋上駅舎・ぱるぽーと・おしどり噴水と二重リングの駅前広場",
            "x": -8.4,
            "z": 16.6,
            "yaw": 3.1416,  # North toward Oshidori Fountain + Station + Palport; 180° looks South through Double Ring down 駅前通り
        },
        {
            "id": "ekimae_dori",
            "name": "駅前通り（佐野駅入口）",
            "subtitle": "佐野駅南口へ一直線に伸びる2車線のメインストリート",
            "x": -15.5,
            "z": 132.0,
            "yaw": 3.06,
        },
        {
            "id": "city_hall",
            "name": "佐野市役所・高砂町",
            "subtitle": "2015年竣工の7階建て新庁舎と高砂町中央通り",
            "x": -18.0,
            "z": 182.5,
            "yaw": -1.21,
        },
        {
            "id": "yorozucho_tono",
            "name": "万町・殿町通り",
            "subtitle": "看板建築が連なる殿町通りとあいさつ通りの街角",
            "x": -233.5,
            "z": 296.5,
            "yaw": -1.62,
        },
        {
            "id": "ramen_street",
            "name": "本町・日光例幣使街道",
            "subtitle": "新井屋の味噌まんじゅう・佐野信用金庫と伝統的な町家が並ぶ歴史街道",
            "x": -432.0,
            "z": 297.5,
            "yaw": -1.60,
        },
        {
            "id": "yakuyoke_daishi",
            "name": "佐野厄除け大師・観光物産会館",
            "subtitle": "欅造りの山門と金棟の本堂・黄金の鐘楼・観光物産会館",
            "x": -599.5,
            "z": 523.5,
            "yaw": -1.55,
        },
        {
            "id": "shiroyama_park",
            "name": "城山公園（佐野城跡）",
            "subtitle": "駅北口にそびえる標高差約22mの緑豊かな城跡公園",
            "x": -1.5,
            "z": -270.0,
            "yaw": -3.05,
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

    # Compute Ekimae-dori calibrated height stats for reporting & meta.json
    ek_hs = sorted(b["h"] for b in enriched_buildings if -60 <= b["cx"] <= 40 and 0 <= b["cz"] <= 320 and not b.get("hero"))
    ek_stats = {
        "count": len(ek_hs),
        "avg": round(sum(ek_hs) / max(1, len(ek_hs)), 2),
        "p50": round(ek_hs[len(ek_hs) // 2], 2) if ek_hs else 0.0,
        "p90": round(ek_hs[int(len(ek_hs) * 0.9)], 2) if ek_hs else 0.0,
        "max": round(ek_hs[-1], 2) if ek_hs else 0.0,
    }

    print("[6/6] Partitioning into 200m x 200m chunks & writing static JSON bundles...")
    chunks = defaultdict(lambda: {"buildings": [], "roads": [], "signs": [], "parking": []})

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

    for pk in osm_parkings:
        cx_i = int(math.floor(pk["cx"] / CHUNK_SIZE))
        cz_i = int(math.floor(pk["cz"] / CHUNK_SIZE))
        chunks[(cx_i, cz_i)]["parking"].append(pk)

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
            "pCount": len(payload["parking"]),
        })

    with open(os.path.join(OUT_DIR, "chunks_core.json"), "w", encoding="utf-8") as f:
        json.dump(chunks_core, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT_DIR, "chunks_rest.json"), "w", encoding="utf-8") as f:
        json.dump(chunks_rest, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT_DIR, "terrain.json"), "w", encoding="utf-8") as f:
        json.dump(terrain_data, f, ensure_ascii=False, separators=(",", ":"))

    # Write sano_pois.json (version 2)
    with open(os.path.join(OUT_DIR, "sano_pois.json"), "w", encoding="utf-8") as f:
        json.dump({"version": 2, "pois": sano_pois_out}, f, ensure_ascii=False, indent=2)

    # Write minimap.json (including parking polygons & POI pins)
    minimap_buildings = [
        {"pts": b["pts"], "hero": b.get("hero", ""), "style": b["style"]}
        for b in enriched_buildings
        if b.get("hero") or b["style"] in ("civic_modern", "station", "temple", "hotel", "office", "commercial", "cultural_retail")
    ]
    minimap_pois = [
        {"id": p["id"], "name": p["name"], "category": p["category"], "x": p["x"], "z": p["z"]}
        for p in sano_pois_out
    ]
    minimap_data = {
        "bounds": {"xMin": round(x_min, 1), "xMax": round(x_max, 1), "zMin": round(z_min, 1), "zMax": round(z_max, 1)},
        "roads": [{"w": r["width"], "pts": r["pts"], "name": r.get("name", ""), "lanes": r["lanes"]} for r in roads if r["width"] >= 4.0],
        "railways": railways,
        "parks": osm_parks,
        "parking": [{"id": p["id"], "name": p["name"], "surface": p["surface"], "pts": p["pts"]} for p in osm_parkings],
        "pois": minimap_pois,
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

    railway_crossings = load_railway_crossings()
    print(f"  Loaded {len(railway_crossings)} in-bounds railway level crossings (踏切)")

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
            "poiSigns": len(poi_signboard_anchors),
            "pois": len(sano_pois_out),
            "parking": len(osm_parkings),
            "intersections": len(intersections),
            "railwayCrossings": len(railway_crossings),
            "photoOverrides": photo_applied_count,
            "suppressedPolygons": len(suppressed_dropped),
            "chunks": len(chunk_index),
            "ekimaeHeightStats": ek_stats,
            "archetypeCounts": {str(k): arch_dist[k] for k in sorted(arch_dist)},
        },
        "destinations": destinations,
        "intersections": intersections,
        "railwayCrossings": railway_crossings,
        "parks": osm_parks,
        "railways": railways,
        "water": water_areas,
        "landmarks": landmarks_meta,
        "chunks": chunk_index,
        "attribution": "出典：国土地理院 基盤地図情報（ベクトルタイル・標高タイル・写真）・OpenStreetMap contributors",
    }
    with open(os.path.join(OUT_DIR, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    print(
        f"Done! {len(enriched_buildings)} buildings, {len(roads)} roads, "
        f"{len(osm_parkings)} parking lots, {len(sano_pois_out)} verified POIs, "
        f"{len(railway_crossings)} railway crossings, "
        f"{len(signboard_anchors)} signs ({len(poi_signboard_anchors)} verified POI signs), "
        f"{len(chunk_index)} chunks. Ekimae heights: {ek_stats}"
    )

    if args.verify:
        assert len(enriched_buildings) >= 2500, f"Expected >=2500 buildings, got {len(enriched_buildings)}"
        assert len(roads) >= 200, f"Expected >=200 road segments, got {len(roads)}"
        assert len(destinations) == 7, f"Expected 7 fast-travel destinations, got {len(destinations)}"
        assert len(railway_crossings) == 12, f"Expected 12 in-bounds railway crossings, got {len(railway_crossings)}"
        assert len(sano_pois_out) >= 70, f"Expected >=70 verified POIs, got {len(sano_pois_out)}"
        assert len(osm_parkings) >= 8, f"Expected >=8 parking polygons, got {len(osm_parkings)}"
        required_b_keys = {"id", "cx", "cz", "y", "h", "levels", "style", "roof", "roofYaw", "roofH", "eave", "roofHex", "wallHex", "roofVar", "ao", "seed", "pts", "archId", "frontEdge"}
        valid_roofs = {"flat", "gabled", "hipped", "temple", "canopy", "shed"}
        for b in enriched_buildings:
            missing = required_b_keys - set(b.keys())
            assert not missing, f"Building {b['id']} missing keys: {missing}"
            assert b["roof"] in valid_roofs, f"Invalid roof {b['roof']} on {b['id']}"
            assert isinstance(b["archId"], int) and 0 <= b["archId"] <= 11, f"Invalid archId {b['archId']} on {b['id']}"
            assert isinstance(b["frontEdge"], int) and 0 <= b["frontEdge"] < len(b["pts"]), f"Invalid frontEdge {b['frontEdge']} on {b['id']}"
            assert b["id"] not in suppressed_bldg_ids, f"Suppressed building {b['id']} leaked into output"
        b56 = next((b for b in enriched_buildings if b["id"] == 56), None)
        assert b56 is not None and "さのまる" not in b56.get("name", ""), f"Building 56 still mislabeled: {b56.get('name') if b56 else None}"
        for d in destinations:
            for b in enriched_buildings:
                assert not point_in_poly(d["x"], d["z"], b["pts"]), f"Spawn {d['id']} collided with building {b['id']}"
        assert all(pk["id"] != 450070937 for pk in osm_parkings), "Inner courtyard parking 450070937 must be excluded"
        assert any(pk["id"] == 990001001 for pk in osm_parkings), "Missing 佐野市万町駐車場"
        # Verify precomputed collision-free warp points + line-of-sight for ALL POIs
        warp_verified = 0
        warp_verify_fails = []
        for p in sano_pois_out:
            for wk in ("warpX", "warpZ", "warpYaw", "warpPitch"):
                assert wk in p and math.isfinite(p[wk]), f"POI {p['id']} missing finite {wk}"
            wx_v, wz_v = p["warpX"], p["warpZ"]
            los_tx = float(p["wx"]) + float(p["nx"]) * 0.4
            los_tz = float(p["wz"]) + float(p["nz"]) * 0.4
            if is_clear(wx_v, wz_v, min_dist=0.95) and is_los_clear(wx_v, wz_v, los_tx, los_tz, p.get("bldgId")):
                warp_verified += 1
            else:
                warp_verify_fails.append(p["id"])
        assert warp_verified == len(sano_pois_out), f"Expected all POIs clear+LOS, failed: {warp_verify_fails}"
        # Audit POI front sidewalk point (wx + nx*6.0, wz + nz*6.0)
        poi_blocked = []
        for p in sano_pois_out:
            fx = p["wx"] + p["nx"] * 6.0
            fz = p["wz"] + p["nz"] * 6.0
            if not is_clear(fx, fz, min_dist=0.5):
                poi_blocked.append((p["id"], round(fx, 1), round(fz, 1)))
        print(f"VERIFY OK! Destinations clear={len(destinations)}/{len(destinations)}, POI warp clear+LOS={warp_verified}/{len(sano_pois_out)}, "
              f"POI front-6m clear={len(sano_pois_out)-len(poi_blocked)}/{len(sano_pois_out)}"
              + (f" (narrow-alley opposite-wall hits: {len(poi_blocked)})" if poi_blocked else ""))
        # Print hero, archetype, override & roof distribution summary
        roof_dist = defaultdict(int)
        for b in enriched_buildings:
            roof_dist[b["roof"]] += 1
        rt_count = sum(1 for b in enriched_buildings if b.get("rtProps"))
        ug_roads = sum(1 for r in roads if r.get("undergroundPower"))
        sw_roads = sum(1 for r in roads if r.get("hasSidewalk"))
        print(f"  Archetypes (0..11): { {k: arch_dist[k] for k in sorted(arch_dist)} }")
        print(f"  Override counts by file: {override_counts_by_file}")
        print(f"  Roofs: {dict(roof_dist)} | rtProps buildings: {rt_count}")
        print(f"  Roads w/ sidewalk: {sw_roads}/{len(roads)} | undergroundPower: {ug_roads}")
        hero_list = [b for b in enriched_buildings if b.get("hero")]
        print(f"  Hero exclusions ({len(hero_list)}): " + ", ".join(f"{b['hero']}:{b['id']}" for b in hero_list))


if __name__ == "__main__":
    main()
