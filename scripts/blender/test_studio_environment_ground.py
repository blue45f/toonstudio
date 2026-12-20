"""실제 원고용 GLB의 바닥색, 접공간 노멀, 형상과 보관본의 검수 경계를 검사한다."""

import json
import math
import struct
import unittest
import zlib

from combine_environment_structures import rotate, stream, view_at
from studio_environment_ground import (
    ENVIRONMENTS, PALETTES, PUBLISHED, SIZE, blender_pixels, digest, read_glb, refresh_ground, surface_png,
)


def unpack_pixels(png):
    # 이 생성기는 8비트 RGB, 필터 0, 단일 IDAT만 기록한다.
    header = png[16:29]
    if header != struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0) or png[37:41] != b"IDAT":
        raise ValueError("128×128 RGB PNG가 아닙니다.")
    size, = struct.unpack_from(">I", png, 33)
    content = zlib.decompress(png[41:41 + size])
    width = 1 + SIZE * 3
    if len(content) != SIZE * width or any(content[::width]):
        raise ValueError("PNG 행 구성이 다릅니다.")
    return b"".join(content[i*width + 1:(i+1)*width] for i in reversed(range(SIZE)))


def part_digest(doc, binary):
    """병합 전과 같은 부품별 월드 좌표·법선·UV·면 방향·표면 계수를 비교한다."""
    root = doc["nodes"][doc["scenes"][0]["nodes"][0]]
    records = []
    for node_id in root["children"]:
        node = doc["nodes"][node_id]
        mesh = doc["meshes"][node["mesh"]]
        primitive, = mesh["primitives"]
        material = doc["materials"][primitive["material"]]
        pbr = material["pbrMetallicRoughness"]
        attrs = {key: list(stream(doc, binary, index)) for key, index in primitive["attributes"].items()}
        indices = list(stream(doc, binary, primitive["indices"]))
        rotation = node.get("rotation", [0, 0, 0, 1])
        origin = node.get("translation", [0, 0, 0])
        parts = node.get("extras", {}).get("parts")
        if parts:
            texture = pbr["metallicRoughnessTexture"]
            image = doc["images"][doc["textures"][texture["index"]]["source"]]
            pixels = unpack_pixels(bytes(view_at(doc, binary, image["bufferView"])))
            palette_uv = attrs["TEXCOORD_" + str(texture["texCoord"])]
        else:
            parts = [{
                "node": node["name"], "mesh": mesh["name"], "material": material["name"],
                "firstIndex": 0, "indexCount": len(indices), "firstVertex": 0, "vertexCount": len(attrs["POSITION"]),
                "translation": origin, "rotation": rotation,
            }]
        covered = index_count = 0
        for part in parts:
            if (covered, index_count) != (part["firstVertex"], part["firstIndex"]):
                raise ValueError("부품의 인덱스나 정점 범위가 이어지지 않습니다.")
            signature = {k: v for k, v in part.items() if k not in ("firstIndex", "firstVertex")}
            signature["doubleSided"] = material["doubleSided"]
            if "normalTexture" in material or "extensions" in material:
                signature["materialDefinition"] = material
            payload = bytearray(json.dumps(signature, sort_keys=True).encode())
            for i in range(covered, covered + part["vertexCount"]):
                vertex = [a + b for a, b in zip(rotate(attrs["POSITION"][i], rotation), origin)]
                normal = rotate(attrs["NORMAL"][i], rotation)
                payload.extend(struct.pack("<8f", *vertex, *normal, *attrs["TEXCOORD_0"][i]))
                if "COLOR_0" in attrs:
                    u, v = palette_uv[i]
                    offset = 3 * ((SIZE - round(v * SIZE)) * SIZE + round(u * SIZE))
                    _, green, blue = pixels[offset:offset + 3]
                    color = attrs["COLOR_0"][i]
                    rough, metal = green / 255, blue / 255
                else:
                    color = pbr.get("baseColorFactor", [1, 1, 1, 1])[:3]
                    rough = metal = 1
                payload.extend(struct.pack("<5f", *color, pbr["roughnessFactor"] * rough, pbr["metallicFactor"] * metal))
            for index, in indices[index_count:index_count + part["indexCount"]]:
                if not covered <= index < covered + part["vertexCount"]:
                    raise ValueError("다른 부품의 정점을 참조합니다.")
                payload.extend(struct.pack("<H", index - covered))
            records.append(digest(payload))
            covered += part["vertexCount"]
            index_count += part["indexCount"]
        if len(indices) != index_count or any(len(values) != covered for values in attrs.values()):
            raise ValueError("부품의 메시에 사용하지 않은 데이터가 남았습니다.")
    return digest("".join(sorted(records)).encode())


