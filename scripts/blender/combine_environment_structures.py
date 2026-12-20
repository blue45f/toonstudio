"""기존 웹툰 배경의 불투명 구조물을 하나의 그리기 단위로 묶는다.

--source에 병합 전 GLB 디렉터리를 지정한다. 예전 지면도 새 재질로 갱신한 뒤
원본 해시를 대조한다. 유리, 자체 발광체, 지면은 개별 메시로 유지한다.
"""

import argparse
from copy import deepcopy
import json
from pathlib import Path
import struct

from studio_environment_ground import (
    ENVIRONMENTS, PUBLISHED, SIZE, digest, read_glb, refresh_ground, serialize_glb, surface_png,
)

WIDTH = {"POSITION": 3, "NORMAL": 3, "TEXCOORD_0": 2, "COLOR_0": 3, "TEXCOORD_1": 2}
MATERIAL_FLAGS = {"toonspectrum_pbr": True, "toonspectrum_mtoon_compatible": True}


def view_at(doc, binary, index):
    view = doc["bufferViews"][index]
    start = view.get("byteOffset", 0)
    end = start + view["byteLength"]
    if start < 0 or end > len(binary) or view.get("buffer", 0) != 0 or "extensions" in view:
        raise ValueError("내장 단일 버퍼의 유효 범위를 벗어났습니다.")
    return binary[start:end]


def stream(doc, binary, index):
    accessor = doc["accessors"][index]
    view = accessor["bufferView"]
    formats = {("SCALAR", 5123): "<H", ("VEC3", 5126): "<fff", ("VEC2", 5126): "<ff"}
    fmt = struct.Struct(formats[accessor["type"], accessor["componentType"]])
    payload = view_at(doc, binary, view)
    if (accessor.get("byteOffset") or "sparse" in accessor or "byteStride" in doc["bufferViews"][view]
            or len(payload) != accessor["count"] * fmt.size):
        raise ValueError("독립적인 연속 정점·인덱스 버퍼가 필요합니다.")
    return fmt.iter_unpack(payload)


def rotate(vec, quat):
    if not quat:
        return vec
    x, y, z = vec
    i, j, k, w = quat
    a, b, c = 2 * (j*z - k*y), 2 * (k*x - i*z), 2 * (i*y - j*x)
    return x + w*a + j*c - k*b, y + w*b + k*a - i*c, z + w*c + i*b - j*a


