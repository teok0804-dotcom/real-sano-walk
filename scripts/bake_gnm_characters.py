#!/usr/bin/env python3
"""
Headless Blender 4.0.2 character baker for "Real Tenjin Walk" / sano-walk.
Reads Google GNM Body v4 meshes from /tmp/gnm_export/{protagonist,pedestrian}.npz,
sculpt-drapes tailored Japanese urban clothing & natural cranial hair, keeps real
GNM anatomical faces, eyes, ears, neck, and hands crisp through decimation, bakes
28-ray hemispherical self-Ambient Occlusion into linear vertex color attribute `Col`
(`COLOR_0`), binds the 20-bone humanoid armature, and exports compact rigged `.glb` files:
  - /home/antigravity/sano-walk/public/models/protagonist_gnm.glb
  - /home/antigravity/sano-walk/public/models/pedestrian_gnm.glb

Run with:
  /usr/bin/blender -b --factory-startup -P /home/antigravity/sano-walk/scripts/bake_gnm_characters.py
"""

import math
import os
import sys
from collections import deque

# Blender 4.0.2 uses system Python 3.12; append pyenv site-packages for numpy before import.
PYENV_SITE = "/opt/pyenv/versions/3.12.16/lib/python3.12/site-packages"
if PYENV_SITE not in sys.path:
    sys.path.append(PYENV_SITE)

import numpy as np
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

PROJECT_ROOT = "/home/antigravity/sano-walk"
GNM_DIR = "/tmp/gnm_export"
MODELS_OUT = os.path.join(PROJECT_ROOT, "public", "models")


