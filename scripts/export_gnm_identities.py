#!/usr/bin/env python3
"""
Generates realistic 3D human meshes, anatomical vertex masks, and collapsed 20-bone
game skinning weights using Google GNM Body v4 (https://github.com/google/GNM).
Outputs /tmp/gnm_export/protagonist.npz and /tmp/gnm_export/pedestrian.npz for Blender 4.0.
"""

import os
import numpy as np
from gnm.shape import gnm_numpy, gnm_utils

OUT_DIR = "/tmp/gnm_export"

# 20 core humanoid bones for mobile-friendly real-time WebGL skinning
KEEP_BONES = [
    "hips",
    "spine_1",
    "spine_2",
    "spine_3",
    "neck",
    "head",
    "right_shoulder",
    "right_arm",
    "right_elbow",
    "right_hand",
    "left_shoulder",
    "left_arm",
    "left_elbow",
    "left_hand",
    "right_leg",
    "right_knee",
    "right_foot",
    "left_leg",
    "left_knee",
    "left_foot",
]


def export_character(gnm_full, gnm_collapsed, name: str, seed: int, height_scale: float, build_bias: float, arm_adduct: float):
    rng = np.random.default_rng(seed)
    id_map = gnm_utils.region_to_component_indices_map(gnm_utils.BasisType.IDENTITY, gnm_full)

    identity = np.zeros(gnm_full.identity_dim, dtype=np.float32)

    # Sample subtle, natural correlated skeletal & facial proportions
    skel_idx = id_map["skel"]
    z_skel = rng.standard_normal(len(skel_idx)).astype(np.float32) * 0.35
    identity[skel_idx] = z_skel @ gnm_full.skeletal_pca_mapping

    body_idx = id_map["body"]
    z_body = rng.standard_normal(len(body_idx)).astype(np.float32) * 0.45
    z_body[0] = build_bias
    identity[body_idx] = z_body

    face_idx = id_map["face"]
    identity[face_idx] = rng.standard_normal(len(face_idx)).astype(np.float32) * 0.55

    expression = np.zeros(gnm_full.expression_dim, dtype=np.float32)

    # Pose from 45-deg A-pose into natural relaxed standing tailoring pose using GNM's 88-joint swing-twist rig!
    jnames = list(gnm_full.joint_names)
    world_rot = np.zeros((gnm_full.num_joints, 3), dtype=np.float32)
    world_rot[jnames.index("right_arm"), 2] = +arm_adduct
    world_rot[jnames.index("left_arm"), 2] = -arm_adduct
    # Slight natural elbow flexion
    world_rot[jnames.index("right_elbow"), 0] = -0.08
    world_rot[jnames.index("left_elbow"), 0] = -0.08

    # Natural relaxed finger curl so hands don't look stiffly splayed
    for side, sign in [("right", -1.0), ("left", +1.0)]:
        for finger in ("index", "middle", "ring", "pinky"):
            for seg in (1, 2, 3):
                j_idx = jnames.index(f"{side}_hand_{finger}_{seg}")
                world_rot[j_idx, 2] = sign * 0.16

    bone_rot = gnm_full.world_aligned_to_bone_aligned_rotations(world_rot)
    verts = np.asarray(gnm_full(identity=identity, expression=expression, rotations=bone_rot), dtype=np.float32)

    # Ground feet precisely at y = 0.0 and apply target stature scale
    verts[:, 1] -= verts[:, 1].min()
    cur_h = verts[:, 1].max()
    scale = height_scale / cur_h
    verts *= scale

    # Compute posed 64 joint centers directly from GNM's joint_regressor
    joints_64 = np.asarray(gnm_full.joint_regressor @ verts, dtype=np.float32)

    # Collapse 64-joint skinning weights (64, V) onto KEEP_BONES (20, V)
    raw_weights = np.asarray(gnm_collapsed.skinning_weights, dtype=np.float32)  # (64, V)
    parents_64 = list(gnm_collapsed.joint_parent_indices)
    keep_index_map = {bn: i for i, bn in enumerate(KEEP_BONES)}

    collapsed_w = np.zeros((len(KEEP_BONES), verts.shape[0]), dtype=np.float32)
    for j64_idx, j64_name in enumerate(jnames):
        # Walk up parent chain until hitting a kept bone
        cur = j64_idx
        while cur >= 0 and jnames[cur] not in keep_index_map:
            cur = parents_64[cur]
        target_k = keep_index_map[jnames[cur]] if cur >= 0 else 0
        collapsed_w[target_k] += raw_weights[j64_idx]

    # Normalize per-vertex weights
    w_sum = np.maximum(collapsed_w.sum(axis=0, keepdims=True), 1e-6)
    collapsed_w /= w_sum

    keep_joint_pos = np.array([joints_64[jnames.index(bn)] for bn in KEEP_BONES], dtype=np.float32)
    keep_parents = []
    for bn in KEEP_BONES:
        p64 = parents_64[jnames.index(bn)]
        while p64 >= 0 and jnames[p64] not in keep_index_map:
            p64 = parents_64[p64]
        keep_parents.append(keep_index_map[jnames[p64]] if p64 >= 0 else -1)

    # Extract anatomical vertex group masks
    vg_names = list(gnm_full.vertex_group_names)
    vgs = np.asarray(gnm_full.vertex_groups, dtype=np.float32)  # (G, V)

    def vg(gname):
        return vgs[vg_names.index(gname)] > 0.35

    mask_mouth_hidden = vg("teeth") | vg("gums") | vg("tongue") | vg("mouth_sock") | vg("eye_exteriors")
    mask_sclera = vg("scleras")
    mask_iris = vg("irises")
    mask_pupil = vg("pupils")
    mask_brow = vg("left_brow_region") | vg("right_brow_region")
    mask_lip = vg("upper_lip") | vg("lower_lip")
    mask_head = vg("head")
    mask_hand = vg("left_hand") | vg("right_hand")
    mask_feet = vg("feet_bases")

    # Filter out hidden internal oral-cavity & outer cornea-shell triangles to save 4,500+ triangles
    tris = np.asarray(gnm_full.triangles, dtype=np.int32)
    tri_hidden = mask_mouth_hidden[tris[:, 0]] | mask_mouth_hidden[tris[:, 1]] | mask_mouth_hidden[tris[:, 2]]
    clean_tris = tris[~tri_hidden]

    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f"{name}.npz")
    np.savez_compressed(
        out_path,
        verts=verts,
        tris=clean_tris,
        bone_names=np.array(KEEP_BONES),
        bone_parents=np.array(keep_parents, dtype=np.int32),
        bone_positions=keep_joint_pos,
        weights=collapsed_w,  # (20, V)
        mask_sclera=mask_sclera,
        mask_iris=mask_iris,
        mask_pupil=mask_pupil,
        mask_brow=mask_brow,
        mask_lip=mask_lip,
        mask_head=mask_head,
        mask_hand=mask_hand,
        mask_feet=mask_feet,
    )
    print(f"Exported GNM {name}: {verts.shape[0]} verts, {clean_tris.shape[0]} clean tris, height={verts[:,1].max():.3f}m -> {out_path}")


def main():
    print("Loading Google GNM Body v4...")
    gnm_full = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4,
        variant=gnm_numpy.GNMVariant.BODY,
    )
    gnm_collapsed = gnm_full.without_helper_joints()

    # 1. Protagonist: 1.76m urban brown-overcoat walker
    export_character(
        gnm_full,
        gnm_collapsed,
        name="protagonist",
        seed=42,
        height_scale=1.76,
        build_bias=0.25,
        arm_adduct=0.56,
    )

    # 2. Pedestrian: 1.63m quilted puffer-jacket walker
    export_character(
        gnm_full,
        gnm_collapsed,
        name="pedestrian",
        seed=108,
        height_scale=1.63,
        build_bias=-0.35,
        arm_adduct=0.58,
    )


if __name__ == "__main__":
    main()
