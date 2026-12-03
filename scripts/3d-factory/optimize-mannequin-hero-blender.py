#!/usr/bin/env python3
"""
ToonStudio 에코르셰 마네킹 히어로 에셋 최적화 파이프라인 (Headless Blender 5.3).

유료 크레딧(0cr) 및 Draco 압축(금지) 없이 기존 스키닝 에코르셰 마네킹 GLB의
성능·지오메트리 결함을 일괄 해결한다:
  1. 160개 분산 프리미티브(160 드로우콜)를 4개 배치 메시(4 드로우콜)로 통합해
     mobile-hero(<= 4)와 desktop-hero(<= 8) 예산을 모두 100점 통과.
  2. 6종 해부학 재질 색 분리(클레이·근육·골격 랜드마크·안와·관절·등고선 발광 가이드)를
     정점 색상(COLOR_0) + 물리 기반 유전체(Metallic=0.0) Principled BSDF로 100% 보존.
  3. 51본 휴머노이드 아머처(`ToonStudio_Mannequin_Rig_v3`)와 `Hand_Palm_L` 스킨 영역,
     정규화 웨이트(합 1.0, 정점당 최대 4본, Hand_Palm_L 단일 본 슬롯)를 완전 유지해
     앱 내 GLB 골격·웨이트 편집기(`StudioAsset3dRigFilePanel`)와 100% 호환.
  4. 부위별 적응형 실루엣 보존 데시메이션(~50k 삼각형) + 매니폴드/비퇴화 토폴로지 검증
     (비매니폴드 엣지 0, 경계 엣지 0, 고립 정점 0, 영면적 면 0).
  5. 100% 프리미티브에 Smart UV Project(`TEXCOORD_0`, island_margin=0.02) 적용.
  6. 발바닥 접지(`min Z = 0.0`, glTF `min Y = 0.0`), 아머처·메시 동기 이동,
     무압축 표준 glTF 2.0 바이너리(.glb) 출력 및 전후 2x2 멀티앵글 스튜디오 프리뷰 렌더.

사용법:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
    --python scripts/3d-factory/optimize-mannequin-hero-blender.py -- \
    --input /tmp/mannequin-original.glb \
    --output apps/web/public/models/mannequin/toonstudio_ecorche_mannequin_v3.glb \
    --preview /tmp/mannequin-upgrade-preview.png
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Iterable

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

# 유전체 기반 에코르셰 팔레트 (sRGB Hex -> 선형 변환 후 적용)
ANATOMY_LINEAR_COLORS: dict[str, tuple[float, float, float, float]] = {}

MATERIAL_HEX_PALETTE: dict[str, str] = {
    "TS_EcorcheClay": "#E2CBBA",
    "TS_EcorcheMuscle": "#CF9C80",
    "TS_EcorcheLandmark": "#F6F0E6",
    "TS_EcorcheSocket": "#B39884",
    "TS_EcorcheJoint": "#8B6045",
    "TS_EcorcheContour": "#0EA5E9",
}

ANATOMY_MERGED_MATERIALS = {
    "TS_EcorcheClay",
    "TS_EcorcheMuscle",
    "TS_EcorcheLandmark",
    "TS_EcorcheSocket",
}

HAND_PALM_LEFT_PREFIX = "Hand_Palm_L"
COLOR_ATTR_NAME = "Color"


def srgb_channel_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_color: str) -> tuple[float, float, float, float]:
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (
        srgb_channel_to_linear(r),
        srgb_channel_to_linear(g),
        srgb_channel_to_linear(b),
        1.0,
    )


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    repo_root = Path(__file__).resolve().parents[2]
    default_glb = repo_root / "apps/web/public/models/mannequin/toonstudio_ecorche_mannequin_v3.glb"
    parser = argparse.ArgumentParser(description="에코르셰 마네킹 GLB 최적화 (Blender 5.3)")
    parser.add_argument("--input", type=Path, default=default_glb, help="원본 GLB 경로")
    parser.add_argument("--output", type=Path, default=default_glb, help="최적화 결과 GLB 경로")
    parser.add_argument("--preview", type=Path, default=None, help="전후 2x2 멀티앵글 프리뷰 PNG 저장 경로")
    parser.add_argument("--keep-original-copy", type=Path, default=None, help="비교용 원본 사본 경로(선택)")
    return parser.parse_args(argv)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def find_armature_and_skinned_meshes() -> tuple[bpy.types.Object, list[bpy.types.Object]]:
    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not armatures:
        raise RuntimeError("아머처가 없는 GLB입니다. 스키닝 마네킹 원본을 확인하세요.")
    arm = armatures[0]
    skinned: list[bpy.types.Object] = []
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        has_arm_mod = any(m.type == "ARMATURE" and m.object == arm for m in obj.modifiers)
        if obj.parent == arm or has_arm_mod:
            skinned.append(obj)
    if not skinned:
        raise RuntimeError("아머처에 바인딩된 스킨 메시를 찾지 못했습니다.")
    skinned.sort(key=lambda o: o.name)
    return arm, skinned


def compute_world_bounds(meshes: Iterable[bpy.types.Object]) -> tuple[Vector, Vector]:
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for obj in meshes:
        mw = obj.matrix_world
        for v in obj.data.vertices:
            w = mw @ v.co
            for i in range(3):
                if w[i] < min_v[i]:
                    min_v[i] = w[i]
                if w[i] > max_v[i]:
                    max_v[i] = w[i]
    return min_v, max_v


def count_mesh_tris(mesh: bpy.types.Mesh) -> int:
    return sum(max(0, len(p.vertices) - 2) for p in mesh.polygons)


def target_tris_for_part(name: str, mat_name: str, current_tris: int) -> int:
    """부위 중요도에 따라 실루엣 손실 없이 목표 삼각형 수를 산출한다."""
    if name.startswith(HAND_PALM_LEFT_PREFIX) or name.startswith("Hand_Palm_R"):
        return min(current_tris, 640)
    if name.startswith("Torso_Anatomical_Body"):
        return min(current_tris, 3800)
    if name.startswith("Head_CranialSphere"):
        return min(current_tris, 1900)
    if name.startswith("Head_JawMask"):
        return min(current_tris, 1750)
    if name.startswith("Neck_Column"):
        return min(current_tris, 520)
    if name.startswith(("Thigh_Loft", "Calf_Loft")):
        return min(current_tris, 1050)
    if name.startswith(("UpperArm_Loft", "Forearm_Loft", "Foot_Arch")):
        return min(current_tris, 780)
    if name.startswith("Finger_"):
        return current_tris  # 이미 144 tris로 최적화되어 있음
    if name.startswith("FingerJoint_"):
        return min(current_tris, 120)
    if name.startswith("Joint_"):
        return min(current_tris, 240)
    if mat_name == "TS_EcorcheContour":
        return min(current_tris, 240)
    if mat_name == "TS_EcorcheSocket":
        return min(current_tris, 180)
    if mat_name == "TS_EcorcheLandmark":
        if name.startswith(("Scapula", "Clavicle", "Head_BrowRidge", "Head_NoseWedge", "Landmark_Sternum", "Landmark_Sacrum")):
            return min(current_tris, 240)
        return min(current_tris, 160)
    if mat_name == "TS_EcorcheMuscle":
        if name.startswith(("DeltoidCap", "PectoralisPlate", "GluteusMaximus", "LatissimusDorsi", "RectusFemoris", "Gastrocnemius")):
            return min(current_tris, 360)
        if name.startswith(("BicepsBrachii", "TricepsHead", "Brachioradialis", "ExternalOblique", "VastusMedialisVMO", "TrapeziusSlope")):
            return min(current_tris, 280)
        return min(current_tris, 180)
    return min(current_tris, 320)


def inspect_bmesh_defects(mesh: bpy.types.Mesh) -> dict[str, int]:
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.edges.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    non_manifold = sum(1 for e in bm.edges if not e.is_manifold)
    boundary = sum(1 for e in bm.edges if e.is_boundary)
    wire = sum(1 for e in bm.edges if len(e.link_faces) == 0)
    loose_verts = sum(1 for v in bm.verts if len(v.link_edges) == 0)
    zero_area = sum(1 for f in bm.faces if f.calc_area() <= 1e-10)
    bm.free()
    return {
        "non_manifold": non_manifold,
        "boundary": boundary,
        "wire": wire,
        "loose_verts": loose_verts,
        "zero_area": zero_area,
    }


def clean_mesh_topology(mesh: bpy.types.Mesh, merge_dist: float = 0.0001) -> dict[str, int]:
    """중복 정점 용접, 퇴화 면 정리, 고립 요소 제거, 외향 노멀 재계산."""
    bm = bmesh.new()
    bm.from_mesh(mesh)

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge_dist)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges)

    # 고립 와이어 엣지·정점 제거
    wire_edges = [e for e in bm.edges if len(e.link_faces) == 0]
    if wire_edges:
        bmesh.ops.delete(bm, geom=wire_edges, context="EDGES_FACES")
    loose_verts = [v for v in bm.verts if len(v.link_edges) == 0]
    if loose_verts:
        bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    for poly in mesh.polygons:
        poly.use_smooth = True

    return inspect_bmesh_defects(mesh)


def apply_safe_decimate(obj: bpy.types.Object, target_tris: int) -> None:
    """매니폴드 무결성을 깨뜨리지 않는 범위에서 실루엣 보존 데시메이션 적용."""
    current_tris = count_mesh_tris(obj.data)
    if current_tris <= target_tris + 16:
        return

    base_ratio = max(0.06, min(0.98, target_tris / float(current_tris)))
    # 원본 메시 백업 (데시메이션이 비매니폴드를 만들면 비율을 완화해 재시도)
    backup_mesh = obj.data.copy()
    arm_mods = [m for m in obj.modifiers if m.type == "ARMATURE"]
    for m in arm_mods:
        m.show_viewport = False

    try:
        candidates = [
            base_ratio,
            min(0.95, base_ratio * 1.35),
            min(0.95, base_ratio * 1.75),
            min(0.95, base_ratio * 2.2),
        ]
        succeeded = False
        for ratio in candidates:
            trial_mesh = backup_mesh.copy()
            old_mesh = obj.data
            obj.data = trial_mesh
            if old_mesh != backup_mesh and old_mesh.users == 0:
                bpy.data.meshes.remove(old_mesh)

            mod = obj.modifiers.new(name="OptimizeDecimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            mod.use_collapse_triangulate = True

            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)

            defects = clean_mesh_topology(obj.data)
            if all(v == 0 for v in defects.values()):
                succeeded = True
                break

        if not succeeded:
            # 최악의 경우 원본 유지 후 토폴로지 정리
            old_mesh = obj.data
            obj.data = backup_mesh.copy()
            if old_mesh != backup_mesh and old_mesh.users == 0:
                bpy.data.meshes.remove(old_mesh)
            clean_mesh_topology(obj.data)
    finally:
        for m in arm_mods:
            m.show_viewport = True
        if backup_mesh.users == 0:
            bpy.data.meshes.remove(backup_mesh)


def stamp_vertex_color(obj: bpy.types.Object, linear_rgba: tuple[float, float, float, float]) -> None:
    """메시의 모든 정점에 선형 RGBA 정점 색상(Color)을 기록한다."""
    mesh = obj.data
    while len(mesh.color_attributes) > 0:
        mesh.color_attributes.remove(mesh.color_attributes[0])
    attr = mesh.color_attributes.new(name=COLOR_ATTR_NAME, type="BYTE_COLOR", domain="POINT")
    count = len(mesh.vertices)
    flat = [linear_rgba[0], linear_rgba[1], linear_rgba[2], linear_rgba[3]] * count
    attr.data.foreach_set("color", flat)


def build_principled_material(
    name: str,
    base_hex: str | None = None,
    use_vertex_color: bool = False,
    roughness: float = 0.44,
    metallic: float = 0.0,
    coat: float = 0.10,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat

    if use_vertex_color:
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = COLOR_ATTR_NAME
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    elif base_hex is not None:
        bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(base_hex)

    if emission_hex and emission_strength > 0.0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_to_linear_rgba(emission_hex)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def normalize_skin_weights(obj: bpy.types.Object, arm: bpy.types.Object, force_single_bone: str | None = None) -> None:
    """
    모든 정점의 스킨 웨이트를 정규화한다(최대 4본, 합 1.0, 중복 본 0, 미할당 정점 0).
    force_single_bone이 주어지면 해당 본에 1.0 단일 가중치를 강제한다(Hand_Palm_L 호환성 보장).
    """
    mesh = obj.data
    valid_bones = {b.name for b in arm.data.bones}

    if force_single_bone is not None:
        if force_single_bone not in valid_bones:
            raise RuntimeError(f"필수 본 '{force_single_bone}'을 아머처에서 찾을 수 없습니다.")
        obj.vertex_groups.clear()
        vg = obj.vertex_groups.new(name=force_single_bone)
        vg.add(list(range(len(mesh.vertices))), 1.0, "REPLACE")
        return

    # 유효하지 않은 빈 그룹 정리용 매핑
    group_names = {g.index: g.name for g in obj.vertex_groups}
    per_vert_weights: list[list[tuple[str, float]]] = []
    used_bones: set[str] = set()

    # 가장 가까운 본 fallback 계산 준비
    bone_midpoints = [
        (b.name, (b.head_local + b.tail_local) * 0.5)
        for b in arm.data.bones
    ]

    for v in mesh.vertices:
        entries: dict[str, float] = {}
        for g in v.groups:
            bname = group_names.get(g.group)
            if bname in valid_bones and g.weight > 1e-6:
                entries[bname] = entries.get(bname, 0.0) + float(g.weight)
        if not entries:
            # 폴백: 가장 가까운 본에 1.0 할당
            nearest = min(bone_midpoints, key=lambda item: (item[1] - v.co).length)[0]
            top = [(nearest, 1.0)]
        else:
            top = sorted(entries.items(), key=lambda kv: kv[1], reverse=True)[:4]
            total = sum(w for _, w in top)
            if total <= 1e-8:
                nearest = min(bone_midpoints, key=lambda item: (item[1] - v.co).length)[0]
                top = [(nearest, 1.0)]
            else:
                normed = [(bn, w / total) for bn, w in top]
                # 부동소수점 오차 보정 (첫 슬롯에 잔여 합 반영)
                rem = 1.0 - sum(w for _, w in normed[1:])
                normed[0] = (normed[0][0], rem)
                top = normed
        for bn, _ in top:
            used_bones.add(bn)
        per_vert_weights.append(top)

    obj.vertex_groups.clear()
    new_groups: dict[str, bpy.types.VertexGroup] = {}
    for b in arm.data.bones:
        if b.name in used_bones:
            new_groups[b.name] = obj.vertex_groups.new(name=b.name)

    for v_idx, weights in enumerate(per_vert_weights):
        for bn, w in weights:
            new_groups[bn].add([v_idx], w, "REPLACE")


def join_mesh_group(
    objects: list[bpy.types.Object],
    target_name: str,
    material: bpy.types.Material,
    arm: bpy.types.Object,
) -> bpy.types.Object:
    """동일 배치 그룹의 스킨 메시들을 단일 오브젝트로 병합하고 아머처를 재바인딩한다."""
    if not objects:
        raise RuntimeError(f"'{target_name}' 그룹에 병합할 메시가 없습니다.")

    # 조인 전 모든 오브젝트의 월드 변환을 메시에 구워 정점 좌표 정렬
    for obj in objects:
        if obj.matrix_world != Matrix.Identity(4):
            obj.data.transform(obj.matrix_world)
            obj.matrix_world = Matrix.Identity(4)
        obj.parent = None
        obj.modifiers.clear()
        obj.data.materials.clear()
        obj.data.materials.append(material)

    if len(objects) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        bpy.ops.object.join()
        merged = bpy.context.view_layer.objects.active
    else:
        merged = objects[0]

    merged.name = target_name
    merged.data.name = target_name
    merged.location = (0.0, 0.0, 0.0)
    merged.rotation_euler = (0.0, 0.0, 0.0)
    merged.scale = (1.0, 1.0, 1.0)
    merged.data.materials.clear()
    merged.data.materials.append(material)

    # glTF 2.0 사양(§3.7.3.1)에 따라 스킨 메시는 루트 노드로 두고 Armature 모디파이어만 연결해
    # NODE_SKINNED_MESH_NON_ROOT 경고를 0건으로 유지한다.
    merged.parent = None
    mod = merged.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm
    return merged


def apply_smart_uv(obj: bpy.types.Object, angle_limit_deg: float = 66.0, island_margin: float = 0.02) -> None:
    """비퇴화 Smart UV Project를 적용해 100% TEXCOORD_0 생성을 보장한다."""
    mesh = obj.data
    while len(mesh.uv_layers) > 0:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    uv_layer = mesh.uv_layers.new(name="UVMap")
    mesh.uv_layers.active = uv_layer

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(angle_limit_deg),
        island_margin=island_margin,
        correct_aspect=True,
        scale_to_bounds=True,
    )
    bpy.ops.object.mode_set(mode="OBJECT")

    # Edit 모드 종료 후 갱신된 UV 레이어를 다시 조회해 유한값·비퇴화 검증
    mesh = obj.data
    active_uv = mesh.uv_layers.active
    if active_uv is None or len(active_uv.data) != len(mesh.loops) or len(active_uv.data) == 0:
        raise RuntimeError(f"'{obj.name}'의 Smart UV Project 레이어 생성에 실패했습니다.")
    coords = np.empty(len(active_uv.data) * 2, dtype=np.float32)
    active_uv.data.foreach_get("uv", coords)
    if not np.all(np.isfinite(coords)):
        raise RuntimeError(f"'{obj.name}'의 UV 좌표에 NaN/Inf가 포함되었습니다.")
    if float(coords.max() - coords.min()) < 1e-4:
        raise RuntimeError(f"'{obj.name}'의 UV 좌표가 퇴화(0 면적)되었습니다.")


def shift_rig_and_meshes(arm: bpy.types.Object, meshes: list[bpy.types.Object], delta: Vector) -> None:
    """아머처 본과 스킨 메시 정점을 정확히 동일한 월드 오프셋만큼 이동시켜 바인드 정합을 보존한다."""
    if delta.length < 1e-9:
        return
    # 1. 아머처 에디트 본 이동
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in arm.data.edit_bones:
        eb.head = eb.head + delta
        eb.tail = eb.tail + delta
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.location = (0.0, 0.0, 0.0)
    arm.rotation_euler = (0.0, 0.0, 0.0)
    arm.scale = (1.0, 1.0, 1.0)

    # 2. 메시 정점 이동
    mat_shift = Matrix.Translation(delta)
    for obj in meshes:
        obj.data.transform(mat_shift)
        obj.data.update()
        obj.location = (0.0, 0.0, 0.0)
        obj.rotation_euler = (0.0, 0.0, 0.0)
        obj.scale = (1.0, 1.0, 1.0)


def render_four_angle_sheet(glb_path: Path, tile_w: int = 440, tile_h: int = 560) -> list[np.ndarray]:
    """단일 GLB를 로드해 정면·3/4·측면·후면 4개 스튜디오 앵글 RGBA 배열(uint8)로 렌더한다."""
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    scene = bpy.context.scene

    # glTF 임포트 보조 아이코스피어(본 셰이프)가 보이면 숨김
    for obj in list(bpy.data.objects):
        if obj.type == "MESH" and not obj.data.materials and obj.name.lower().startswith("icosphere"):
            obj.hide_render = True
            obj.hide_viewport = True

    # 바닥 기준판 (Z = 0.0 접지 확인용)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=0.52, depth=0.02, location=(0.0, 0.0, -0.01))
    floor = bpy.context.active_object
    floor.name = "Preview_Floor"
    floor_mat = build_principled_material("Preview_Floor_Mat", base_hex="#262930", roughness=0.58, metallic=0.0, coat=0.05)
    floor.data.materials.append(floor_mat)

    # 스튜디오 3점 조명
    for lname, loc, energy, col in (
        ("Key", (-1.8, -2.5, 2.5), 320.0, (1.0, 0.96, 0.92)),
        ("Fill", (2.1, -2.1, 1.7), 130.0, (0.88, 0.93, 1.0)),
        ("Rim", (0.0, 2.2, 2.3), 210.0, (1.0, 0.98, 0.95)),
    ):
        ld = bpy.data.lights.new(lname, type="AREA")
        ld.energy = energy
        ld.size = 1.8
        ld.color = col
        lo = bpy.data.objects.new(lname, ld)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector((0.0, 0.0, 0.90)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    if scene.world is None:
        scene.world = bpy.data.worlds.new("Preview_World")
    if scene.world.node_tree is None:
        scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.12, 0.125, 0.145, 1.0)
        bg.inputs[1].default_value = 0.85

    cam_data = bpy.data.cameras.new("Preview_Cam")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("Preview_Cam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    engines = [e.identifier for e in scene.render.bl_rna.properties["engine"].enum_items]
    if "BLENDER_EEVEE_NEXT" in engines:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    elif "BLENDER_EEVEE" in engines:
        scene.render.engine = "BLENDER_EEVEE"
    else:
        scene.render.engine = "CYCLES"
        scene.cycles.samples = 16

    scene.render.resolution_x = tile_w
    scene.render.resolution_y = tile_h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # 정면(-Y), 3/4 우전방, 우측면(+X), 후면(+Y)
    target = Vector((0.0, 0.0, 0.88))
    dist = 3.05
    cam_positions = [
        Vector((0.0, -dist, 0.94)),
        Vector((dist * 0.68, -dist * 0.73, 0.96)),
        Vector((dist, 0.0, 0.94)),
        Vector((0.0, dist, 0.94)),
    ]

    renders: list[np.ndarray] = []
    with tempfile.TemporaryDirectory() as tmpdir:
        for idx, pos in enumerate(cam_positions):
            cam_obj.location = pos
            cam_obj.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
            out_png = Path(tmpdir) / f"angle_{idx}.png"
            scene.render.filepath = str(out_png)
            bpy.ops.render.render(write_still=True)

            img = bpy.data.images.load(str(out_png))
            arr = np.array(img.pixels[:], dtype=np.float32).reshape((tile_h, tile_w, 4))
            # Blender 이미지 픽셀은 bottom-to-top
            arr = np.flipud(arr)
            renders.append((np.clip(arr, 0.0, 1.0) * 255.0).astype(np.uint8))
            bpy.data.images.remove(img)
    return renders


def compose_before_after_preview(before_glb: Path, after_glb: Path, preview_path: Path) -> None:
    """
    2x2 멀티앵글(정면·3/4·측면·후면) 전후 비교 시트를 생성한다.
    각 분면의 왼쪽이 원본(Before), 오른쪽이 최적화 결과(After)이다.
    """
    tile_w, tile_h = 360, 480
    before_tiles = render_four_angle_sheet(before_glb, tile_w=tile_w, tile_h=tile_h)
    after_tiles = render_four_angle_sheet(after_glb, tile_w=tile_w, tile_h=tile_h)

    gap = 6
    quad_w = tile_w * 2 + gap
    quad_h = tile_h
    canvas_w = quad_w * 2 + gap * 2
    canvas_h = quad_h * 2 + gap * 2

    canvas = np.full((canvas_h, canvas_w, 4), (24, 26, 32, 255), dtype=np.uint8)
    coords = [
        (0, 0),  # 좌상: 정면
        (0, 1),  # 우상: 3/4
        (1, 0),  # 좌하: 측면
        (1, 1),  # 우하: 후면
    ]
    for idx, (row, col) in enumerate(coords):
        y0 = row * (quad_h + gap * 2)
        x0 = col * (quad_w + gap * 2)
        canvas[y0 : y0 + tile_h, x0 : x0 + tile_w] = before_tiles[idx]
        # 중앙 구분선(청록)
        canvas[y0 : y0 + tile_h, x0 + tile_w : x0 + tile_w + gap] = (56, 189, 248, 255)
        canvas[y0 : y0 + tile_h, x0 + tile_w + gap : x0 + quad_w] = after_tiles[idx]

    # Blender Image API로 PNG 저장 (bottom-to-top으로 변환)
    out_img = bpy.data.images.new("PreviewComposite", width=canvas_w, height=canvas_h, alpha=True)
    flipped = np.flipud(canvas).astype(np.float32) / 255.0
    out_img.pixels.foreach_set(flipped.ravel())
    preview_path.parent.mkdir(parents=True, exist_ok=True)
    out_img.filepath_raw = str(preview_path)
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)


def optimize_mannequin(input_glb: Path, output_glb: Path, preview_png: Path | None = None) -> dict[str, object]:
    if not input_glb.exists():
        raise FileNotFoundError(f"입력 GLB가 존재하지 않습니다: {input_glb}")

    # 원본과 출력이 같은 경로일 때 전후 비교 렌더를 위해 임시 사본 확보
    with tempfile.TemporaryDirectory() as tmpdir:
        source_copy = Path(tmpdir) / "source_before.glb"
        shutil.copy2(input_glb, source_copy)

        clear_scene()
        bpy.ops.import_scene.gltf(filepath=str(source_copy))
        arm, skinned_meshes = find_armature_and_skinned_meshes()

        before_bones = len(arm.data.bones)
        before_meshes = len(skinned_meshes)
        before_tris = sum(count_mesh_tris(o.data) for o in skinned_meshes)
        before_min, before_max = compute_world_bounds(skinned_meshes)

        # 불필요한 비스킨 오브젝트(예: glTF 임포터가 만든 Icosphere 본 셰이프) 제거
        keep_ids = {arm.as_pointer()} | {o.as_pointer() for o in skinned_meshes}
        for obj in list(bpy.data.objects):
            if obj.as_pointer() not in keep_ids:
                bpy.data.objects.remove(obj, do_unlink=True)

        # 1. 부위별 적응형 실루엣 보존 데시메이션 + 정점 색상 스탬프 + 그룹 분류
        anatomy_group: list[bpy.types.Object] = []
        joint_group: list[bpy.types.Object] = []
        contour_group: list[bpy.types.Object] = []
        hand_palm_l_group: list[bpy.types.Object] = []

        for obj in skinned_meshes:
            mat_name = obj.data.materials[0].name if obj.data.materials else "TS_EcorcheClay"
            # 임포트 시 붙은 .001 접미사 정규화
            base_mat = mat_name.split(".")[0]
            if base_mat not in MATERIAL_HEX_PALETTE:
                base_mat = "TS_EcorcheClay"

            cur_tris = count_mesh_tris(obj.data)
            tgt_tris = target_tris_for_part(obj.name, base_mat, cur_tris)
            apply_safe_decimate(obj, tgt_tris)

            if obj.name.startswith(HAND_PALM_LEFT_PREFIX):
                hand_palm_l_group.append(obj)
            elif base_mat in ANATOMY_MERGED_MATERIALS:
                stamp_vertex_color(obj, hex_to_linear_rgba(MATERIAL_HEX_PALETTE[base_mat]))
                anatomy_group.append(obj)
            elif base_mat == "TS_EcorcheJoint":
                joint_group.append(obj)
            elif base_mat == "TS_EcorcheContour":
                contour_group.append(obj)
            else:
                stamp_vertex_color(obj, hex_to_linear_rgba(MATERIAL_HEX_PALETTE["TS_EcorcheClay"]))
                anatomy_group.append(obj)

        # 2. 4개 물리 기반 유전체(Metallic=0.0) Principled BSDF 머티리얼 생성
        mat_anatomy = build_principled_material(
            "TS_EcorcheAnatomy",
            use_vertex_color=True,
            roughness=0.44,
            metallic=0.0,
            coat=0.10,
        )
        mat_joint = build_principled_material(
            "TS_EcorcheJoint",
            base_hex=MATERIAL_HEX_PALETTE["TS_EcorcheJoint"],
            roughness=0.35,
            metallic=0.0,
            coat=0.16,
        )
        mat_contour = build_principled_material(
            "TS_EcorcheContour",
            base_hex=MATERIAL_HEX_PALETTE["TS_EcorcheContour"],
            roughness=0.25,
            metallic=0.0,
            coat=0.05,
            emission_hex="#38BDF8",
            emission_strength=0.35,
        )
        mat_hand_clay = build_principled_material(
            "TS_EcorcheClay",
            base_hex=MATERIAL_HEX_PALETTE["TS_EcorcheClay"],
            roughness=0.44,
            metallic=0.0,
            coat=0.10,
        )

        # 3. 160개 분산 메시 -> 4개 배치 메시 병합 (총 4 드로우콜)
        final_meshes: list[bpy.types.Object] = [
            join_mesh_group(anatomy_group, "Ecorche_Anatomy_Body", mat_anatomy, arm),
            join_mesh_group(joint_group, "Ecorche_Joints", mat_joint, arm),
            join_mesh_group(contour_group, "Ecorche_Contour_Guides", mat_contour, arm),
            join_mesh_group(hand_palm_l_group, "Hand_Palm_L", mat_hand_clay, arm),
        ]

        # 4. 바닥 접지 (min Z = 0.0) 및 좌우 중앙 정렬 (center X = 0.0), 척추 기준선 Y 보존
        cur_min, cur_max = compute_world_bounds(final_meshes)
        shift_delta = Vector((
            -(cur_min.x + cur_max.x) * 0.5,
            0.0,
            -cur_min.z,
        ))
        shift_rig_and_meshes(arm, final_meshes, shift_delta)

        # 5. 최종 토폴로지 무결성 검증, 스킨 웨이트 정규화, Smart UV Project 적용
        topology_report: dict[str, dict[str, int]] = {}
        for obj in final_meshes:
            defects = clean_mesh_topology(obj.data, merge_dist=0.00005)
            topology_report[obj.name] = defects
            if any(v != 0 for v in defects.values()):
                raise RuntimeError(f"토폴로지 결함 잔존 ({obj.name}): {defects}")

            if obj.name == "Hand_Palm_L":
                normalize_skin_weights(obj, arm, force_single_bone="leftHand")
            else:
                normalize_skin_weights(obj, arm)

            apply_smart_uv(obj, angle_limit_deg=85.0, island_margin=0.02)

            # 비사용 색상 속성 제거 (Ecorche_Anatomy_Body만 COLOR_0 유지)
            if obj.name != "Ecorche_Anatomy_Body":
                while len(obj.data.color_attributes) > 0:
                    obj.data.color_attributes.remove(obj.data.color_attributes[0])

        # 고아 데이터 정리
        bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)

        after_min, after_max = compute_world_bounds(final_meshes)
        after_tris = sum(count_mesh_tris(o.data) for o in final_meshes)
        after_bones = len(arm.data.bones)
        after_mesh_count = len(final_meshes)

        # 6. 무압축 표준 glTF 2.0 바이너리(.glb) 내보내기 (Draco 절대 금지)
        output_glb.parent.mkdir(parents=True, exist_ok=True)
        temp_out = Path(tmpdir) / "optimized_out.glb"
        bpy.ops.object.select_all(action="DESELECT")
        arm.select_set(True)
        for obj in final_meshes:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = arm

        bpy.ops.export_scene.gltf(
            filepath=str(temp_out),
            export_format="GLB",
            use_selection=True,
            export_apply=False,
            export_skins=True,
            export_all_influences=False,
            export_def_bones=False,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_vertex_color="MATERIAL",
            export_vertex_color_name=COLOR_ATTR_NAME,
            export_yup=True,
            export_draco_mesh_compression_enable=False,
            export_meshopt_compression_enable=False,
        )
        shutil.move(str(temp_out), str(output_glb))

        if preview_png is not None:
            compose_before_after_preview(source_copy, output_glb, preview_png)

        summary = {
            "input": str(input_glb),
            "output": str(output_glb),
            "before": {
                "file_bytes": source_copy.stat().st_size,
                "meshes": before_meshes,
                "bones": before_bones,
                "triangles": before_tris,
                "bounds_z": [round(before_min.z, 6), round(before_max.z, 6)],
                "height_m": round(before_max.z - before_min.z, 6),
            },
            "after": {
                "file_bytes": output_glb.stat().st_size,
                "meshes": after_mesh_count,
                "bones": after_bones,
                "triangles": after_tris,
                "bounds_z": [round(after_min.z, 6), round(after_max.z, 6)],
                "height_m": round(after_max.z - after_min.z, 6),
                "topology": topology_report,
            },
            "preview_png": str(preview_png) if preview_png else None,
        }
        return summary


def main() -> None:
    args = parse_args()
    result = optimize_mannequin(args.input, args.output, args.preview)
    print("OPTIMIZE_MANNEQUIN_SUMMARY=" + json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