def merge(raw, ground):
    doc, data = read_glb(raw)
    out = deepcopy(doc)
    scene, = doc["scenes"]
    root_id, = scene["nodes"]
    root = out["nodes"][root_id]
    if set(root) != {"name", "extras", "children"} or sorted(root["children"] + [root_id]) != list(range(len(doc["nodes"]))):
        raise ValueError("루트 아래에 각 메시가 한 번씩 배치된 정적 배경만 지원합니다.")
    out.update(nodes=[root], meshes=[], materials=[], accessors=[], bufferViews=[])
    out["scenes"][0]["nodes"] = [0]
    root["children"] = []
    body = bytearray()

    def add_payload(payload, target=None):
        body.extend(bytes(-len(body) % 4))
        view = {"buffer": 0, "byteOffset": len(body), "byteLength": len(payload)}
        if target:
            view["target"] = target
        out["bufferViews"].append(view)
        body.extend(payload)
        return len(out["bufferViews"]) - 1

    def add_stream(values, key):
        indices = key == "indices"
        fmt = struct.Struct("<H" if indices else "<" + "f" * WIDTH[key])
        payload = b"".join(fmt.pack(*row) for row in values)
        entry = {
            "bufferView": add_payload(payload, 34963 if indices else 34962),
            "componentType": 5123 if indices else 5126, "count": len(values),
            "type": "SCALAR" if indices else "VEC" + str(WIDTH[key]),
        }
        if key == "POSITION":
            positions = list(fmt.iter_unpack(payload))
            entry.update(min=list(map(min, zip(*positions))), max=list(map(max, zip(*positions))))
        out["accessors"].append(entry)
        return len(out["accessors"]) - 1

    def append(node, mesh):
        node["mesh"] = len(out["meshes"])
        root["children"].append(len(out["nodes"]))
        out["nodes"].append(node)
        out["meshes"].append(mesh)

    colors, slots, parts, singles = [], {}, [], {}
    arrays = {key: [] for key in WIDTH}
    triangles = []
    for node_id in doc["nodes"][root_id]["children"]:
        node = doc["nodes"][node_id]
        mesh = doc["meshes"][node["mesh"]]
        primitive, = mesh["primitives"]
        material_id = primitive["material"]
        material = doc["materials"][material_id]
        pbr = material["pbrMetallicRoughness"]
        attrs = primitive["attributes"]
        if (set(node) - {"name", "mesh", "translation", "rotation"} or set(mesh) != {"name", "primitives"}
                or set(primitive) != {"attributes", "indices", "material"}
                or set(attrs) != {"POSITION", "NORMAL", "TEXCOORD_0"}):
            raise ValueError("이동과 회전만 있는 단일 삼각형 메시가 필요합니다.")
        if ("baseColorTexture" in pbr or "extensions" in material or "emissiveFactor" in material
                or material.get("alphaMode", "OPAQUE") != "OPAQUE"):
            if "baseColorTexture" in pbr:
                # 구조물 표본은 왼쪽 3~4열에 둔다. 지면은 16열 안쪽을 쓰지 않는다.
                uv = stream(doc, data, attrs["TEXCOORD_0"])
                if material["name"] != ground or any(not 0.125 <= u <= 0.875001 for u, _ in uv):
                    raise ValueError("바닥 UV가 구조물 팔레트와 겹칠 수 있습니다.")
            if material_id not in singles:
                singles[material_id] = len(out["materials"])
                out["materials"].append(deepcopy(material))
            keep = deepcopy(mesh)
            prim = keep["primitives"][0]
            prim["material"] = singles[material_id]
            for item, keys in [(prim, ("indices",)), (prim["attributes"], attrs)]:
                for key in keys:
                    acc = deepcopy(doc["accessors"][item[key]])
                    vi = acc["bufferView"]
                    acc["bufferView"] = add_payload(view_at(doc, data, vi), doc["bufferViews"][vi].get("target"))
                    item[key] = len(out["accessors"])
                    out["accessors"].append(acc)
            append(deepcopy(node), keep)
            continue
        if (set(material) != {"name", "extras", "doubleSided", "pbrMetallicRoughness"}
                or material["extras"] != MATERIAL_FLAGS or not material["doubleSided"]
                or set(pbr) != {"baseColorFactor", "metallicFactor", "roughnessFactor"}
                or pbr["baseColorFactor"][3] != 1):
            raise ValueError("양면 불투명 단색 PBR 재질만 묶을 수 있습니다.")
        if material_id not in slots:
            slots[material_id] = len(colors)
            # 선형 G·B 채널에 각각 거칠기와 금속성을 기록한다. 0.85 / 255 = 1 / 300.
            factors = [pbr[key] for key in ("roughnessFactor", "metallicFactor")]
            cell = [round(value * 300) for value in factors]
            if any(not 0 <= v <= 255 or abs(v / 300 - value) > 1e-7 for v, value in zip(cell, factors)):
                raise ValueError("재질의 거칠기와 금속성을 보존할 수 없습니다.")
            colors.append(cell)
        origin = node.get("translation", [0, 0, 0])
        rotation = node.get("rotation")
        first = len(arrays["POSITION"])
        count = doc["accessors"][attrs["POSITION"]]["count"]
        for point in stream(doc, data, attrs["POSITION"]):
            arrays["POSITION"].append(tuple(a + b for a, b in zip(rotate(point, rotation), origin)))
        arrays["NORMAL"].extend(rotate(value, rotation) for value in stream(doc, data, attrs["NORMAL"]))
        arrays["TEXCOORD_0"].extend(stream(doc, data, attrs["TEXCOORD_0"]))
        arrays["COLOR_0"].extend([pbr["baseColorFactor"][:3]] * count)
        arrays["TEXCOORD_1"].extend([(4 / SIZE, (4 + 4 * slots[material_id]) / SIZE)] * count)
        parts.append({
            "node": node["name"], "mesh": mesh["name"], "material": material["name"],
            "firstIndex": len(triangles), "indexCount": doc["accessors"][primitive["indices"]]["count"],
            "firstVertex": first, "vertexCount": count, "translation": origin, "rotation": rotation or [0, 0, 0, 1],
        })
        for index, in stream(doc, data, primitive["indices"]):
            if index >= count or first + index >= 65535:
                raise ValueError("원본 정점 범위나 16비트 인덱스 범위를 넘었습니다.")
            triangles.append((first + index,))
    normal_index, = [m["normalTexture"]["index"] for m in out["materials"] if "normalTexture" in m]
    normal_image = doc["textures"][normal_index]["source"]
    name = ground + "Structure"
    paint_material = {
        "name": name, "doubleSided": True, "extras": MATERIAL_FLAGS,
        "pbrMetallicRoughness": {
            "roughnessFactor": 0.85, "metallicFactor": 0.85,
            "metallicRoughnessTexture": {"index": normal_index, "texCoord": 1},
        },
    }
    merged = {
        "attributes": {key: add_stream(values, key) for key, values in arrays.items()},
        "indices": add_stream(triangles, "indices"), "material": len(out["materials"]),
    }
    out["materials"].append(paint_material)
    append({"name": name, "extras": {"parts": parts}}, {"name": name + "_Mesh", "primitives": [merged]})
    for index, image in enumerate(out["images"]):
        payload = surface_png(ground, True, colors) if index == normal_image else view_at(doc, data, image["bufferView"])
        image["bufferView"] = add_payload(payload)
    return serialize_glb(out, body), colors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path, help="병합 전 원본 GLB 디렉터리")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--output", type=Path, help="검토할 GLB 사본을 생성할 빈 디렉터리")
    mode.add_argument("--check", action="store_true", help="현재 배포 파일과 대조합니다 (기본값).")
    args = parser.parse_args()
    folder = ENVIRONMENTS / "webtoon-v7"
    assets = json.loads((folder / "manifest.json").read_text(encoding="utf8"))["assets"]
    for filename, ground in PUBLISHED.items():
        asset, = [row for row in assets if row["fileName"] == filename]
        metadata = asset["groundTextures"]
        original = refresh_ground((args.source / filename).read_bytes(), ground)
        if digest(original) != metadata["sourceSha256"]:
            raise ValueError(f"{filename}의 병합 전 형상 또는 바닥 재질이 달라졌습니다.")
        result, palette = merge(original, ground)
        if args.output:
            args.output.mkdir(parents=True, exist_ok=True)
            with (args.output / filename).open("xb") as stream:
                stream.write(result)
        elif palette != metadata["pbrPalette"] or result != (folder / filename).read_bytes():
            raise ValueError(f"{filename}의 병합 결과가 달라졌습니다.")
        print(filename, len(result), digest(result))


if __name__ == "__main__":
    main()