def srgb_to_linear(c):
    return tuple(((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c)


def hex_to_rgb01(h: str):
    h = h.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 == edge0:
        return 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def smoothstep_np(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    diff = edge1 - edge0
    if abs(diff) < 1e-8:
        return np.zeros_like(x, dtype=np.float32)
    t = np.clip((x - edge0) / diff, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def gnm_to_blender_coords(pts_xyz: np.ndarray) -> np.ndarray:
    """
    GNM / Three.js (+X left, +Y up, +Z forward) -> Blender (+X left, -Y forward, +Z up).
    Pure +90 deg rotation about +X (det = +1). Blender glTF export with export_yup=True
    rotates -90 deg about +X back to exact Three.js (+X, +Y, +Z) coordinates.
    """
    out = np.empty_like(pts_xyz)
    out[:, 0] = pts_xyz[:, 0]
    out[:, 1] = -pts_xyz[:, 2]
    out[:, 2] = pts_xyz[:, 1]
    return out


def compute_vertex_normals_np(verts: np.ndarray, tris: np.ndarray) -> np.ndarray:
    v0 = verts[tris[:, 0]]
    v1 = verts[tris[:, 1]]
    v2 = verts[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(verts)
    np.add.at(vn, tris[:, 0], fn)
    np.add.at(vn, tris[:, 1], fn)
    np.add.at(vn, tris[:, 2], fn)
    lens = np.linalg.norm(vn, axis=1, keepdims=True)
    return vn / np.maximum(lens, 1e-8)


def fibonacci_hemisphere_dirs(n_samples: int = 28):
    dirs = []
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(n_samples):
        y = (i + 0.5) / n_samples
        r = math.sqrt(max(0.0, 1.0 - y * y))
        theta = golden * i
        dirs.append((math.cos(theta) * r, math.sin(theta) * r, y))
    return dirs


HEMI_DIRS = fibonacci_hemisphere_dirs(28)


def clear_blender_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def strip_unused_vertices(data):
    verts = data["verts"].astype(np.float32)
    tris = data["tris"].astype(np.int32)
    weights = data["weights"].astype(np.float32)

    used = np.zeros(verts.shape[0], dtype=bool)
    used[tris.ravel()] = True
    old_to_new = np.full(verts.shape[0], -1, dtype=np.int32)
    keep_idx = np.where(used)[0]
    old_to_new[keep_idx] = np.arange(len(keep_idx), dtype=np.int32)

    out = {
        "verts": verts[keep_idx].copy(),
        "tris": old_to_new[tris].copy(),
        "weights": weights[:, keep_idx].copy(),
        "bone_names": [str(x) for x in data["bone_names"]],
        "bone_parents": [int(x) for x in data["bone_parents"]],
        "bone_positions": data["bone_positions"].astype(np.float32).copy(),
    }
    for k in (
        "mask_sclera",
        "mask_iris",
        "mask_pupil",
        "mask_brow",
        "mask_lip",
        "mask_head",
        "mask_hand",
        "mask_feet",
    ):
        out[k] = data[k][keep_idx].astype(bool).copy()
    return out


def split_body_and_eyeballs(d):
    """
    Splits connected components so the two eyeballs (sclera/iris/pupil) are processed
    separately from the body skin. This prevents ANY eyelid/socket white color bleed
    and lets us preserve razor-sharp eyeballs during decimation.
    """
    verts = d["verts"]
    tris = d["tris"]
    is_eye_seed = d["mask_sclera"] | d["mask_iris"] | d["mask_pupil"]

    # Build vertex adjacency
    V = verts.shape[0]
    adj = [[] for _ in range(V)]
    for a, b, c in tris:
        ia, ib, ic = int(a), int(b), int(c)
        adj[ia].append(ib); adj[ia].append(ic)
        adj[ib].append(ia); adj[ib].append(ic)
        adj[ic].append(ia); adj[ic].append(ib)

    is_eyeball_v = np.zeros(V, dtype=bool)
    visited = np.zeros(V, dtype=bool)
    for start in np.where(is_eye_seed)[0]:
        if visited[start]:
            continue
        q = deque([int(start)])
        visited[start] = True
        comp = []
        while q:
            u = q.popleft()
            comp.append(u)
            for nb in adj[u]:
                if not visited[nb]:
                    visited[nb] = True
                    q.append(nb)
        # Eyeballs are small (~385 verts each); never grab main body!
        if len(comp) < 2000:
            is_eyeball_v[comp] = True

    def extract(mask_v):
        idx = np.where(mask_v)[0]
        remap = np.full(V, -1, dtype=np.int32)
        remap[idx] = np.arange(len(idx), dtype=np.int32)
        tri_m = mask_v[tris[:, 0]] & mask_v[tris[:, 1]] & mask_v[tris[:, 2]]
        sub_t = remap[tris[tri_m]]
        sub = {
            "verts": verts[idx].copy(),
            "tris": sub_t.copy(),
            "weights": d["weights"][:, idx].copy(),
            "bone_names": d["bone_names"],
            "bone_parents": d["bone_parents"],
            "bone_positions": d["bone_positions"],
        }
        for k in (
            "mask_sclera",
            "mask_iris",
            "mask_pupil",
            "mask_brow",
            "mask_lip",
            "mask_head",
            "mask_hand",
            "mask_feet",
        ):
            sub[k] = d[k][idx].copy()
        return sub

    return extract(~is_eyeball_v), extract(is_eyeball_v)


def leg_axis_xz(vy: float, hip_p: np.ndarray, knee_p: np.ndarray, foot_p: np.ndarray):
    if vy >= knee_p[1]:
        t = max(0.0, min(1.0, (vy - knee_p[1]) / max(hip_p[1] - knee_p[1], 1e-4)))
        cx = knee_p[0] + t * (hip_p[0] - knee_p[0])
        cz = knee_p[2] + t * (hip_p[2] - knee_p[2])
    else:
        t = max(0.0, min(1.0, (vy - foot_p[1]) / max(knee_p[1] - foot_p[1], 1e-4)))
        cx = foot_p[0] + t * (knee_p[0] - foot_p[0])
        cz = foot_p[2] + t * (knee_p[2] - foot_p[2])
    return float(cx), float(cz)


def get_palette(role: str):
    if role == "protagonist":
        return {
            "skin": hex_to_rgb01("#dfa988"),
            "hair": hex_to_rgb01("#191716"),
            "hair_hi": hex_to_rgb01("#25211f"),
            "coat": hex_to_rgb01("#664c38"),
            "coat_shadow": hex_to_rgb01("#493527"),
            "lapel": hex_to_rgb01("#3f2e21"),
            "knit": hex_to_rgb01("#18191e"),
            "pants": hex_to_rgb01("#473628"),
            "pants_hem": hex_to_rgb01("#3a2b20"),
            "shoe": hex_to_rgb01("#161515"),
            "shoe_sole": hex_to_rgb01("#0d0c0c"),
            "sclera": hex_to_rgb01("#f0ede8"),
            "iris": hex_to_rgb01("#2b1910"),
            "pupil": hex_to_rgb01("#09090b"),
            "brow": hex_to_rgb01("#231d19"),
            "lip": hex_to_rgb01("#b9786a"),
        }
    return {
        "skin": hex_to_rgb01("#e5b596"),
        "hair": hex_to_rgb01("#1d1917"),
        "hair_hi": hex_to_rgb01("#2a2421"),
        "coat": hex_to_rgb01("#cdc2ae"),
        "coat_seam": hex_to_rgb01("#978b75"),
        "knit": hex_to_rgb01("#232429"),
        "pants": hex_to_rgb01("#1b1d23"),
        "pants_hem": hex_to_rgb01("#14161b"),
        "shoe": hex_to_rgb01("#4d4640"),
        "shoe_sole": hex_to_rgb01("#302b27"),
        "sclera": hex_to_rgb01("#f0ede8"),
        "iris": hex_to_rgb01("#2b1910"),
        "pupil": hex_to_rgb01("#09090b"),
        "brow": hex_to_rgb01("#28211d"),
        "lip": hex_to_rgb01("#be7b6f"),
    }


def classify_hair_mask(verts: np.ndarray, head_center: np.ndarray, neck_pos: np.ndarray, H: float, role: str) -> np.ndarray:
    """
    Smooth, natural hairline mask on the GNM cranium:
      - Covers crown, upper temples, sideburns, behind ears, and nape seamlessly.
      - Keeps forehead, eyebrows, eyes, face, jawline, and ears cleanly exposed.
    """
    hx = verts[:, 0] - head_center[0]
    hy = verts[:, 1] - head_center[1]
    hz = verts[:, 2] - head_center[2]
    ax = np.abs(hx)

    # Ear pinna zone to keep cleanly exposed
    ear_cut = (ax > 0.068) & (hy > 0.008) & (hy < 0.088) & (hz > -0.032) & (hz < 0.024)

    if role == "protagonist":
        # Natural Japanese short hair: forehead starts around y_rel ~ 0.112,
        # subtle feathered fringe dip, curving smoothly around ears to nape (y_rel ~ -0.025).
        fringe_dip = 0.010 * np.exp(-((hx - 0.010) ** 2) / 0.0024) * smoothstep_np(0.050, 0.098, hz)
        back_t = smoothstep_np(0.052, -0.022, hz)
        side_t = smoothstep_np(0.044, 0.070, ax) * smoothstep_np(0.085, 0.015, hz)
        y_line = 0.112 - fringe_dip - 0.130 * back_t - 0.028 * side_t
        sideburn = (ax > 0.062) & (hz > 0.018) & (hz < 0.046) & (hy > 0.048) & (hy < 0.105)
        is_hair = ((hy > y_line) | sideburn) & (~ear_cut) & (verts[:, 1] > neck_pos[1] + 0.055)
        is_hair &= ~((hz > 0.055) & (hy < 0.099))
    else:
        # Neat pulled-back hair: smooth oval hairline framing forehead, sweeping cleanly behind ears to nape
        oval_back = smoothstep_np(0.058, -0.022, hz)
        side_curve = smoothstep_np(0.036, 0.068, ax) * smoothstep_np(0.092, 0.018, hz)
        y_line = 0.110 - 0.128 * oval_back - 0.028 * side_curve
        is_hair = (hy > y_line) & (~ear_cut) & (verts[:, 1] > neck_pos[1] + 0.060)
        is_hair &= ~((hz > 0.050) & (hy < 0.098))

    is_hair &= (hy > -0.045)
    return is_hair


def laplacian_smooth_masked(verts: np.ndarray, tris: np.ndarray, mask: np.ndarray, iters: int = 3, alpha: float = 0.45):
    """Smooths only masked vertices (e.g. sculpted scalp hair) so silhouettes look organic."""
    V = verts.shape[0]
    neighbors = [[] for _ in range(V)]
    for a, b, c in tris:
        ia, ib, ic = int(a), int(b), int(c)
        if mask[ia]:
            neighbors[ia].append(ib); neighbors[ia].append(ic)
        if mask[ib]:
            neighbors[ib].append(ia); neighbors[ib].append(ic)
        if mask[ic]:
            neighbors[ic].append(ia); neighbors[ic].append(ib)
    m_idx = np.where(mask)[0]
    nbr_uniq = [list(set(neighbors[i])) for i in m_idx]
    for _ in range(iters):
        new_pos = verts[m_idx].copy()
        for k, vi in enumerate(m_idx):
            nb = nbr_uniq[k]
            if nb:
                avg = verts[nb].mean(axis=0)
                new_pos[k] = (1.0 - alpha) * verts[vi] + alpha * avg
        verts[m_idx] = new_pos


def drape_body_gnm(d, role: str):
    """
    Sculpts garments, footwear, and natural cranial hair on the GNM body mesh.
    Eliminates shoulder/chest/back skin dead-zones and uses true neck/ear geometry.
    """
    verts = d["verts"].copy()
    tris = d["tris"]
    weights = d["weights"]
    bone_names = d["bone_names"]
    bone_pos = d["bone_positions"]

    vnorms = compute_vertex_normals_np(verts, tris)
    H = float(verts[:, 1].max())
    V = verts.shape[0]

    mask_brow = d["mask_brow"]
    mask_lip = d["mask_lip"]
    mask_hand = d["mask_hand"]
    mask_feet = d["mask_feet"]

    arm_bone_idxs = [i for i, bn in enumerate(bone_names) if any(k in bn for k in ("arm", "elbow", "hand", "shoulder"))]
    hand_bone_idxs = [i for i, bn in enumerate(bone_names) if "hand" in bn]
    arm_weight = weights[arm_bone_idxs].sum(axis=0)
    hand_weight = weights[hand_bone_idxs].sum(axis=0)
    is_hand_skin = mask_hand | (hand_weight > 0.30)
    # Single consistent arm threshold (ZERO dead-zone gap between torso & sleeve!)
    is_sleeve = (arm_weight > 0.35) & (~is_hand_skin)
    is_arm_or_hand = is_sleeve | is_hand_skin

    r_hip = bone_pos[bone_names.index("right_leg")]
    r_knee = bone_pos[bone_names.index("right_knee")]
    r_foot = bone_pos[bone_names.index("right_foot")]
    l_hip = bone_pos[bone_names.index("left_leg")]
    l_knee = bone_pos[bone_names.index("left_knee")]
    l_foot = bone_pos[bone_names.index("left_foot")]
    head_center = bone_pos[bone_names.index("head")]
    neck_pos = bone_pos[bone_names.index("neck")]

    x = verts[:, 0]
    y = verts[:, 1]
    z = verts[:, 2]

    # 1. Sculpted Cranial Hair directly on GNM scalp
    is_hair = classify_hair_mask(verts, head_center, neck_pos, H, role)
    for idx in np.where(is_hair)[0]:
        vx, vy, vz = verts[idx]
        rel_x = vx - head_center[0]
        rel_y = vy - head_center[1]
        rel_z = vz - head_center[2]
        ang = math.atan2(rel_x, rel_z)
        edge_t = smoothstep(-0.02, 0.135, rel_y)
        if role == "protagonist":
            strand = 0.0020 * math.sin(ang * 13.0 + rel_y * 34.0) + 0.0012 * math.cos(rel_x * 65.0)
            crown_puff = 0.011 * smoothstep(0.06, 0.165, rel_y)
            side_vol = 0.007 * smoothstep(0.03, 0.075, abs(rel_x)) * smoothstep(0.02, 0.12, rel_y)
            lift = (0.0070 + crown_puff + side_vol + strand) * (0.45 + 0.55 * edge_t)
            verts[idx] += vnorms[idx] * lift
            verts[idx, 1] += 0.003 * smoothstep(0.11, 0.175, rel_y)
        else:
            strand = 0.0008 * math.sin(ang * 18.0 + rel_y * 28.0)
            lift = (0.0055 + 0.0035 * smoothstep(0.06, 0.15, rel_y) + strand) * (0.5 + 0.5 * edge_t)
            verts[idx] += vnorms[idx] * lift
    laplacian_smooth_masked(verts, tris, is_hair, iters=3, alpha=0.45)

    # 2. Footwear Sculpting (clamp soles strictly at y >= 0)
    shoe_top = (0.056 if role == "protagonist" else 0.074) * H
    is_shoe = (~is_arm_or_hand) & ((y < shoe_top) | mask_feet)
    for idx in np.where(is_shoe)[0]:
        vx, vy, vz = verts[idx]
        sole_fade = smoothstep(0.001, 0.016, vy)
        disp = vnorms[idx] * (0.0055 if role == "protagonist" else 0.0075)
        if disp[1] < 0.0:
            disp[1] *= sole_fade
        verts[idx] += disp
        leg_cx, _ = leg_axis_xz(vy, l_hip if vx >= 0 else r_hip, l_knee if vx >= 0 else r_knee, l_foot if vx >= 0 else r_foot)
        if vz > 0.050:
            t_toe = smoothstep(0.050, 0.135, vz)
            verts[idx, 0] = (1.0 - 0.30 * t_toe) * verts[idx, 0] + (0.30 * t_toe) * leg_cx
        if verts[idx, 1] < 0.0:
            verts[idx, 1] = 0.0

    # 3. Trouser Draping (relaxed wide-cut suit trousers vs slim winter pants)
    pants_top = (0.545 if role == "protagonist" else 0.540) * H
    is_pants = (~is_arm_or_hand) & (~is_shoe) & (y >= shoe_top * 0.94) & (y < pants_top)
    for idx in np.where(is_pants)[0]:
        vx, vy, vz = verts[idx]
        if vx >= 0.0:
            leg_cx, leg_cz = leg_axis_xz(vy, l_hip, l_knee, l_foot)
        else:
            leg_cx, leg_cz = leg_axis_xz(vy, r_hip, r_knee, r_foot)
        dx = vx - leg_cx
        dz = vz - leg_cz
        rad = math.hypot(dx, dz) + 1e-6
        if role == "protagonist":
            hip_t = smoothstep(0.06 * H, 0.48 * H, vy)
            pelvis_blend = 1.0 - smoothstep(0.42 * H, 0.52 * H, vy)
            front_crease = 0.004 * max(0.0, dz / rad) ** 3 * (0.4 + 0.6 * pelvis_blend)
            target_r = 0.072 + 0.017 * hip_t + front_crease
            new_r = max(rad + 0.007, (1.0 - 0.58 * pelvis_blend) * rad + (0.58 * pelvis_blend) * target_r)
            ankle_t = smoothstep(shoe_top * 0.94, shoe_top * 1.14, vy)
            new_r = rad + ankle_t * (new_r - rad) + (1.0 - ankle_t) * 0.008
            verts[idx, 0] = leg_cx + (dx / rad) * new_r
            verts[idx, 2] = leg_cz + (dz / rad) * new_r
        else:
            lift = 0.0055 + 0.002 * smoothstep(0.08 * H, 0.32 * H, vy)
            verts[idx] += vnorms[idx] * lift

    # 4. Upper Garment Draping (ZERO shoulder/chest/back dead-zone!)
    r_neck = np.hypot(x - neck_pos[0], z - neck_pos[2])
    if role == "protagonist":
        coat_bot = 0.476 * H
        is_neck_skin = (y >= 0.868 * H) | ((y >= 0.856 * H) & (r_neck < 0.072)) | ((y >= 0.844 * H) & (z > 0.068) & (np.abs(x) < 0.054))
        is_torso_coat = (~is_arm_or_hand) & (~is_neck_skin) & (y >= coat_bot) & (y < 0.872 * H)
        is_upper = is_torso_coat | is_sleeve
    else:
        coat_bot = 0.515 * H
        is_neck_skin = (y >= 0.862 * H) | ((y >= 0.848 * H) & (r_neck < 0.066)) | ((y >= 0.838 * H) & (z > 0.062) & (np.abs(x) < 0.050))
        is_torso_coat = (~is_arm_or_hand) & (~is_neck_skin) & (y >= coat_bot) & (y < 0.865 * H)
        is_upper = is_torso_coat | is_sleeve

    for idx in np.where(is_upper)[0]:
        vx, vy, vz = verts[idx]
        on_torso = not is_sleeve[idx]
        if role == "protagonist":
            # Smooth natural tailored wool overcoat: NO boxy shoulder pads, straight lower hem (no balloon pinch!)
            cuff_fade = 1.0 - 0.35 * smoothstep(0.16, 0.30, hand_weight[idx]) if is_sleeve[idx] else 1.0
            # Gently slope outer deltoid corners downward so silhouette feels natural & relaxed (not square/boxy!)
            shoulder_slope = smoothstep(0.10, 0.21, abs(vx)) * smoothstep(0.76 * H, 0.84 * H, vy)
            # Soft vertical taper across lower coat so hem drapes straight down over trousers without puffing
            hem_straight = smoothstep(0.57 * H, coat_bot, vy) * 0.0045 if on_torso else 0.0
            lift = (0.0095 + hem_straight - 0.0055 * shoulder_slope) * cuff_fade
            verts[idx] += vnorms[idx] * max(0.002, lift)
            # Nudge high outer deltoid corners very slightly downward (-6mm) for organic shoulder slope
            if shoulder_slope > 0.01:
                verts[idx, 1] -= 0.0075 * shoulder_slope
                verts[idx, 0] *= (1.0 - 0.025 * shoulder_slope)
        else:
            baffle_pitch = 0.072
            phase = ((vy - coat_bot) / baffle_pitch) * math.pi
            s = abs(math.sin(phase))
            pillow = s ** 0.62
            is_zip_seam = on_torso and (vz > 0.042) and (abs(vx) < 0.010)
            is_collar_band = (vy >= 0.818 * H) and on_torso
            cuff_fade = 1.0 - 0.42 * smoothstep(0.16, 0.30, hand_weight[idx]) if is_sleeve[idx] else 1.0
            hem_round = (0.30 + 0.70 * smoothstep(coat_bot, coat_bot + 0.045, vy)) if on_torso else 1.0
            back_damp = 0.78 if (on_torso and vz < -0.02) else 1.0
            if is_collar_band:
                collar_loft = 0.014 + 0.003 * smoothstep(0.818 * H, 0.848 * H, vy)
                verts[idx] += vnorms[idx] * collar_loft
            elif is_zip_seam:
                verts[idx] += vnorms[idx] * (0.008 * hem_round * back_damp)
            else:
                base_loft = 0.0095 if on_torso else 0.0090
                puff_amp = 0.0125 if on_torso else 0.0075
                verts[idx] += vnorms[idx] * ((base_loft + puff_amp * pillow) * cuff_fade * hem_round * back_damp)

    if role == "protagonist":
        v_w = 0.022 + 0.145 * np.maximum(0.0, (y - 0.610 * H) / (0.215 * H))
        is_collar_seam = (z > 0.02) & (y > 0.59 * H) & (y < 0.86 * H) & (np.abs(np.abs(x) - v_w) < 0.032)
    else:
        is_collar_seam = (z > 0.02) & (y > coat_bot) & (y < 0.85 * H) & (np.abs(x) < 0.03)

    # Compute exact left/right eyeball centers in GNM space for crisp arched eyebrow placement
    eye_centers = []
    if "eye_centers" in d:
        eye_centers = d["eye_centers"]

    colors = paint_body_colors(
        verts, weights, bone_names, bone_pos, H, role,
        is_hair, mask_brow, mask_lip, mask_hand, eye_centers,
    )

    meta = {
        "H": H,
        "head_center": head_center,
        "neck_pos": neck_pos,
        "is_hair": is_hair,
        "is_upper": is_upper,
        "is_collar_seam": is_collar_seam,
        "coat_bot": coat_bot,
        "shoe_top": shoe_top,
        "eye_centers": eye_centers,
    }
    return verts, tris, colors, meta


def paint_body_colors(
    verts, weights, bone_names, bone_pos, H, role,
    is_hair, mask_brow, mask_lip, mask_hand, eye_centers=None,
):
    """
    Evaluates crisp, bleed-free sRGB vertex colors directly from anatomical masks &
    tailored garment geometry on the FINAL decimated mesh (zero dead-zone gap!).
    """
    pal = get_palette(role)
    V = verts.shape[0]
    colors = np.zeros((V, 3), dtype=np.float32)
    colors[:] = pal["skin"]

    arm_bone_idxs = [i for i, bn in enumerate(bone_names) if any(k in bn for k in ("arm", "elbow", "hand", "shoulder"))]
    hand_bone_idxs = [i for i, bn in enumerate(bone_names) if "hand" in bn]
    arm_weight = weights[arm_bone_idxs].sum(axis=0)
    hand_weight = weights[hand_bone_idxs].sum(axis=0)
    is_hand_skin = mask_hand | (hand_weight > 0.30)
    is_sleeve = (arm_weight > 0.35) & (~is_hand_skin)
    is_arm_or_hand = is_sleeve | is_hand_skin

    head_center = bone_pos[bone_names.index("head")]
    neck_pos = bone_pos[bone_names.index("neck")]

    x = verts[:, 0]
    y = verts[:, 1]
    z = verts[:, 2]
    r_neck = np.hypot(x - neck_pos[0], z - neck_pos[2])

    shoe_top = (0.056 if role == "protagonist" else 0.074) * H
    pants_top = (0.545 if role == "protagonist" else 0.540) * H
    coat_bot = (0.476 if role == "protagonist" else 0.515) * H

    # Shoes / Boots (crisp horizontal cuff right at shoe_top)
    is_shoe = (~is_arm_or_hand) & (y < shoe_top)
    colors[is_shoe] = pal["shoe"]
    colors[is_shoe & (y < (0.015 if role == "protagonist" else 0.020))] = pal["shoe_sole"]

    # Trousers
    is_pants = (~is_arm_or_hand) & (~is_shoe) & (y >= shoe_top) & (y < pants_top)
    colors[is_pants] = pal["pants"]
    colors[is_pants & (y < shoe_top * 1.12)] = pal["pants_hem"]

    # Upper garments (single unified coverage across torso, shoulders, upper back & sleeves!)
    if role == "protagonist":
        is_neck_skin = (
            (y >= 0.866 * H)
            | ((y >= 0.854 * H) & (r_neck < 0.072))
            | ((y >= 0.842 * H) & (z > 0.062) & (np.abs(x) < 0.058))
        )
        is_torso_coat = (~is_arm_or_hand) & (~is_neck_skin) & (y >= coat_bot) & (y < 0.870 * H)
        is_upper = is_torso_coat | is_sleeve

        for idx in np.where(is_upper)[0]:
            vx, vy, vz = verts[idx]
            on_torso = not is_sleeve[idx]
            # Crisp narrow center coat closure line & subtle bottom hem edge (V-knit + lapels are razor-sharp 3D BVH panels!)
            lower_split = on_torso and (vz > 0.045) and (vy <= 0.655 * H) and (abs(vx) < 0.008)
            coat_hem_edge = on_torso and (vy < coat_bot + 0.015)
            if lower_split or coat_hem_edge:
                colors[idx] = pal["coat_shadow"]
            else:
                colors[idx] = pal["coat"]
    else:
        # Clean standing beige puffer collar around base of neck (NO dark throat blotch!)
        is_neck_skin = (
            (y >= 0.858 * H)
            | ((y >= 0.844 * H) & (r_neck < 0.068))
            | ((y >= 0.834 * H) & (z > 0.056) & (np.abs(x) < 0.054))
        )
        is_torso_coat = (~is_arm_or_hand) & (~is_neck_skin) & (y >= coat_bot) & (y < 0.862 * H)
        is_upper = is_torso_coat | is_sleeve
        baffle_pitch = 0.072

        for idx in np.where(is_upper)[0]:
            vx, vy, vz = verts[idx]
            on_torso = not is_sleeve[idx]
            is_collar_band = on_torso and (vy >= 0.816 * H)
            is_zip_seam = on_torso and (vz > 0.040) and (abs(vx) < 0.010)
            if is_collar_band:
                colors[idx] = pal["coat"]
            elif is_zip_seam:
                colors[idx] = pal["coat_seam"]
            else:
                phase = ((vy - coat_bot) / baffle_pitch) * math.pi
                s = abs(math.sin(phase))
                groove_t = 1.0 - smoothstep(0.0, 0.40, s)
                colors[idx] = tuple(
                    pal["coat"][c] * (1.0 - groove_t) + pal["coat_seam"][c] * groove_t
                    for c in range(3)
                )

    # Hands always clean exposed skin
    colors[is_hand_skin] = pal["skin"]

    # Hair with subtle warm sheen on crown
    for idx in np.where(is_hair)[0]:
        crown_t = smoothstep(0.08, 0.17, verts[idx, 1] - head_center[1])
        colors[idx] = tuple(pal["hair"][c] * (1.0 - 0.55 * crown_t) + pal["hair_hi"][c] * (0.55 * crown_t) for c in range(3))

    # Subtle natural brow-ridge skin shading (crisp eyebrows are BVH-fitted 3D ribbons!)
    if eye_centers:
        for ec in eye_centers:
            ex, ey, ez = float(ec[0]), float(ec[1]), float(ec[2])
            side_sign = 1.0 if ex >= head_center[0] else -1.0
            dy_base = 0.0195 if role == "protagonist" else 0.0180
            half_w = 0.021 if role == "protagonist" else 0.018
            half_h = 0.0055
            strength = 0.22
            dx = x - ex
            u = dx / half_w
            arch_y = ey + dy_base + 0.0025 * (1.0 - ((u - 0.15 * side_sign) ** 2))
            dy = y - arch_y
            front_m = (z > ez - 0.010) & (~is_hair) & (np.abs(u) < 1.1) & (np.abs(dy) < half_h * 1.3)
            for idx in np.where(front_m)[0]:
                uu = u[idx]
                w_env = max(0.0, 1.0 - abs(uu) ** 2.4)
                v_env = math.exp(-((dy[idx] / half_h) ** 2) * 1.5)
                a = strength * w_env * v_env
                if a > 0.03:
                    colors[idx] = tuple(
                        colors[idx, c] * (1.0 - a) + pal["brow"][c] * a
                        for c in range(3)
                    )
    else:
        colors[mask_brow & (~is_hair)] = pal["brow"]

    # Natural softly blended lips
    for idx in np.where(mask_lip)[0]:
        colors[idx] = tuple(colors[idx, c] * 0.22 + pal["lip"][c] * 0.78 for c in range(3))

    return colors


def create_pedestrian_bun_bmesh(head_bl: Vector):
    """Smooth low-poly back bun sitting snugly against pedestrian's occiput (+Y in Blender)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=1.0)
    for v in bm.verts:
        v.co = Vector((
            head_bl.x + v.co.x * 0.045,
            head_bl.y + v.co.y * 0.039 + 0.094,
            head_bl.z + v.co.z * 0.043 + 0.068,
        ))
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    verts = [v.co.copy() for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return verts, faces


def create_protagonist_crown_tuft_bmesh(head_bl: Vector):
    """
    Subtle tightly-fitted crown hair volume nested snugly inside the top of the full
    sculpted GNM scalp hair (adds natural short Japanese height without bowl overhang!).
    """
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=1.0)
    for v in bm.verts:
        ux, uy, uz = v.co.x, v.co.y, v.co.z
        if uz < 0.0:
            uz *= 0.35
        sweep_x = 0.005 * smoothstep(-0.2, 0.8, uz)
        wave = 0.0025 * math.sin(ux * 9.0 + uy * 7.0)
        # Nested cleanly over top crown, never overhanging forehead (-Y)!
        v.co = Vector((
            head_bl.x + ux * 0.068 + sweep_x,
            head_bl.y + uy * 0.078 + 0.016,
            head_bl.z + uz * 0.038 + 0.148 + wave,
        ))
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    verts = [v.co.copy() for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return verts, faces


def build_blender_mesh_obj(name, verts_bl, tris, bone_names, weights, srgb_colors=None):
    mesh = bpy.data.meshes.new(f"{name}_mesh")
    mesh.from_pydata(verts_bl.tolist(), [], tris.tolist())
    mesh.update()
    for p in mesh.polygons:
        p.use_smooth = True

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    col_attr = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    lin_cols = np.ones((verts_bl.shape[0], 4), dtype=np.float32)
    if srgb_colors is not None:
        for i in range(verts_bl.shape[0]):
            r, g, b = srgb_to_linear(srgb_colors[i])
            lin_cols[i, 0] = r
            lin_cols[i, 1] = g
            lin_cols[i, 2] = b
    col_attr.data.foreach_set("color", lin_cols.ravel())
    mesh.color_attributes.active_color = col_attr
    mesh.color_attributes.render_color_index = 0

    for b_idx, b_name in enumerate(bone_names):
        vg = obj.vertex_groups.new(name=b_name)
        bw = weights[b_idx]
        nz = np.where(bw > 1e-3)[0]
        for vi in nz:
            vg.add([int(vi)], float(bw[vi]), "REPLACE")
    return obj


def extract_vertex_group_weights(obj, bone_names):
    V = len(obj.data.vertices)
    vg_idx_to_bone = {}
    for b_i, bn in enumerate(bone_names):
        vg = obj.vertex_groups.get(bn)
        if vg is not None:
            vg_idx_to_bone[vg.index] = b_i
    W = np.zeros((len(bone_names), V), dtype=np.float32)
    for vi, v in enumerate(obj.data.vertices):
        for g in v.groups:
            bi = vg_idx_to_bone.get(g.group)
            if bi is not None:
                W[bi, vi] = g.weight
    return W


def extract_mask_from_vg(obj, vg_name: str, thresh: float = 0.45) -> np.ndarray:
    V = len(obj.data.vertices)
    m = np.zeros(V, dtype=bool)
    vg = obj.vertex_groups.get(vg_name)
    if vg is None:
        return m
    gidx = vg.index
    for vi, v in enumerate(obj.data.vertices):
        for g in v.groups:
            if g.group == gidx and g.weight >= thresh:
                m[vi] = True
                break
    return m


def build_and_export_glb(npz_path: str, role: str, out_glb_path: str, body_decimate_ratio: float, eye_decimate_ratio: float):
    clear_blender_scene()
    raw = np.load(npz_path, allow_pickle=True)
    d = strip_unused_vertices(raw)
    body_d, eye_d = split_body_and_eyeballs(d)

    bone_names = d["bone_names"]
    bone_parents = d["bone_parents"]
    bones_bl = gnm_to_blender_coords(d["bone_positions"])
    pal = get_palette(role)

    # Exact eyeball centers in GNM space for crisp anatomical brow placement
    hc = d["bone_positions"][bone_names.index("head")]
    eye_centers = []
    for side_s in (-1.0, 1.0):
        em = eye_d["mask_sclera"] & ((eye_d["verts"][:, 0] - hc[0]) * side_s > 0)
        if em.sum():
            eye_centers.append(eye_d["verts"][em].mean(axis=0))
    body_d["eye_centers"] = eye_centers

    # 1. Drape body mesh & create Blender object
    verts_gnm, tris, srgb_colors, meta = drape_body_gnm(body_d, role)
    verts_bl = gnm_to_blender_coords(verts_gnm)
    body_obj = build_blender_mesh_obj(f"{role}_body", verts_bl, tris, bone_names, body_d["weights"], srgb_colors)

    # Store anatomical mask vertex groups so we can re-paint razor-sharp colors AFTER decimation!
    def add_bool_vg(obj, name, mask):
        vg = obj.vertex_groups.new(name=name)
        idx = np.where(mask)[0].tolist()
        if idx:
            vg.add(idx, 1.0, "REPLACE")

    add_bool_vg(body_obj, "_m_hair", meta["is_hair"])
    add_bool_vg(body_obj, "_m_brow", body_d["mask_brow"])
    add_bool_vg(body_obj, "_m_lip", body_d["mask_lip"])
    add_bool_vg(body_obj, "_m_hand", body_d["mask_hand"])

    # Protected decimation weight map (NO uniform second decimate pass!)
    # High density on brows/eyes/lips, collar/V-neck seam, lower hem ring, and ankle boot cuff!
    vg_dec = body_obj.vertex_groups.new(name="_decimate_body")
    vy = verts_gnm[:, 1]
    H_m = meta["H"]
    mask_face_hi = (
        body_d["mask_brow"]
        | body_d["mask_lip"]
        | ((verts_gnm[:, 2] > meta["head_center"][2] + 0.04) & (vy > meta["head_center"][1] - 0.05))
    )
    mask_head = body_d["mask_head"]
    mask_hand = body_d["mask_hand"]
    mask_collar = meta["is_collar_seam"] | ((vy > 0.805 * H_m) & (vy < 0.870 * H_m) & (np.abs(verts_gnm[:, 0]) < 0.14))
    mask_hem_ring = (np.abs(vy - meta["coat_bot"]) < 0.032) & (~mask_hand)
    mask_ankle_ring = (np.abs(vy - meta["shoe_top"]) < 0.038)
    mask_puffer_torso = (
        (role == "pedestrian")
        & meta["is_upper"]
        & (vy < 0.82 * H_m)
    )
    for vi in range(verts_bl.shape[0]):
        if mask_face_hi[vi]:
            w = 0.04
        elif mask_collar[vi]:
            w = 0.06
        elif mask_hem_ring[vi] or mask_ankle_ring[vi]:
            w = 0.07
        elif mask_head[vi]:
            w = 0.22
        elif mask_hand[vi]:
            w = 0.34
        elif mask_puffer_torso[vi]:
            w = 0.38
        else:
            w = 1.0
        vg_dec.add([int(vi)], w, "REPLACE")

    bpy.context.view_layer.objects.active = body_obj
    dec = body_obj.modifiers.new(name="DecimateBody", type="DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = body_decimate_ratio
    dec.vertex_group = "_decimate_body"
    dec.vertex_group_factor = 0.96
    bpy.ops.object.modifier_apply(modifier=dec.name)
    body_obj.vertex_groups.remove(body_obj.vertex_groups["_decimate_body"])

    # Clean & triangulate body mesh
    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    loose_v = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context="VERTS")
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(body_obj.data)
    bm.free()
    body_obj.data.update()

    # Re-paint razor-sharp colors on decimated body mesh directly from preserved masks + exact coordinates!
    dec_v_bl = np.array([v.co[:] for v in body_obj.data.vertices], dtype=np.float32)
    dec_v_gnm = np.empty_like(dec_v_bl)
    dec_v_gnm[:, 0] = dec_v_bl[:, 0]
    dec_v_gnm[:, 1] = dec_v_bl[:, 2]
    dec_v_gnm[:, 2] = -dec_v_bl[:, 1]

    dec_weights = extract_vertex_group_weights(body_obj, bone_names)
    m_hair = extract_mask_from_vg(body_obj, "_m_hair", 0.45)
    m_brow = extract_mask_from_vg(body_obj, "_m_brow", 0.42)
    m_lip = extract_mask_from_vg(body_obj, "_m_lip", 0.42)
    m_hand = extract_mask_from_vg(body_obj, "_m_hand", 0.45)

    for tmp_vg in ("_m_hair", "_m_brow", "_m_lip", "_m_hand"):
        if tmp_vg in body_obj.vertex_groups:
            body_obj.vertex_groups.remove(body_obj.vertex_groups[tmp_vg])

    sharp_body_srgb = paint_body_colors(
        dec_v_gnm, dec_weights, bone_names, d["bone_positions"],
        meta["H"], role, m_hair, m_brow, m_lip, m_hand, eye_centers,
    )
    body_col_layer = body_obj.data.color_attributes["Col"]
    lin_body = np.ones((len(dec_v_bl), 4), dtype=np.float32)
    for i in range(len(dec_v_bl)):
        r, g, b = srgb_to_linear(sharp_body_srgb[i])
        lin_body[i, 0] = r
        lin_body[i, 1] = g
        lin_body[i, 2] = b
    body_col_layer.data.foreach_set("color", lin_body.ravel())

    body_vc = len(body_obj.data.vertices)
    body_tc = len(body_obj.data.polygons)

    # 2. Separate crisp eyeballs object (ZERO eyelid bleed!)
    eye_srgb = np.zeros((eye_d["verts"].shape[0], 3), dtype=np.float32)
    eye_srgb[:] = pal["sclera"]
    eye_srgb[eye_d["mask_iris"]] = pal["iris"]
    eye_srgb[eye_d["mask_pupil"]] = pal["pupil"]

    eye_bl = gnm_to_blender_coords(eye_d["verts"])
    eye_obj = build_blender_mesh_obj(f"{role}_eyes", eye_bl, eye_d["tris"], bone_names, eye_d["weights"], eye_srgb)
    # Tag sclera vs iris/pupil before light eyeball decimation so AO keeps iris/pupil pure & bright
    add_bool_vg(eye_obj, "_m_iris", eye_d["mask_iris"] | eye_d["mask_pupil"])
    add_bool_vg(eye_obj, "_m_pupil", eye_d["mask_pupil"])

    bpy.context.view_layer.objects.active = eye_obj
    edec = eye_obj.modifiers.new(name="DecimateEyes", type="DECIMATE")
    edec.decimate_type = "COLLAPSE"
    edec.ratio = eye_decimate_ratio
    bpy.ops.object.modifier_apply(modifier=edec.name)
    bm_e = bmesh.new()
    bm_e.from_mesh(eye_obj.data)
    bmesh.ops.triangulate(bm_e, faces=bm_e.faces)
    bm_e.to_mesh(eye_obj.data)
    bm_e.free()
    eye_obj.data.update()

    # Re-apply crisp sclera/iris/pupil colors ONLY on eyeball vertices!
    m_iris_e = extract_mask_from_vg(eye_obj, "_m_iris", 0.40)
    m_pupil_e = extract_mask_from_vg(eye_obj, "_m_pupil", 0.40)
    for tmp_vg in ("_m_iris", "_m_pupil"):
        if tmp_vg in eye_obj.vertex_groups:
            eye_obj.vertex_groups.remove(eye_obj.vertex_groups[tmp_vg])
    ecol_layer = eye_obj.data.color_attributes["Col"]
    e_flag = np.ones(len(eye_obj.data.vertices), dtype=np.int8)  # 1=sclera, 2=iris/pupil
    for i in range(len(eye_obj.data.vertices)):
        if m_pupil_e[i]:
            rgb = srgb_to_linear(pal["pupil"])
            e_flag[i] = 2
        elif m_iris_e[i]:
            rgb = srgb_to_linear(pal["iris"])
            e_flag[i] = 2
        else:
            rgb = srgb_to_linear(pal["sclera"])
        ecol_layer.data[i].color = (rgb[0], rgb[1], rgb[2], 1.0)

    eye_vc = len(eye_obj.data.vertices)
    eye_tc = len(eye_obj.data.polygons)

    # 3. Extra sculpted hair volume (protagonist subtle crown volume; pedestrian sleek back bun!)
    head_bl = Vector(bones_bl[bone_names.index("head")].tolist())
    if role == "protagonist":
        hv, hf = create_protagonist_crown_tuft_bmesh(head_bl)
    else:
        hv, hf = create_pedestrian_bun_bmesh(head_bl)

    hair_mesh = bpy.data.meshes.new(f"{role}_hair_extra_mesh")
    hair_mesh.from_pydata([v[:] for v in hv], [], hf)
    hair_mesh.update()
    for p in hair_mesh.polygons:
        p.use_smooth = True
    hcol_attr = hair_mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    lin_hair = srgb_to_linear(pal["hair_hi"] if role == "protagonist" else pal["hair"])
    hcols = np.empty((len(hair_mesh.vertices), 4), dtype=np.float32)
    hcols[:, 0] = lin_hair[0]; hcols[:, 1] = lin_hair[1]; hcols[:, 2] = lin_hair[2]; hcols[:, 3] = 1.0
    hcol_attr.data.foreach_set("color", hcols.ravel())
    hair_mesh.color_attributes.active_color = hcol_attr
    hair_mesh.color_attributes.render_color_index = 0

    hair_obj = bpy.data.objects.new(f"{role}_hair_extra", hair_mesh)
    bpy.context.collection.objects.link(hair_obj)
    vg_hh = hair_obj.vertex_groups.new(name="head")
    vg_hh.add(list(range(len(hair_mesh.vertices))), 1.0, "REPLACE")
    hair_vc = len(hair_mesh.vertices)
    hair_tc = len(hair_mesh.polygons)

    # 3b. Crisp BVH-fitted 3D Eyebrow Ribbons (40 tris total, zero vertex-color smear!)
    bm_body_bvh = bmesh.new()
    bm_body_bvh.from_mesh(body_obj.data)
    bm_body_bvh.verts.ensure_lookup_table()
    bm_body_bvh.faces.ensure_lookup_table()
    bm_body_bvh.normal_update()
    face_bvh = BVHTree.FromBMesh(bm_body_bvh, epsilon=0.0002)

    brow_verts = []
    brow_faces = []
    n_seg = 6
    for ec in eye_centers:
        ex, ey, ez = float(ec[0]), float(ec[1]), float(ec[2])
        side_sign = 1.0 if ex >= hc[0] else -1.0
        half_w = 0.0205 if role == "protagonist" else 0.0175
        dy_base = 0.0195 if role == "protagonist" else 0.0185
        arch_amp = 0.0032 if role == "protagonist" else 0.0038
        thick_mid = 0.0028 if role == "protagonist" else 0.0021
        base_idx = len(brow_verts)
        for s_i in range(n_seg + 1):
            u = -1.0 + 2.0 * (s_i / n_seg)  # -1..1 inner/outer
            # Slight inner-to-outer taper (thicker near nose bridge, tapered tail)
            outer_u = u * side_sign  # -1 = inner, +1 = outer
            taper = max(0.30, 1.0 - 0.65 * max(0.0, outer_u) ** 1.6 - 0.25 * max(0.0, -outer_u) ** 2.0)
            half_t = thick_mid * taper
            px_gnm = ex + u * half_w
            py_mid = ey + dy_base + arch_amp * (1.0 - ((outer_u - 0.18) ** 2))
            for y_off in (-half_t, +half_t):
                py_gnm = py_mid + y_off
                # Convert to Blender coords: (x, -z, y); cast from in front (-Y) toward +Y onto face!
                ray_o = Vector((px_gnm, -(ez + 0.08), py_gnm))
                loc, nrm, _, _ = face_bvh.ray_cast(ray_o, Vector((0.0, 1.0, 0.0)), 0.16)
                if loc is not None:
                    brow_verts.append(loc + nrm.normalized() * 0.0014)
                else:
                    brow_verts.append(Vector((px_gnm, -(ez + 0.012), py_gnm)))
        for s_i in range(n_seg):
            a = base_idx + s_i * 2
            b = a + 1
            c = a + 2
            d_i = a + 3
            # Outward winding facing -Y (front)
            brow_faces.append((a, c, b))
            brow_faces.append((b, c, d_i))
    bm_body_bvh.free()

    brow_mesh = bpy.data.meshes.new(f"{role}_brows_mesh")
    brow_mesh.from_pydata([v[:] for v in brow_verts], [], brow_faces)
    bm_br = bmesh.new()
    bm_br.from_mesh(brow_mesh)
    bmesh.ops.recalc_face_normals(bm_br, faces=bm_br.faces)
    # Ensure front-facing normal toward -Y in Blender
    for f in bm_br.faces:
        if f.normal.y > 0.0:
            f.normal_flip()
    bm_br.to_mesh(brow_mesh)
    bm_br.free()
    brow_mesh.update()
    for p in brow_mesh.polygons:
        p.use_smooth = True
    br_col_attr = brow_mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    lin_brow = srgb_to_linear(pal["brow"])
    br_cols = np.empty((len(brow_mesh.vertices), 4), dtype=np.float32)
    br_cols[:, 0] = lin_brow[0]; br_cols[:, 1] = lin_brow[1]; br_cols[:, 2] = lin_brow[2]; br_cols[:, 3] = 1.0
    br_col_attr.data.foreach_set("color", br_cols.ravel())
    brow_mesh.color_attributes.active_color = br_col_attr
    brow_mesh.color_attributes.render_color_index = 0

    brow_obj = bpy.data.objects.new(f"{role}_brows", brow_mesh)
    bpy.context.collection.objects.link(brow_obj)
    brow_obj.vertex_groups.new(name="head").add(list(range(len(brow_mesh.vertices))), 1.0, "REPLACE")
    brow_vc = len(brow_mesh.vertices)
    brow_tc = len(brow_mesh.polygons)

    # 3c. Crisp BVH-fitted 3D tailored turtleneck V-panel & structured lapels for protagonist!
    # Eliminates Gouraud blurry black oval across the sternum and copies exact nearest-vertex skin weights.
    lapel_objs = []
    lapel_vc = 0
    lapel_tc = 0
    if role == "protagonist":
        H_p = meta["H"]
        bm_ch = bmesh.new()
        bm_ch.from_mesh(body_obj.data)
        bm_ch.verts.ensure_lookup_table()
        bm_ch.faces.ensure_lookup_table()
        bm_ch.normal_update()
        chest_bvh = BVHTree.FromBMesh(bm_ch, epsilon=0.0002)

        # Precompute body positions & bone weights for instant nearest-vertex weight transfer
        body_cos = np.array([v.co[:] for v in body_obj.data.vertices], dtype=np.float32)
        body_w_all = extract_vertex_group_weights(body_obj, bone_names)

        def snap_chest(px_gnm, py_gnm, offset_n=0.0020):
            ray_o = Vector((px_gnm, -0.35, py_gnm))
            loc, nrm, _, _ = chest_bvh.ray_cast(ray_o, Vector((0.0, 1.0, 0.0)), 0.50)
            if loc is not None:
                nn = nrm.normalized()
                if nn.y > 0.0:
                    nn = -nn
                return loc + nn * offset_n
            return Vector((px_gnm, -0.145, py_gnm))

        def make_panel_obj(pname, verts_list, faces_list, col_srgb, tag_group=None):
            m = bpy.data.meshes.new(f"{pname}_mesh")
            m.from_pydata([v[:] for v in verts_list], [], faces_list)
            bm_p = bmesh.new()
            bm_p.from_mesh(m)
            bmesh.ops.recalc_face_normals(bm_p, faces=bm_p.faces)
            for f in bm_p.faces:
                if f.normal.y > 0.0:
                    f.normal_flip()
            bm_p.to_mesh(m)
            bm_p.free()
            m.update()
            for p in m.polygons:
                p.use_smooth = True
            ca = m.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
            lc = srgb_to_linear(col_srgb)
            arr = np.empty((len(m.vertices), 4), dtype=np.float32)
            arr[:, 0] = lc[0]; arr[:, 1] = lc[1]; arr[:, 2] = lc[2]; arr[:, 3] = 1.0
            ca.data.foreach_set("color", arr.ravel())
            m.color_attributes.active_color = ca
            m.color_attributes.render_color_index = 0
            o = bpy.data.objects.new(pname, m)
            bpy.context.collection.objects.link(o)
            # Transfer normalized skin weights from nearest body vertex so panels bend seamlessly!
            vgs = {bn: o.vertex_groups.new(name=bn) for bn in bone_names}
            for vi, v in enumerate(m.vertices):
                dists = np.sum((body_cos - np.array(v.co[:], dtype=np.float32)) ** 2, axis=1)
                nearest = int(np.argmin(dists))
                ws = body_w_all[:, nearest]
                nz = np.where(ws > 1e-3)[0]
                if len(nz) == 0:
                    vgs["spine_3"].add([vi], 1.0, "REPLACE")
                else:
                    s_w = float(ws[nz].sum())
                    for bi in nz:
                        vgs[bone_names[bi]].add([vi], float(ws[bi] / s_w), "REPLACE")
            if tag_group:
                o.vertex_groups.new(name=tag_group).add(list(range(len(m.vertices))), 1.0, "REPLACE")
            return o, len(m.vertices), len(m.polygons)

        # Tailored narrow V-neck opening: button apex at 0.655H -> collarbone opening at 0.842H
        y_bot = 0.655 * H_p
        y_top = 0.842 * H_p
        n_rows = 10
        def v_half_w(t):
            # Slim tailored V (0.008m at bottom -> 0.056m at collar)
            return 0.008 + 0.048 * (t ** 0.92)

        # A) Charcoal knit turtleneck V-insert (smooth curve with comfortable clearance over sternum!)
        kn_verts, kn_faces = [], []
        for r in range(n_rows + 1):
            t = r / n_rows
            yy = y_bot + t * (y_top - y_bot)
            hw = v_half_w(t) + 0.006  # tuck cleanly under lapel inner edges
            kn_verts.append(snap_chest(-hw, yy, 0.0058))
            kn_verts.append(snap_chest(0.0, yy, 0.0074))
            kn_verts.append(snap_chest(+hw, yy, 0.0058))
        for r in range(n_rows):
            b0 = r * 3
            b1 = b0 + 3
            kn_faces.append((b0, b1, b0 + 1))
            kn_faces.append((b0 + 1, b1, b1 + 1))
            kn_faces.append((b0 + 1, b1 + 1, b0 + 2))
            kn_faces.append((b0 + 2, b1 + 1, b1 + 2))
        knit_obj, kv, kt = make_panel_obj("protagonist_knit_v", kn_verts, kn_faces, pal["knit"])
        lapel_objs.append(knit_obj)
        lapel_vc += kv; lapel_tc += kt

        # B) Crisp structured left & right dark wool coat lapels (clean step outside knit panel!)
        for side_sign, sname in ((-1.0, "R"), (1.0, "L")):
            lp_verts, lp_faces = [], []
            for r in range(n_rows + 1):
                t = r / n_rows
                yy = y_bot + t * (y_top - y_bot)
                inner_x = side_sign * v_half_w(t)
                lw = 0.012 + 0.036 * math.sin(min(1.0, t * 1.15) * math.pi * 0.65)
                if t > 0.78:
                    lw *= 0.86
                outer_x = inner_x + side_sign * lw
                p_in = snap_chest(inner_x, yy, 0.0102)
                p_out = snap_chest(outer_x, yy, 0.0060)
                if side_sign < 0:
                    lp_verts.append(p_out)
                    lp_verts.append(p_in)
                else:
                    lp_verts.append(p_in)
                    lp_verts.append(p_out)
            for r in range(n_rows):
                a = r * 2
                lp_faces.append((a, a + 2, a + 1))
                lp_faces.append((a + 1, a + 2, a + 3))
            l_obj, lv, lt = make_panel_obj(f"protagonist_lapel_{sname}", lp_verts, lp_faces, pal["lapel"])
            lapel_objs.append(l_obj)
            lapel_vc += lv; lapel_tc += lt

        # C) Tiny dark horn button right below the lapel V apex
        btn_center = snap_chest(0.0, y_bot - 0.014, 0.0085)
        btn_bm = bmesh.new()
        bmesh.ops.create_cone(btn_bm, cap_ends=True, cap_tris=True, segments=8, radius1=0.0085, radius2=0.0085, depth=0.004)
        for v in btn_bm.verts:
            # Rotate cylinder axis from Z to Y (forward)
            v.co = Vector((btn_center.x + v.co.x, btn_center.y + v.co.z, btn_center.z + v.co.y))
        btn_bm.verts.ensure_lookup_table(); btn_bm.faces.ensure_lookup_table()
        bv_list = [v.co.copy() for v in btn_bm.verts]
        bf_list = [[v.index for v in f.verts] for f in btn_bm.faces]
        btn_bm.free()
        btn_obj, btv, btt = make_panel_obj("protagonist_button", bv_list, bf_list, pal["shoe"])
        lapel_objs.append(btn_obj)
        lapel_vc += btv; lapel_tc += btt

        bm_ch.free()

    # Join body + eyeballs + extra hair + brows (+ protagonist V-knit/lapels) into a single clean SkinnedMesh
    body_obj.vertex_groups.new(name="_tag_eye_sclera")
    body_obj.vertex_groups.new(name="_tag_eye_iris")
    body_obj.vertex_groups.new(name="_tag_hair_extra")
    eye_s_idx = np.where(e_flag == 1)[0].tolist()
    eye_i_idx = np.where(e_flag == 2)[0].tolist()
    if eye_s_idx:
        eye_obj.vertex_groups.new(name="_tag_eye_sclera").add(eye_s_idx, 1.0, "REPLACE")
    if eye_i_idx:
        eye_obj.vertex_groups.new(name="_tag_eye_iris").add(eye_i_idx, 1.0, "REPLACE")
    hair_obj.vertex_groups.new(name="_tag_hair_extra").add(list(range(hair_vc)), 1.0, "REPLACE")
    brow_obj.vertex_groups.new(name="_tag_eye_iris").add(list(range(brow_vc)), 1.0, "REPLACE")

    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    eye_obj.select_set(True)
    hair_obj.select_set(True)
    brow_obj.select_set(True)
    for lo in lapel_objs:
        lo.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.join()

    obj = body_obj
    total_verts = len(obj.data.vertices)
    total_tris = len(obj.data.polygons)
    print(
        f"  [{role}] body: {body_vc}v/{body_tc}t, eyes: {eye_vc}v/{eye_tc}t, "
        f"hair_extra: {hair_vc}v/{hair_tc}t, brows: {brow_vc}v/{brow_tc}t, "
        f"lapels: {lapel_vc}v/{lapel_tc}t -> total: {total_verts}v/{total_tris}t"
    )

    is_eye_sclera = extract_mask_from_vg(obj, "_tag_eye_sclera", 0.5)
    is_eye_iris = extract_mask_from_vg(obj, "_tag_eye_iris", 0.5)
    is_hair_extra = extract_mask_from_vg(obj, "_tag_hair_extra", 0.5)
    for tname in ("_tag_eye_sclera", "_tag_eye_iris", "_tag_hair_extra"):
        if tname in obj.vertex_groups:
            obj.vertex_groups.remove(obj.vertex_groups[tname])

    # Clamp feet strictly at floor y = 0 (Blender z = 0)
    for v in obj.data.vertices:
        if v.co.z < 0.0:
            v.co.z = 0.0
    obj.data.update()

    # Ensure every vertex has non-zero skin weights
    vg_hips = obj.vertex_groups.get("hips")
    for vi in range(total_verts):
        v = obj.data.vertices[vi]
        if sum(g.weight for g in v.groups) < 1e-5:
            vg_hips.add([vi], 1.0, "REPLACE")

    # 4. Bake 28-ray hemispherical self-Ambient Occlusion into linear `Col`
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    bvh = BVHTree.FromBMesh(bm, epsilon=0.0005)

    col_layer = obj.data.color_attributes["Col"]
    for vi in range(total_verts):
        if is_eye_iris[vi]:
            # Keep iris & pupil vivid and crisp
            continue
        v = bm.verts[vi]
        n = v.normal
        if n.length < 1e-5:
            continue
        up = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        t1 = n.cross(up).normalized()
        t2 = n.cross(t1).normalized()
        origin = v.co + n * 0.004

        hits = 0.0
        for dx, dy, dz in HEMI_DIRS:
            ray_dir = (t1 * dx + t2 * dy + n * dz).normalized()
            loc, _, _, dist = bvh.ray_cast(origin, ray_dir, 0.28)
            if loc is not None:
                hits += 1.0 - (dist / 0.28) * 0.45

        raw_ao = 1.0 - (hits / len(HEMI_DIRS)) * 0.62
        if is_eye_sclera[vi]:
            ao = max(0.88, raw_ao)
        elif is_hair_extra[vi]:
            ao = max(0.68, raw_ao)
        else:
            ao = max(0.46, raw_ao)
        c = col_layer.data[vi].color
        col_layer.data[vi].color = (c[0] * ao, c[1] * ao, c[2] * ao, 1.0)
    bm.free()

    obj.data.color_attributes.active_color = col_layer
    obj.data.color_attributes.render_color_index = 0

    # 5. Principled BSDF Material reading `Col` -> Base Color
    mat = bpy.data.materials.new(name=f"{role}_pbr_mat")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.72 if role == "protagonist" else 0.62
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.28

    vc_node = nodes.new(type="ShaderNodeVertexColor")
    vc_node.layer_name = "Col"
    links.new(vc_node.outputs["Color"], bsdf.inputs["Base Color"])
    obj.data.materials.append(mat)

    # 6. Create 20-Bone Blender Armature & Parent
    arm_data = bpy.data.armatures.new(f"{role}_armature_data")
    arm_obj = bpy.data.objects.new(f"{role}_armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    children_map = {i: [] for i in range(len(bone_names))}
    for i, p in enumerate(bone_parents):
        if p >= 0:
            children_map[p].append(i)

    edit_bones = []
    for i, b_name in enumerate(bone_names):
        eb = arm_data.edit_bones.new(b_name)
        head_co = Vector(bones_bl[i].tolist())
        eb.head = head_co
        kids = children_map[i]
        if len(kids) == 1:
            tail_co = Vector(bones_bl[kids[0]].tolist())
            if (tail_co - head_co).length < 0.03:
                tail_co = head_co + Vector((0.0, 0.0, 0.08))
        elif "head" in b_name:
            tail_co = head_co + Vector((0.0, 0.0, 0.16))
        elif "hand" in b_name:
            tail_co = head_co + Vector((0.0, 0.0, -0.09))
        elif "foot" in b_name:
            tail_co = head_co + Vector((0.0, -0.12, -0.03))
        else:
            tail_co = head_co + Vector((0.0, 0.0, 0.10))
        eb.tail = tail_co
        eb.roll = 0.0
        edit_bones.append(eb)

    for i, p in enumerate(bone_parents):
        if p >= 0:
            edit_bones[i].parent = edit_bones[p]
            edit_bones[i].use_connect = False

    bpy.ops.object.mode_set(mode="OBJECT")
    obj.parent = arm_obj
    arm_mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = arm_obj

    # 7. Export compact binary glTF 2.0 (.glb)
    os.makedirs(os.path.dirname(out_glb_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_skins=True,
        export_all_influences=False,
        export_animations=False,
    )
    sz_kb = os.path.getsize(out_glb_path) / 1024.0
    print(
        f"[Blender 4.0.2] Exported {role}: {total_verts} verts, {total_tris} tris, "
        f"{len(bone_names)} bones -> {out_glb_path} ({sz_kb:.1f} KB)"
    )


def main():
    only = None
    if "--only" in sys.argv:
        idx = sys.argv.index("--only")
        if idx + 1 < len(sys.argv):
            only = sys.argv[idx + 1].strip().lower()

    if only in (None, "protagonist"):
        build_and_export_glb(
            os.path.join(GNM_DIR, "protagonist.npz"),
            role="protagonist",
            out_glb_path=os.path.join(MODELS_OUT, "protagonist_gnm.glb"),
            body_decimate_ratio=0.10,
            eye_decimate_ratio=0.35,
        )
    if only in (None, "pedestrian"):
        build_and_export_glb(
            os.path.join(GNM_DIR, "pedestrian.npz"),
            role="pedestrian",
            out_glb_path=os.path.join(MODELS_OUT, "pedestrian_gnm.glb"),
            body_decimate_ratio=0.065,
            eye_decimate_ratio=0.30,
        )


if __name__ == "__main__":
    main()