class EnvironmentGroundTest(unittest.TestCase):
    def test_blender_channels_match_embedded_pixels(self):
        for name in PALETTES:
            for normal in (False, True):
                with self.subTest(material=name, normal=normal):
                    raw = unpack_pixels(surface_png(name, normal))
                    channels = blender_pixels(name, SIZE, normal)
                    self.assertEqual(raw, bytes(round(v * 255) for i, v in enumerate(channels) if i % 4 != 3))
                    if normal:
                        self.assertGreaterEqual(min(raw[2::3]), 250)
                        self.assertGreater(max(raw[::3]) - min(raw[::3]), 20)
                        for rgb in struct.iter_unpack("BBB", raw):
                            length = math.sqrt(sum((c / 127.5 - 1) ** 2 for c in rgb))
                            self.assertAlmostEqual(length, 1, delta=0.008)
                    else:
                        self.assertGreater(min(raw), 60)
                        self.assertGreater(max(raw[::3]) - min(raw[::3]), 18)

    def test_published_mesh_buffers_and_previews(self):
        # 병합 전 원본 GLB에서 직접 계산한 부품별 이름·변환·삼각형·PBR 값이다.
        originals = {
            "RooftopConcrete": "sha256:9038155e48778ec48867c49c38306ca9f415bdfbf551af7e024a1358c8b0c27f",
            "StreetAsphalt": "sha256:de28cfc2912a314fc97704e7f3419b5ad356d16ca5745b6dcaf04c1edd1715cd",
        }
        folder = ENVIRONMENTS / "webtoon-v7"
        manifest = json.loads((folder / "manifest.json").read_text(encoding="utf8"))
        by_name = {a["fileName"]: a for a in manifest["assets"]}
        for file, name in PUBLISHED.items():
            with self.subTest(file=file):
                row = by_name[file]
                data = (folder / file).read_bytes()
                self.assertEqual(row["sha256"], digest(data))
                self.assertEqual(row["byteSize"], len(data))
                self.assertEqual(row["metrics"]["bytes"], len(data))
                self.assertEqual(row["previewReview"]["reviewedModelSha256"], digest(data))
                image = (folder / "thumbnails" / file.replace(".glb", ".png")).read_bytes()
                self.assertEqual(row["previewReview"]["reviewedImageSha256"], digest(image))
                self.assertEqual(struct.unpack_from(">II", image, 16), (960, 720))
                palette = row["groundTextures"]["pbrPalette"]
                self.assertEqual(digest(refresh_ground(data, name, palette)), digest(data))
                with self.assertRaisesRegex(ValueError, "팔레트"):
                    refresh_ground(data, name)
                doc, binary = read_glb(data)
                self.assertEqual(part_digest(doc, binary), originals[name])
                draws = sum(len(m["primitives"]) for m in doc["meshes"])
                self.assertLessEqual(draws, 4)
                self.assertEqual(draws, row["metrics"]["drawCalls"])
                self.assertEqual(len(doc["images"]), 2)
                self.assertEqual(len(doc["textures"]), 2)
        self.assertNotIn("webtoon_corner_store_facade.glb", PUBLISHED)


if __name__ == "__main__":
    unittest.main()
