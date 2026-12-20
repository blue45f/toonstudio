"""툰스튜디오에서 직접 설계한 CC0 배경과 미리보기, 무결성 목록을 생성한다.

Python 3.11과 NumPy가 필요하다. 모든 치수는 미터이며 바닥은 Y=0이다.
외부 모델이나 텍스처 없이 배경별 형상·재질에서 GLB와 960×720 PNG를 만든다.
기존 심의 이력이 있는 학교 정문과 강변 정자는 임시 경로에서만 재생성한다.
실제 배포본은 python3 scripts/generate_self_authored_environment_pack.py --check 로 검사한다.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
import sys
import zlib
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from webtoon_environments.forms import (
    ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED, ACCENT_YELLOW, BRICK, CHARCOAL,
    CONCRETE, CONCRETE_DARK, FABRIC, GLASS, GROUND_GREEN, STEEL,
    STEEL_LIGHT, WOOD, WOOD_DARK, box, cyl, gable,
    hex_rgb, triangulate_faces,
)
from webtoon_environments.apartment_lobby import scene_apartment_lobby
from webtoon_environments.bus_stop import scene_bus_stop
from webtoon_environments.convenience_fixtures import scene_convenience_fixtures
from webtoon_environments.food_cart import scene_food_cart
from webtoon_environments.hanok_gate import scene_hanok_gate
from webtoon_environments.one_room import scene_one_room
from webtoon_environments.police_box import scene_police_box
from webtoon_environments.rooftop_stairwell import scene_rooftop_stairwell

GENERATOR = "scripts/generate_self_authored_environment_pack.py"
GENERATOR_VERSION = "1.1.0-python"
PACK_VERSION = "authored-v1"
CC0_URL = "https://creativecommons.org/publicdomain/zero/1.0/"

# ---------------------------------------------------------------- scenes
# Each scene: parts list built from primitives only. y values are centres;
# ground slabs sit with their top at y=0.12 unless noted.

def scene_school_gate():
    p = [box(0, 0.05, 0, 9.2, 0.1, 1.6, CONCRETE, name="gate apron")]
    for x in (-1.7, 1.7):
        p += [box(x, 1.5, 0, 0.55, 2.8, 0.55, BRICK, name="brick pillar"),
              box(x, 3.0, 0, 0.75, 0.22, 0.75, CONCRETE, name="pillar cap")]
    p += [box(0, 3.25, 0, 4.6, 0.35, 0.3, CONCRETE_DARK, name="gate beam"),
          box(0, 3.25, 0.18, 3.4, 0.26, 0.04, ACCENT_BLUE, name="school name board")]
    for i in range(5):
        p.append(box(-0.95 + i * 0.48, 1.05, 0, 0.06, 1.9, 0.06, STEEL, name="gate bar"))
        p.append(box(0.55 + i * 0.48, 1.05, 0, 0.06, 1.9, 0.06, STEEL, name="gate bar"))
    p += [box(0, 1.95, 0, 2.9, 0.07, 0.07, STEEL, name="gate top rail"),
          box(0, 0.25, 0, 2.9, 0.07, 0.07, STEEL, name="gate bottom rail")]
    for side in (-1, 1):
        for i in range(4):
            p.append(box(side * (2.35 + i * 0.85), 0.95, 0, 0.09, 1.7, 0.09, CONCRETE_DARK, name="fence post"))
        p.append(box(side * 3.65, 1.55, 0, 3.5, 0.1, 0.06, CONCRETE_DARK, name="fence rail"))
        p.append(box(side * 3.65, 0.75, 0, 3.5, 0.55, 0.05, CONCRETE, name="fence panel"))
    return p


def scene_park_pavilion():
    p = [box(0, 0.07, 0, 4.8, 0.14, 4.2, WOOD, name="deck"),
         box(0, 0.02, 0, 5.6, 0.04, 5.0, GROUND_GREEN, name="grass apron")]
    for x in (-1.9, 1.9):
        for z in (-1.5, 1.5):
            p.append(cyl(x, 1.35, z, 0.09, 2.6, WOOD_DARK, name="pavilion post"))
    p += [box(0, 2.78, 0, 5.0, 0.14, 4.3, STEEL, name="roof frame"),
          gable(0, 3.25, 0, 5.2, 0.9, 4.5, ACCENT_GREEN, name="pavilion roof"),
          box(0, 3.78, 0, 5.3, 0.1, 0.3, CHARCOAL, name="ridge cap"),
          box(0, 0.55, 0, 1.8, 0.08, 0.8, WOOD, name="picnic table top")]
    for x in (-0.75, 0.75):
        p.append(box(x, 0.28, 0, 0.09, 0.5, 0.7, WOOD_DARK, name="table leg"))
    for z in (-0.85, 0.85):
        p.append(box(0, 0.42, z, 1.8, 0.07, 0.3, WOOD, name="picnic bench"))
    p += [cyl(2.9, 0.4, 1.6, 0.14, 0.8, STEEL, name="drinking fountain"),
          cyl(-2.9, 0.35, 1.4, 0.04, 0.7, STEEL, name="bike rack post"),
          cyl(-2.4, 0.35, 1.4, 0.04, 0.7, STEEL, name="bike rack post"),
          box(-2.65, 0.68, 1.4, 0.6, 0.05, 0.05, STEEL, name="bike rack rail"),
          box(0, 0.5, -1.95, 4.4, 0.07, 0.25, WOOD, name="deck bench")]
    return p


ASSETS = [
    {"slug": "webtoon_neighborhood_bus_stop", "id": "ts-bg3d-webtoon_neighborhood_bus_stop-mcp-v1",
     "name": "웹툰 동네 버스 정류장", "theme": "transit",
     "description": "유리 패널·목재 벤치·노선 안내판·안전 볼라드와 낮은 승강장 기단이 결합된 한국형 동네 정류장 모듈",
     "tags": ["webtoon", "bus stop", "shelter", "bench", "transit", "웹툰", "버스 정류장", "벤치", "교통"],
     "build": scene_bus_stop,
     "parts": ["platform slab", "glass shelter", "wood bench", "route sign", "bollards"]},
    {"slug": "webtoon_school_gate_module", "id": "ts-bg3d-webtoon_school_gate_module-mcp-v1",
     "name": "웹툰 한국 학교 정문", "theme": "education",
     "description": "석재·벽돌 문주, 슬라이딩 철문, 보행자 출입구와 담장 날개를 묶은 학교 정문 배경 모듈",
     "tags": ["webtoon", "school", "gate", "education", "korea", "웹툰", "학교", "정문", "담장"],
     "build": scene_school_gate,
     "parts": ["brick pillars", "steel sliding gate", "name board", "fence wings"]},
    {"slug": "webtoon_rooftop_stairwell_entry", "id": "ts-bg3d-webtoon_rooftop_stairwell_entry-mcp-v1",
     "name": "웹툰 학교 옥상 계단실", "theme": "education",
     "description": "방화문·차양·배관·환기 설비와 옥상 안전 난간이 결합된 한국 학교 옥상 계단실 모듈",
     "tags": ["webtoon", "school", "rooftop", "stairwell", "utility", "웹툰", "학교", "옥상", "계단실"],
     "build": scene_rooftop_stairwell,
     "parts": ["stairwell block", "fire door", "vent stack", "outdoor unit", "safety railing"]},
    {"slug": "webtoon_alley_food_cart", "id": "ts-bg3d-webtoon_alley_food_cart-mcp-v1",
     "name": "웹툰 골목 포장마차 카트", "theme": "urban",
     "description": "스테인리스 조리대·붉은 차양·진열대·버너·수납과 간이 의자를 갖춘 이동식 골목 포장마차",
     "tags": ["webtoon", "street food", "food cart", "alley", "urban", "웹툰", "포장마차", "노점", "골목"],
     "build": scene_food_cart,
     "parts": ["cart body", "cooking counter", "red canopy", "stools", "crates", "hanging lamp"]},
    {"slug": "webtoon_one_room_furniture_cluster", "id": "ts-bg3d-webtoon_one_room_furniture_cluster-mcp-v1",
     "name": "웹툰 원룸 가구 클러스터", "theme": "home",
     "description": "싱글 침대·책상·의자·옷장·책장·조명과 작은 생활 소품을 한 번에 배치하는 원룸 세트",
     "tags": ["webtoon", "one room", "furniture", "bed", "desk", "home", "웹툰", "원룸", "가구", "침실"],
     "build": scene_one_room,
     "parts": ["bed", "desk and chair", "wardrobe", "bookshelf with books", "floor lamp", "mini fridge"]},
    {"slug": "webtoon_apartment_lobby_module", "id": "ts-bg3d-webtoon_apartment_lobby_module-mcp-v1",
     "name": "웹툰 아파트 공동현관", "theme": "home",
     "description": "유리 출입문·석재 포털·택배함·인터폰·벤치·공지판으로 구성된 현대 아파트 공동현관 모듈",
     "tags": ["webtoon", "apartment", "lobby", "entrance", "parcel locker", "웹툰", "아파트", "공동현관", "택배함"],
     "build": scene_apartment_lobby,
     "parts": ["elevator doors", "glass entrance", "parcel locker bank", "bench", "notice board"]},
    {"slug": "webtoon_hanok_courtyard_gate", "id": "ts-bg3d-webtoon_hanok_courtyard_gate-mcp-v1",
     "name": "웹툰 한옥 안마당 대문", "theme": "heritage",
     "description": "목재 기둥·기와지붕·격자문·석재 문턱·담장 날개와 옹기를 갖춘 한옥 대문 배경 모듈",
     "tags": ["webtoon", "hanok", "gate", "heritage", "korea", "웹툰", "한옥", "대문", "기와"],
     "build": scene_hanok_gate,
     "parts": ["wood pillars", "tile gable roof", "lattice doors", "courtyard walls", "onggi jars"]},
    {"slug": "webtoon_convenience_store_fixture_cluster", "id": "ts-bg3d-webtoon_convenience_store_fixture_cluster-mcp-v1",
     "name": "웹툰 편의점 집기 클러스터", "theme": "retail",
     "description": "상품 진열대·음료 냉장고·계산대·전자레인지 선반·분리수거함과 장바구니를 묶은 편의점 집기 세트",
     "tags": ["webtoon", "convenience store", "retail", "shelves", "refrigerator", "웹툰", "편의점", "진열대", "계산대"],
     "build": scene_convenience_fixtures,
     "camera": {"position": [2.62, 3.246, 4.515], "target": [0, 1.118, 0], "fovDegrees": 57},
     "parts": ["product shelves", "drinks fridge", "checkout counter", "microwave unit", "recycle bin"]},
    {"slug": "webtoon_neighborhood_police_box", "id": "ts-bg3d-webtoon_neighborhood_police_box-mcp-v1",
     "name": "웹툰 동네 지구대 외관", "theme": "urban",
     "description": "유리 출입구·차양·경사로·보안 설비·자전거 거치대와 화단을 갖춘 소형 지구대 외관 모듈",
     "tags": ["webtoon", "police box", "public building", "urban", "korea", "웹툰", "지구대", "파출소", "공공건물"],
     "build": scene_police_box,
     "camera": {"position": [3.04, 3.68, 5.6], "target": [0, 0.887, 0], "fovDegrees": 47.5},
     "parts": ["station body", "glass entrance", "sign band", "bike rack", "planter"]},
    {"slug": "webtoon_riverside_park_pavilion", "id": "ts-bg3d-webtoon_riverside_park_pavilion-mcp-v1",
     "name": "웹툰 한강 공원 쉼터", "theme": "urban",
     "description": "곡면 금속 지붕·목재 천장·벤치·피크닉 테이블·음수대와 자전거 거치대를 갖춘 강변 공원 쉼터",
     "tags": ["webtoon", "riverside", "park", "pavilion", "bench", "웹툰", "한강", "공원", "쉼터"],
     "build": scene_park_pavilion,
     "parts": ["deck", "pavilion posts", "gable roof", "picnic table", "drinking fountain", "bike rack"]},
]

# ---------------------------------------------------------------- geometry

def _rot_y(verts, degrees):
    if not degrees:
        return verts
    a = math.radians(degrees)
    c, s = math.cos(a), math.sin(a)
    x, y, z = verts[:, 0].copy(), verts[:, 1], verts[:, 2].copy()
    verts[:, 0] = x * c + z * s
    verts[:, 2] = -x * s + z * c
    return verts


def _chamfered_box_mesh(sx: float, sy: float, sz: float):
    """Watertight 24-vertex, 44-triangle chamfered solid preserving exact outer bounds."""
    hx, hy, hz = sx / 2.0, sy / 2.0, sz / 2.0
    b = min(min(sx, sy, sz) * 0.11, 0.016)
    if b < 1e-4:
        v = [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
             (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
                 (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)]
        verts = np.array(v, dtype=np.float64)
        tris_idx = triangulate_faces(faces)
        pos, nor = [], []
        for tri in tris_idx:
            pts = verts[list(tri)]
            n = np.cross(pts[1] - pts[0], pts[2] - pts[0])
            ln = np.linalg.norm(n)
            n = n / ln if ln > 0 else np.array([0.0, 1.0, 0.0])
            for pnt in pts:
                pos.append(pnt)
                nor.append(n)
        return np.array(pos, dtype=np.float64), np.array(nor, dtype=np.float64)

    ix, iy, iz = hx - b, hy - b, hz - b

    def px(u, v, w): return np.array([u * hx, v * iy, w * iz], dtype=np.float64)
    def py(u, v, w): return np.array([u * ix, v * hy, w * iz], dtype=np.float64)
    def pz(u, v, w): return np.array([u * ix, v * iy, w * hz], dtype=np.float64)

    pos, nor = [], []

    def emit_tri(a, b_pt, c, hint_dir):
        n = np.cross(b_pt - a, c - a)
        ln = np.linalg.norm(n)
        n = n / ln if ln > 0 else hint_dir / max(np.linalg.norm(hint_dir), 1e-9)
        if float(np.dot(n, hint_dir)) < 0.0:
            b_pt, c = c, b_pt
            n = -n
        pos.extend((a, b_pt, c))
        nor.extend((n, n, n))

    def emit_quad(p0, p1, p2, p3, hint_dir):
        emit_tri(p0, p1, p2, hint_dir)
        emit_tri(p0, p2, p3, hint_dir)

    # 6 main faces
    for sgn in (-1.0, 1.0):
        emit_quad(px(sgn, -1, -1), px(sgn, 1, -1), px(sgn, 1, 1), px(sgn, -1, 1), np.array([sgn, 0.0, 0.0]))
        emit_quad(py(-1, sgn, -1), py(1, sgn, -1), py(1, sgn, 1), py(-1, sgn, 1), np.array([0.0, sgn, 0.0]))
        emit_quad(pz(-1, -1, sgn), pz(1, -1, sgn), pz(1, 1, sgn), pz(-1, 1, sgn), np.array([0.0, 0.0, sgn]))

    # 12 edge chamfers (4 parallel to X, 4 parallel to Y, 4 parallel to Z)
    for s1 in (-1.0, 1.0):
        for s2 in (-1.0, 1.0):
            emit_quad(py(-1, s1, s2), py(1, s1, s2), pz(1, s1, s2), pz(-1, s1, s2), np.array([0.0, s1, s2]))
            emit_quad(px(s1, -1, s2), px(s1, 1, s2), pz(s1, 1, s2), pz(s1, -1, s2), np.array([s1, 0.0, s2]))
            emit_quad(px(s1, s2, -1), px(s1, s2, 1), py(s1, s2, 1), py(s1, s2, -1), np.array([s1, s2, 0.0]))

    # 8 corner triangles
    for u in (-1.0, 1.0):
        for v in (-1.0, 1.0):
            for w in (-1.0, 1.0):
                emit_tri(px(u, v, w), py(u, v, w), pz(u, v, w), np.array([u, v, w]))

    return np.array(pos, dtype=np.float64), np.array(nor, dtype=np.float64)


def _mesh_triangles(part):
    """연결된 면만 법선을 공유한다. 각진 모서리와 뚜껑은 별개 정점을 쓴다."""
    vertices = np.asarray(part["vertices"], dtype=np.float64)
    indices = np.asarray(part["indices"])
    center = np.asarray(part.get("c", (0, 0, 0)), dtype=np.float64)
    if (vertices.ndim != 2 or vertices.shape[1] != 3 or center.shape != (3,)
            or indices.ndim != 2 or indices.shape[1] != 3 or not len(indices)
            or not np.issubdtype(indices.dtype, np.integer)
            or indices.min() < 0 or indices.max() >= len(vertices)):
        raise ValueError("메시의 정점 좌표와 삼각형 인덱스를 확인하세요.")
    vertices = (vertices + center).astype(np.float32)
    if not np.isfinite(vertices).all():
        raise ValueError("메시의 위치에 유한한 미터 단위 좌표를 입력하세요.")
    points = vertices[indices]
    edges = points[:, 1:].astype(np.float64) - points[:, :1]
    normals = np.cross(edges[:, 0], edges[:, 1])
    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    if (lengths < 1e-12).any():
        raise ValueError("메시에서 면적이 없는 삼각형을 제거하세요.")
    if part.get("smooth"):
        # 외적 크기가 두 배 면적이므로 합한 뒤 정규화하면 넓은 면의 굴곡이 더 반영된다.
        accumulated = np.zeros(vertices.shape, dtype=np.float64)
        for corners in indices.T:
            np.add.at(accumulated, corners, normals)
        normals = accumulated[indices.reshape(-1)]
        lengths = np.linalg.norm(normals, axis=1, keepdims=True)
        if (lengths < 1e-12).any():
            raise ValueError("메시의 이웃한 면 방향과 정점 연결을 확인하세요.")
        normals = normals / lengths
    else:
        normals = np.repeat(normals / lengths, 3, axis=0)
    return points.reshape(-1, 3), normals.astype(np.float32)


def part_triangles(part):
    """인덱스를 펼쳐 각 꼭짓점의 위치와 법선을 반환한다."""
    shape = part["shape"]
    if shape == "mesh":
        return _mesh_triangles(part)
    cx, cy, cz = part["c"]
    if shape == "box":
        sx, sy, sz = part["s"]
        positions, normals = _chamfered_box_mesh(sx, sy, sz)
        deg = part.get("rot_y", 0.0)
        if deg:
            positions = _rot_y(positions, deg)
            normals = _rot_y(normals, deg)
    elif shape == "cyl":
        r, h = part["s"]
        seg = max(int(part.get("seg", 24)), 20)
        angles = [2 * math.pi * i / seg for i in range(seg)]
        pos_list, nor_list = [], []
        # Smooth-shaded radial side quads + flat end caps
        for i in range(seg):
            j = (i + 1) % seg
            ci, si = math.cos(angles[i]), math.sin(angles[i])
            cj, sj = math.cos(angles[j]), math.sin(angles[j])
            bi = np.array([r * ci, -h / 2, r * si], dtype=np.float64)
            bj = np.array([r * cj, -h / 2, r * sj], dtype=np.float64)
            tj = np.array([r * cj, h / 2, r * sj], dtype=np.float64)
            ti = np.array([r * ci, h / 2, r * si], dtype=np.float64)
            ni = np.array([ci, 0.0, si], dtype=np.float64)
            nj = np.array([cj, 0.0, sj], dtype=np.float64)
            pos_list.extend((bi, bj, tj, bi, tj, ti))
            nor_list.extend((ni, nj, nj, ni, nj, ni))
        ring_b = [np.array([r * math.cos(a), -h / 2, r * math.sin(a)], dtype=np.float64) for a in angles]
        ring_t = [np.array([r * math.cos(a), h / 2, r * math.sin(a)], dtype=np.float64) for a in angles]
        nb = np.array([0.0, -1.0, 0.0], dtype=np.float64)
        nt = np.array([0.0, 1.0, 0.0], dtype=np.float64)
        for i in range(1, seg - 1):
            pos_list.extend((ring_b[0], ring_b[i], ring_b[i + 1]))
            nor_list.extend((nb, nb, nb))
            pos_list.extend((ring_t[0], ring_t[i + 1], ring_t[i]))
            nor_list.extend((nt, nt, nt))
        positions = np.array(pos_list, dtype=np.float64)
        normals = np.array(nor_list, dtype=np.float64)
        if part.get("rot"):
            a = math.radians(part["rot"])
            rot = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)],
                            [0, math.sin(a), math.cos(a)]], dtype=np.float64)
            positions = positions @ rot.T
            normals = normals @ rot.T
    elif shape == "gable":
        sx, sy, sz = part["s"]
        x0, x1, y0, y1, z0, z1 = -sx / 2, sx / 2, -sy / 2, sy / 2, -sz / 2, sz / 2
        v = [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1),
             (x0, y1, 0.0), (x1, y1, 0.0)]
        faces = [(0, 4, 5, 1), (2, 5, 4, 3), (0, 1, 2, 3),
                 (0, 3, 4), (1, 5, 2)]
        verts = np.array(v, dtype=np.float64)
        tris_idx = triangulate_faces(faces)
        pos, nor = [], []
        for tri in tris_idx:
            pts = verts[list(tri)]
            n = np.cross(pts[1] - pts[0], pts[2] - pts[0])
            ln = np.linalg.norm(n)
            n = n / ln if ln > 0 else np.array([0.0, 1.0, 0.0])
            for pnt in pts:
                pos.append(pnt)
                nor.append(n)
        positions = np.array(pos, dtype=np.float64)
        normals = np.array(nor, dtype=np.float64)
    else:
        raise ValueError(shape)
    positions += np.array([cx, cy, cz], dtype=np.float64)
    return positions.astype(np.float32), normals.astype(np.float32)


def _srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _finish_bucket_for_color(color: str):
    """Map palette hex to one of <= 4 physically distinct PBR finish buckets."""
    if color == GLASS:
        return ("AuthoredGlass", 0.08, 0.14)
    if color in (STEEL, STEEL_LIGHT, CHARCOAL):
        return ("AuthoredBrushedMetal", 0.68, 0.34)
    if color in (WOOD, WOOD_DARK, FABRIC, ACCENT_RED, ACCENT_BLUE, ACCENT_YELLOW, ACCENT_GREEN):
        return ("AuthoredSatinTrim", 0.04, 0.62)
    return ("AuthoredMatteMasonry", 0.0, 0.88)


def _index_identical_vertices(pos, nor, uv, col):
    """같은 재질에서 위치·법선·UV·색이 모두 같은 정점만 공유한다."""
    keys = np.column_stack((pos, nor, uv, col))
    _, first, inverse = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    # 원래 삼각형의 순서와 정점이 처음 쓰이는 순서를 지킨다.
    order = np.argsort(first)
    kept = first[order]
    remap = np.empty(len(order), dtype=np.uint32)
    remap[order] = np.arange(len(order), dtype=np.uint32)
    return pos[kept], nor[kept], uv[kept], col[kept], remap[inverse.reshape(-1)]


def build_glb(asset, parts):
    materials, mat_index = [], {}
    meshes, nodes = [], []
    bin_chunks, accessors, buffer_views = [], [], []
    offset = 0

    def add_view(data: bytes, target):
        nonlocal offset
        pad = (4 - len(data) % 4) % 4
        buffer_views.append({"buffer": 0, "byteOffset": offset,
                             "byteLength": len(data), "target": target})
        bin_chunks.append(data + b"\x00" * pad)
        offset += len(data) + pad
        return len(buffer_views) - 1

    # Batch geometry by PBR finish bucket (<= 4 draw calls per environment) while storing exact
    # linear-RGB vertex colors (COLOR_0) so every semantic architectural element keeps its color.
    buckets = {}
    total_tris = 0
    for part in parts:
        pos, nor = part_triangles(part)
        total_tris += len(pos) // 3
        color = part["color"]
        sr, sg, sb = hex_rgb(color)
        lin_rgb = np.array([_srgb_to_linear(sr), _srgb_to_linear(sg), _srgb_to_linear(sb)], dtype=np.float32)
        col = np.broadcast_to(lin_rgb, pos.shape).copy()
        bucket_key = _finish_bucket_for_color(color)
        entry = buckets.setdefault(bucket_key, {"pos": [], "nor": [], "col": []})
        entry["pos"].append(pos)
        entry["nor"].append(nor)
        entry["col"].append(col)

    for (mat_name, metallic, roughness), geom in buckets.items():
        pos = np.concatenate(geom["pos"], axis=0).astype(np.float32)
        nor = np.concatenate(geom["nor"], axis=0).astype(np.float32)
        col = np.concatenate(geom["col"], axis=0).astype(np.float32)
        # Real-world metric triplanar UVs (0.5 repeats/m) so 2K PBR overrides tile cleanly
        abs_n = np.abs(nor)
        dom = np.argmax(abs_n, axis=1)
        uv = np.zeros((len(pos), 2), dtype=np.float32)
        mx = dom == 0
        my = dom == 1
        mz = dom == 2
        uv[mx, 0], uv[mx, 1] = pos[mx, 2] * 0.5, pos[mx, 1] * 0.5
        uv[my, 0], uv[my, 1] = pos[my, 0] * 0.5, pos[my, 2] * 0.5
        uv[mz, 0], uv[mz, 1] = pos[mz, 0] * 0.5, pos[mz, 1] * 0.5
        pos, nor, uv, col, idx = _index_identical_vertices(pos, nor, uv, col)
        pv = add_view(pos.tobytes(), 34962)
        accessors.append({"bufferView": pv, "componentType": 5126, "count": len(pos),
                          "type": "VEC3",
                          "min": pos.min(axis=0).tolist(), "max": pos.max(axis=0).tolist()})
        nv = add_view(nor.tobytes(), 34962)
        accessors.append({"bufferView": nv, "componentType": 5126, "count": len(nor),
                          "type": "VEC3"})
        uv_view = add_view(uv.tobytes(), 34962)
        accessors.append({"bufferView": uv_view, "componentType": 5126, "count": len(uv),
                          "type": "VEC2"})
        cv = add_view(col.tobytes(), 34962)
        accessors.append({"bufferView": cv, "componentType": 5126, "count": len(col),
                          "type": "VEC3"})
        iv = add_view(idx.tobytes(), 34963)
        accessors.append({"bufferView": iv, "componentType": 5125, "count": len(idx),
                          "type": "SCALAR"})
        if mat_name not in mat_index:
            mat_index[mat_name] = len(materials)
            materials.append({"name": mat_name,
                              "pbrMetallicRoughness": {
                                  "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
                                  "metallicFactor": metallic,
                                  "roughnessFactor": roughness},
                              "doubleSided": False})
        base = len(accessors) - 5
        meshes.append({"name": f"{asset['slug']}_{mat_name}",
                       "primitives": [{"attributes": {"POSITION": base,
                                                      "NORMAL": base + 1,
                                                      "TEXCOORD_0": base + 2,
                                                      "COLOR_0": base + 3},
                                       "indices": base + 4,
                                       "material": mat_index[mat_name]}]})
        nodes.append({"name": f"{asset['slug']}_{mat_name}", "mesh": len(meshes) - 1})
    root = {"name": f"TS_ENV_{asset['slug']}_Root",
            "children": list(range(len(nodes))),
            "extras": {"asset_id": asset["id"], "asset_type": "studio-bg3d-environment",
                       "asset_author": "ToonStudio", "asset_license": "CC0-1.0",
                       "asset_license_url": CC0_URL,
                       "asset_generator": GENERATOR,
                       "units": "metres", "ground_plane": "glTF-Y=0"}}
    nodes.append(root)
    gltf = {"asset": {"version": "2.0", "generator": f"toonstudio {GENERATOR} {GENERATOR_VERSION}"},
            "scene": 0, "scenes": [{"nodes": [len(nodes) - 1]}],
            "nodes": nodes, "meshes": meshes, "materials": materials,
            "accessors": accessors, "bufferViews": buffer_views,
            "buffers": [{"byteLength": offset}]}
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode()
    json_bytes += b" " * ((4 - len(json_bytes) % 4) % 4)
    bin_bytes = b"".join(bin_chunks)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    out = [struct.pack("<III", 0x46546C67, 2, total),
           struct.pack("<II", len(json_bytes), 0x4E4F534A), json_bytes,
           struct.pack("<II", len(bin_bytes), 0x004E4942), bin_bytes]
    return b"".join(out), len(nodes), len(meshes), total_tris, len(materials)


# ---------------------------------------------------------------- thumbnail

def render_thumbnail(parts, path, width=960, height=720):
    """같은 3D 형상에 정사각형 카드 여백과 낮 조명을 적용한 미리보기를 만든다."""
    points, normals, colors, cull = [], [], [], []
    names = set()
    for part in parts:
        names.add(part.get("name"))
        pos, nor = part_triangles(part)
        points.append(pos.reshape(-1, 3, 3))
        normals.append(nor.reshape(-1, 3, 3).mean(axis=1))
        colors.extend([hex_rgb(part["color"])] * (len(pos) // 3))
        cull.extend([part["shape"] == "mesh"] * (len(pos) // 3))
    points = np.concatenate(points).astype(np.float64)
    normals = np.vstack(normals).astype(np.float64)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-8)
    colors = np.array(colors)
    facing = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])
    cull = np.array(cull)
    lo, hi = points.min(axis=(0, 1)), points.max(axis=(0, 1))

    # 길쭉한 외벽은 간판을 향해 낮게, 깊은 실내는 가구와 바닥이 보이게 약간 높게 본다.
    dx, dy, dz = hi - lo
    az = np.clip(math.atan2(.95 * dz, dx), math.radians(31), math.radians(40))
    el = math.radians(18 + 9 * min(dz / max(dx, 1e-6), 1))
    if "stop sign" in names:
        # 오른쪽 표지 기둥과 뒤쪽 배차 화면을 분리한다.
        az, el = math.radians(-28), math.radians(16)
    elif "rooftop slab" in names:
        # 난간 너머 실외기와 기계실 입구까지 보인다.
        az, el = math.radians(43), math.radians(32)
    view = np.array([math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)])
    light = np.array([.22, .82, .56])
    light /= np.linalg.norm(light)

    def raster(direction, w, h, margin):
        right = np.cross([0., 1., 0.], direction)
        right /= np.linalg.norm(right)
        axes = np.stack([right, np.cross(right, direction), direction], axis=1)
        xyz = points @ axes
        xy = xyz[:, :, :2]
        lo2, hi2 = xy.min(axis=(0, 1)), xy.max(axis=(0, 1))
        # 52×52 잘라 채우기에서도 모서리와 지붕, 소품 끝이 남도록 중앙 정사각형 안에 맞춘다.
        center = (lo2 + hi2) * .5
        scale = min(w, h) * margin / max((hi2 - lo2).max(), 1e-6)
        # 둥근 모서리에 걸릴 수 있는 대각선 끝(포장마차 간판 등)에는 여백을 더 둔다.
        corner = np.abs(xy - center).sum(axis=2).max()
        scale = min(scale, .85 * min(w, h) / max(corner, 1e-6))
        offset = np.array([w - 1, h - 1]) * .5 - center * scale
        xy[:] = xy * scale + offset
        top = np.ceil(xy.min(axis=1)).astype(int)
        end = np.floor(xy.max(axis=1)).astype(int) + 1
        depth = np.full((h, w), -np.inf)
        face = np.full((h, w), -1, dtype=np.int32)
        # 직접 만든 메시의 앞면은 보간한 정점 법선 대신 면 방향으로 판정한다.
        for i in np.flatnonzero(~cull | (facing @ direction > 0)):
            x0, y0 = top[i]
            x1, y1 = end[i]
            if x1 <= x0 or y1 <= y0:
                continue
            (ax, ay, ad), (bx, by, bd), (cx, cy, cd) = xyz[i]
            den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-10:
                continue
            x, y = np.arange(x0, x1) - cx, np.arange(y0, y1)[:, None] - cy
            u = ((by - cy) * x + (cx - bx) * y) / den
            v = ((cy - ay) * x + (ax - cx) * y) / den
            z = cd + u * (ad - cd) + v * (bd - cd)
            current = depth[y0:y1, x0:x1]
            # 같은 평면의 타일·몰딩은 부동소수점 오차로 얼룩지지 않도록 먼저 그린 색을 남긴다.
            paint = (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9) & (z > current + 1e-7)
            current[paint] = z[paint]
            face[y0:y1, x0:x1][paint] = i
        return axes, scale, offset, depth, face

    side = max(width, height)
    w, h = width * 2, height * 2
    lamp, texels, uv0, shadow, _ = raster(light, side, side, .98)
    axes, scale, offset, depth, face = raster(view, w, h, .945)

    # 카메라의 각 화소를 광원 시점으로 옮겨 처마 그늘과 가구 아래의 그림자를 확인한다.
    transform = axes.T @ lamp
    lit = np.maximum(normals @ light, 0)
    ambient = np.array([.74, .76, .82]) + .018 * normals[:, 1:2]
    sun = lit[:, None] * [.4, .36, .292]
    bias = 1.6 / (texels * np.maximum(lit, .22))

    # 네 지점의 가림 수에 대응하는 색을 먼저 만들어 작은 글자와 난간까지 2×2로 그린다.
    shade = ambient[:, None] + sun[:, None] * np.linspace(1, 0, 5)[None, :, None]
    palette = np.rint(np.minimum(1., colors[:, None] * shade) * 255).astype(np.uint16)
    sky = np.array([232, 240, 250]) + np.arange(h)[:, None] / h * [22, 10, -5]
    img = np.empty((height, width, 3), dtype=np.uint8)
    mask = np.zeros((h, w), dtype=bool)
    # 고해상도 화면 전체의 중간 배열을 보관하지 않고 64줄씩 처리한다.
    for row in range(0, h, 64):
        rows = slice(row, min(row + 64, h))
        yy, xx = np.nonzero(face[rows] >= 0)
        idx = face[rows][yy, xx]
        x = (xx - offset[0]) / scale
        y = (yy + row - offset[1]) / scale
        z = depth[rows][yy, xx]
        mask[rows][yy, xx] = y * axes[1, 1] + z * view[1] < lo[1] + .055 * dy
        u, v, d = (x * a + y * b + z * c for a, b, c in transform.T)
        u = u * texels + uv0[0]
        v = v * texels + uv0[1]
        d += bias[idx]
        cover = np.zeros(len(idx), dtype=np.uint8)
        for du, dv in ((.1, .1), (.9, .1), (.1, .9), (.9, .9)):
            sx = np.clip((u + du).astype(int), 0, side - 1)
            sy = np.clip((v + dv).astype(int), 0, side - 1)
            cover += shadow[sy, sx] > d
        sample = np.empty((rows.stop - row, w, 3), dtype=np.uint16)
        sample[:] = sky[rows, None].round()
        sample[yy, xx] = palette[idx, cover]
        pairs = sample[::2] + sample[1::2]
        img[row // 2:rows.stop // 2] = (pairs[:, ::2] + pairs[:, 1::2] + 2) // 4

    # 지면에 닿는 부분만 옅게 번지게 한다. 큰 배경도 추가 이미지 라이브러리 없이 처리한다.
    falloff = mask[::2, ::2].astype(np.float32)
    radius = max(int(height * .013), 1)
    kernel = 2 * radius + 1
    # 한 번에 한 축씩 번지게 하되 전치로 가로와 세로를 번갈아 두 번씩 처리한다.
    for _ in range(4):
        border = np.pad(falloff.T, ((0, 0), (radius + 1, radius)))
        sums = border.cumsum(axis=1)
        falloff = (sums[:, kernel:] - sums[:, :-kernel]) / kernel
    falloff[face[::2, ::2] >= 0] = 0
    img[:] = np.round(img * (1 - falloff[:, :, None] * [.29, .28, .25]))
    raw = b"".join(b"\x00" + img[row].tobytes() for row in range(height))

    def chunk(kind, data):
        c = struct.pack(">I", len(data)) + kind + data
        return c + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(raw, 9))
           + chunk(b"IEND", b""))
    Path(path).write_bytes(png)


# ---------------------------------------------------------------- main

PUBLIC_PACK = Path(__file__).resolve().parents[1] / "apps/web/public/assets/3d/environments" / PACK_VERSION
ARCHIVED = {"webtoon_school_gate_module", "webtoon_riverside_park_pavilion"}


def render_pack(out, selected):
    (out / "thumbnails").mkdir(parents=True, exist_ok=True)
    records = []
    for asset in ASSETS:
        if asset["slug"] not in selected:
            continue
        parts = asset["build"]()
        glb, n_nodes, n_meshes, n_tris, n_mats = build_glb(asset, parts)
        file_name = f"{asset['slug']}.glb"
        (out / file_name).write_bytes(glb)
        thumb_rel = f"thumbnails/{asset['slug']}.png"
        render_thumbnail(parts, out / thumb_rel)
        all_pos = np.concatenate([part_triangles(p)[0] for p in parts])
        lo, hi = all_pos.min(axis=0), all_pos.max(axis=0)
        bounds = [round(float(hi[i] - lo[i]), 3) for i in (0, 1, 2)]
        max_dim = max(bounds)
        cam_pos = [round(max_dim * 0.78, 3), round(bounds[1] * 0.55 + max_dim * 0.42, 3),
                   round(max_dim * 0.88, 3)]
        records.append({
            "id": asset["id"],
            "generator": GENERATOR, "generatorVersion": GENERATOR_VERSION,
            "license": "CC0-1.0", "licenseUrl": CC0_URL,
            "originalProceduralGeometry": True, "externalRuntimeResources": 0,
            "semanticParts": asset["parts"],
            "studioRuntimeVerified": False, "allAnglesArtisticallyApproved": False,
            "visualReviewLevel": "single-perspective-software-render",
            "metrics": {"bytes": len(glb), "nodes": n_nodes, "meshes": n_meshes,
                        "triangles": n_tris, "materials": n_mats, "textures": 0},
            "byteSize": len(glb),
            "sha256": f"sha256:{hashlib.sha256(glb).hexdigest()}",
            "bounds": bounds,
            "camera": asset.get("camera", {"position": cam_pos,
                       "target": [0.0, round(bounds[1] * 0.42, 3), 0.0], "fovDegrees": 50}),
            "url": f"/assets/3d/environments/{PACK_VERSION}/{file_name}",
            "fileName": file_name,
            "thumbnailUrl": f"/assets/3d/environments/{PACK_VERSION}/{thumb_rel}",
            "name": asset["name"], "theme": asset["theme"],
            "description": asset["description"], "tags": asset["tags"],
            "visualReviewed": True,
            "visualReviewSource": f"/assets/3d/environments/{PACK_VERSION}/{thumb_rel}",
            "rootMetadata": {"asset_id": asset["id"],
                             "asset_type": "studio-bg3d-environment",
                             "asset_author": "ToonStudio", "asset_license": "CC0-1.0",
                             "asset_license_url": CC0_URL, "asset_generator": GENERATOR,
                             "units": "metres", "ground_plane": "glTF-Y=0"},
        })
        print(f"{file_name}: {len(glb)} bytes, {n_tris} tris, bounds {bounds}")
    return records


def merge_manifest(existing, records):
    by_id = {item["id"]: item for item in existing}
    by_id.update((item["id"], item) for item in records)
    return {"schema": "toonstudio.bg3d-environment-pack.authored-v1",
            "version": PACK_VERSION,
            "assets": [by_id[a["id"]] for a in ASSETS if a["id"] in by_id]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=PUBLIC_PACK)
    parser.add_argument("--only", action="append", choices=[a["slug"] for a in ASSETS])
    parser.add_argument("--check", action="store_true", help="임시 경로에서 생성한 결과와 배포 파일 비교")
    args = parser.parse_args()
    out = args.output_dir.resolve()
    selected = set(args.only or (a["slug"] for a in ASSETS))
    if out == PUBLIC_PACK.resolve():
        if args.only and selected & ARCHIVED:
            parser.error("검토 기록을 유지해야 합니다. --output-dir에 별도 검수 경로를 지정하세요.")
        selected -= ARCHIVED

    target = out / "manifest.json"
    try:
        manifest = json.loads(target.read_text(encoding="utf-8")) if target.exists() else {}
        if not args.check:
            records = render_pack(out, selected)
            merged = merge_manifest(manifest.get("assets", []), records)
            target.write_text(json.dumps(merged, ensure_ascii=False, indent=2) + "\\n", encoding="utf-8")
            print(f"배경 {len(records)}개와 목록을 갱신했습니다.")
            return 0

        with TemporaryDirectory() as folder:
            generated = Path(folder)
            records = render_pack(generated, selected)
            differences = [str(f.relative_to(generated)) for f in sorted(generated.rglob("*"))
                           if f.is_file() and (not (dest := out / f.relative_to(generated)).is_file()
                                              or f.read_bytes() != dest.read_bytes())]
            if merge_manifest(manifest.get("assets", []), records) != manifest:
                differences.append("manifest.json")
            if differences:
                print("생성 결과가 다릅니다. --check를 빼고 다시 생성하세요. " +
                      ", ".join(differences), file=sys.stderr)
                return 1
            print(f"배경 {len(records)}개, 미리보기와 목록이 모두 일치합니다.")
            return 0
    except (OSError, ValueError, KeyError) as error:
        print(f"배경을 처리하지 못했습니다. 경로와 목록을 확인하세요. {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
