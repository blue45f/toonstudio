"""웹툰 배경의 절차식 바닥 재질. 기존 형상과 UV를 유지한 채 내장된 두 PNG만 갱신한다."""

from __future__ import annotations

import argparse
from array import array
import json
import math
from pathlib import Path
import struct
import zlib

from refine_studio_environment_expansion import ENVIRONMENTS, digest, read_glb


# 검수에서 제외한 편의점도 재생성할 수 있지만, 보관 중인 GLB와 검수 기록은 건드리지 않는다.
PALETTES = {
    "RooftopConcrete": (163, 170, 178),
    "StreetAsphalt": (100, 109, 122),
    "StorePavement": (145, 151, 157),
}
PUBLISHED = {
    "webtoon_rooftop_utility_platform.glb": "RooftopConcrete",
    "webtoon_street_prop_pack.glb": "StreetAsphalt",
}
SIZE = 128


def _grain(x, y):
    # 정수 격자에서 골재의 밝기를 정해 실행 순서나 시드에 의존하지 않는다.
    n = ((x % SIZE) * 37 + (y % SIZE) * 101 + 11) * 31337
    n = ((n ^ (n >> 11)) * 65537) & 0xffffffff
    return ((n ^ (n >> 7)) % 127) / 63 - 1


def _surface(material, x, y):
    # 상면은 원본 큐브 UV 중 1/4 × 1/4만 쓴다. 약한 골재 명암 위에 줄눈과 모서리만 읽히게 한다.
    grain = _grain(int(x), int(y))
    cloud = math.sin(x * math.pi / 8 + math.cos(y * math.pi / 4)) * math.cos(y * math.pi / 16)
    if material == "StreetAsphalt":
        return 10 * grain + 4 * cloud, 0.075 * grain + 0.018 * cloud
    if material == "StorePavement":
        x += 4 * (int(y // 4) % 2)
    dx = abs((x + 4) % 8 - 4)
    dy = abs((y + 2) % 4 - 2) if material == "StorePavement" else abs((y + 4) % 8 - 4)
    joint = max(0, 1 - min(dx, dy))
    return 4 * grain + 3 * cloud - 25 * joint, 0.025 * grain - 0.24 * joint


def surface_rgb(material, dimension, normal):
    """Blender 이미지 순서(아래에서 위)로 sRGB 색 또는 선형 접공간 노멀을 만든다."""
    step = SIZE / dimension
    base = PALETTES[material]
    for j in range(dimension):
        for i in range(dimension):
            x, y = (i + 0.5) * step, (j + 0.5) * step
            if not normal:
                value, _ = _surface(material, x, y)
                yield tuple(round(channel + value) for channel in base)
            else:
                dx = _surface(material, x - 1, y)[1] - _surface(material, x + 1, y)[1]
                dy = _surface(material, x, y - 1)[1] - _surface(material, x, y + 1)[1]
                scale = 127.5 / math.sqrt(1 + dx * dx + dy * dy)
                yield round(127.5 + dx * scale), round(127.5 + dy * scale), round(127.5 + scale)


def blender_pixels(material, dimension, normal):
    pixels = array("f")
    for r, g, b in surface_rgb(material, dimension, normal):
        pixels.extend((r / 255, g / 255, b / 255, 1.0))
    return pixels


def _chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def surface_png(material, normal, palette=()):
    rows = surface_rgb(material, SIZE, normal)
    pixels = [b"\0" + b"".join(bytes(next(rows)) for _ in range(SIZE)) for _ in range(SIZE)]
    # 구조물은 바닥 UV 바깥의 2×2 표본만 읽는다. 노멀과 거칠기·금속성은 모두 선형 값이다.
    if normal and palette:
        if len(palette) > 28:
            raise ValueError("노멀 맵 여백에 넣을 수 있는 재질 수를 초과했습니다.")
        for slot, (roughness, metallic) in enumerate(palette):
            center = 4 + slot * 4
            for y in (center - 1, center):
                row = bytearray(pixels[SIZE - 1 - y])
                row[1 + 3 * 3:1 + 3 * 5] = bytes((128, roughness, metallic)) * 2
                pixels[SIZE - 1 - y] = bytes(row)
    header = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", header)
            + _chunk(b"IDAT", zlib.compress(b"".join(reversed(pixels)), 9)) + _chunk(b"IEND", b""))


def refresh_ground(data, material, palette=()):
    doc, binary = read_glb(data)
    mat, = [m for m in doc["materials"] if m.get("name") == material]
    pbr_maps = [m["pbrMetallicRoughness"].get("metallicRoughnessTexture") for m in doc["materials"]]
    expected = [{"index": mat["normalTexture"]["index"], "texCoord": 1}] if palette else []
    if [texture for texture in pbr_maps if texture] != expected:
        raise ValueError("구조물 재질과 바닥 텍스처 팔레트 구성이 다릅니다.")
    targets = {}
    for normal, texture in [(False, mat["pbrMetallicRoughness"]["baseColorTexture"]), (True, mat["normalTexture"])]:
        image = doc["images"][doc["textures"][texture["index"]]["source"]]
        suffix = "Normal" if normal else "Color"
        if image.get("name") != f"{material}_{suffix}{SIZE}" or image.get("mimeType") != "image/png":
            raise ValueError(f"{material}의 내장 {suffix} 이미지 구성이 달라졌습니다.")
        targets[image["bufferView"]] = surface_png(material, normal, palette)
    if len(targets) != 2 or len(doc["images"]) != 2 or any(a.get("bufferView") in targets for a in doc["accessors"]):
        raise ValueError("독립적인 이미지 버퍼 두 개가 필요합니다.")
    packed = bytearray()
    for index, view in enumerate(doc["bufferViews"]):
        if view.get("buffer", 0) != 0 or "extensions" in view:
            raise ValueError("외부 참조나 압축이 없는 단일 버퍼가 필요합니다.")
        start = view.get("byteOffset", 0)
        if start < 0 or start + view["byteLength"] > len(binary):
            raise ValueError("버퍼 범위를 벗어난 원본을 다시 확인하세요.")
        payload = targets.get(index, binary[start:start + view["byteLength"]])
        packed.extend(bytes(-len(packed) % 4))
        view.update(byteOffset=len(packed), byteLength=len(payload))
        packed.extend(payload)
    return serialize_glb(doc, packed)


def serialize_glb(doc, packed):
    doc["buffers"][0]["byteLength"] = len(packed)
    packed.extend(bytes(-len(packed) % 4))
    header = json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    header += b" " * (-len(header) % 4)
    return (struct.pack("<4sIII4s", b"glTF", 2, 28 + len(header) + len(packed), len(header), b"JSON")
            + header + struct.pack("<I4s", len(packed), b"BIN\0") + packed)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--output", type=Path, help="검토할 GLB 사본을 저장할 빈 디렉터리")
    mode.add_argument("--check", action="store_true", help="수정하지 않고 지면 텍스처 재현성을 검사합니다 (기본값).")
    args = parser.parse_args()
    source = ENVIRONMENTS / "webtoon-v7"
    assets = json.loads((source / "manifest.json").read_text(encoding="utf8"))["assets"]
    if args.output and any((args.output / name).exists() for name in PUBLISHED):
        raise FileExistsError("출력 경로에 같은 이름의 파일이 있습니다. 빈 디렉터리를 선택하세요.")
    for name, material in PUBLISHED.items():
        asset, = [a for a in assets if a["fileName"] == name]
        data = (source / name).read_bytes()
        if len(data) != asset["byteSize"] or digest(data) != asset["sha256"]:
            raise ValueError(f"매니페스트와 다른 원본입니다. 파일을 확인하세요. {name}")
        updated = refresh_ground(data, material, asset["groundTextures"].get("pbrPalette", []))
        if args.output:
            args.output.mkdir(parents=True, exist_ok=True)
            with (args.output / name).open("xb") as stream:
                stream.write(updated)
        elif updated != data:
            raise ValueError(f"{name}의 지면 텍스처가 다릅니다. --output으로 다시 생성해 검토하세요.")
        print(name, len(updated), digest(updated))


if __name__ == "__main__":
    main()
