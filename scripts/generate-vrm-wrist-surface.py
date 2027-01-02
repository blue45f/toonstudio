"""ToonStudio 자체 제작 CC0 원본에서 손목 보정표만 계산한다.

python3 scripts/generate-vrm-wrist-surface.py --write 로 갱신한다.
인자 없이 실행하면 HEAD 원본과 작업본의 표가 일치하는지 확인한다.
"""
import argparse
import hashlib
import json
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HERO = "apps/web/public/vrm/toonstudio-hero-v1"
BASES = "data/character-studio-assets/characters/toonstudio-modular-kit/bases"
TABLE = ROOT / "apps/web/src/domains/creator/vrm/studio-vrm-wrist-points.json"


def source(path):
    return subprocess.check_output(["git", "show", f"HEAD:{path}"], cwd=ROOT)


class Body:
    """고정한 원본의 비인터리브 속성만 읽는다. 외부 버퍼와 파일 요청은 처리하지 않는다."""

    def __init__(self, data):
        magic, version, size, length, kind = struct.unpack_from("<4sIII4s", data)
        if (magic, version, size, kind) != (b"glTF", 2, len(data), b"JSON"):
            raise ValueError("GLB 원본 형식이 달라졌습니다.")
        self.doc = json.loads(data[20:20 + length])
        self.binary = memoryview(data)[28 + length:]
        mesh = next(m for m in self.doc["meshes"] if m["name"] == "TS_Body")
        self.primitive, = mesh["primitives"]
        self.xyz = self.attribute("POSITION", "VEC3")
        self.uv = self.attribute("TEXCOORD_0", "VEC2")
        self.indices = self.read(self.primitive["indices"], "SCALAR", 5123)

    def read(self, index, shape, component=5126):
        attr = self.doc["accessors"][index]
        view = self.doc["bufferViews"][attr["bufferView"]]
        if (attr["type"] != shape or attr["componentType"] != component or "sparse" in attr
                or "byteStride" in view or view["buffer"] != 0 or sys.byteorder != "little"):
            raise ValueError("GLB 속성 구조가 달라졌습니다.")
        start = view.get("byteOffset", 0) + attr.get("byteOffset", 0)
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[shape]
        fmt = {5121: "B", 5123: "H", 5126: "f"}[component]
        end = start + attr["count"] * width * struct.calcsize(fmt)
        return self.binary[start:end].cast(fmt)

    def attribute(self, name, shape, component=5126):
        return self.read(self.primitive["attributes"][name], shape, component)

    def joint(self, name):
        # 역바인드 행렬은 균일 배율 1의 강체 변환이다. 원점은 -Rᵀt로 복원한다.
        skin, = self.doc["skins"]
        node = next(i for i, n in enumerate(self.doc["nodes"]) if n["name"] == f"mixamorig:{name}")
        start = skin["joints"].index(node) * 16
        m = self.read(skin["inverseBindMatrices"], "MAT4")[start:start + 16]
        return [-sum(m[4 * axis + k] * m[12 + k] for k in range(3)) for axis in range(3)]

    def cuff(self, sign):
        # 손에 가장 가까운 의상 끝에서 안쪽 3mm까지가 소맷단의 안팎을 잇는 테두리다.
        parts = (self.read(p["attributes"]["POSITION"], "VEC3") for m in self.doc["meshes"]
                 if m["name"].startswith("TS_HeroGar_") for p in m["primitives"])
        cloth = max(parts, key=lambda values: max(sign * x for x in values[::3]))
        end = max(sign * x for x in cloth[::3])
        rim = [i for i in range(0, len(cloth), 3) if sign * cloth[i] >= end - 0.003]
        axes = [[cloth[i + axis] for i in rim] for axis in (1, 2)]
        return end, [(min(values) + max(values)) / 2 for values in axes]


def corrected_points(body, base):
    # 내보낼 때 UV 경계가 추가로 나뉘어도 각 삼각형의 꼭짓점 순서와 UV는 같다.
    lookup = {}
    for vertex, original in zip(body.indices, base.indices, strict=True):
        if lookup.setdefault(vertex, original) != original or any(
            abs(body.uv[2 * vertex + k] - base.uv[2 * original + k]) > 1e-6 for k in (0, 1)
        ):
            raise ValueError("원본 바디와 VRM의 삼각형 대응이 달라졌습니다.")
    joints = body.attribute("JOINTS_0", "VEC4", 5121)
    weights = body.attribute("WEIGHTS_0", "VEC4")
    skin, = body.doc["skins"]
    groups = {}
    for side, sign in (("Left", 1), ("Right", -1)):
        wrist, wy, wz = body.joint(side + "Hand")
        length = abs(body.joint(side + "HandMiddle1")[0] - wrist)
        end, (cy, cz) = body.cuff(sign)
        # 가려진 첫 단면부터 손목까지 이어 붙인다. 다음 단면은 엄지 뿌리라 건드리지 않는다.
        first = max(sign * x for x in base.xyz[::3] if sign * x <= end)
        limit = sign * wrist - 0.04 * length
        if not 0 < sign * wrist - end < length or first < sign * wrist - length:
            raise ValueError("소맷단 위치가 예상한 손목 구간을 벗어났습니다.")
        for vertex, original in sorted(lookup.items()):
            x, y, z = base.xyz[3 * original:3 * original + 3]
            if not first - 0.0006 <= sign * x < sign * wrist + 0.1 * length:
                continue
            for slot in range(4 * vertex, 4 * vertex + 4):
                joint = body.doc["nodes"][skin["joints"][joints[slot]]]["name"]
                if weights[slot] > 0 and joint not in (f"mixamorig:{side}Hand", f"mixamorig:{side}ForeArm"):
                    raise ValueError("손목 보정 구간에 손가락 또는 다른 관절이 포함됐습니다.")
            # 소매 속에서는 단면을 90%로 줄이고 중심을 맞춘다. 손목에 닿기 전에 원래 굵기로 복귀한다.
            t = max(0, min(1, (sign * x - end) / (limit - end)))
            weight = 1 - t * t * (3 - 2 * t)
            y += weight * (cy - wy - 0.1 * (y - wy))
            z += weight * (cz - wz - 0.1 * (z - wz))
            key = tuple(round(value * 100_000) for value in (abs(x), y, z))
            groups.setdefault(key, []).append(sign * vertex)
    return [[*key, *indices] for key, indices in groups.items()]


def measure(model, edition):
    asset = edition or model
    data = source(f"{HERO}/{asset['file']}")
    if hashlib.sha256(data).hexdigest() != asset["sha256"]:
        raise ValueError("VRM이 배포 매니페스트와 다릅니다.")
    body = Body(data)
    archetype = model["baseArchetype"]
    base = source(f"{BASES}/{archetype}.glb")
    ref = f"Base archetype: {archetype} (SHA-256: {hashlib.sha256(base).hexdigest()})"
    if ref not in body.doc["extensions"]["VRMC_vrm"]["meta"]["references"]:
        raise ValueError("VRM 제작에 사용한 바디 원본이 다릅니다.")
    digest = hashlib.sha256(body.xyz)
    digest.update(body.indices)
    return {
        "sources": [{"file": asset["file"], "sha256": asset["sha256"], "bytes": len(data)}],
        "vertices": len(body.xyz) // 3,
        "digest": digest.hexdigest(),
        "points": corrected_points(body, Body(base)),
    }


def generate():
    manifest = json.loads(source(f"{HERO}/manifest.json"))
    if manifest["license"] != "CC0-1.0 / original" or len(manifest["avatars"]) != 8:
        raise ValueError("자체 제작 모델의 이용 조건과 구성을 확인하세요.")
    editions = {item["sourceFile"]: item for item in manifest["editions"] if item["license"] == "CC0-1.0"}
    layouts = {}
    for model in manifest["avatars"]:
        entry = measure(model, editions.get(model["file"]))
        prior = layouts.setdefault(entry["digest"], entry)
        if prior is not entry:
            if entry["points"] != prior["points"]:
                raise ValueError("같은 바디에 서로 다른 소매 보정이 필요합니다.")
            prior["sources"].extend(entry["sources"])
    return json.dumps(list(layouts.values()), separators=(",", ":")).replace("]},{", "]},\n{") + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = parser.parse_args()
    try:
        output = generate()
        if args.write:
            TABLE.write_text(output, encoding="utf-8")
        elif not TABLE.is_file() or TABLE.read_text(encoding="utf-8") != output:
            sys.exit("손목 표가 다릅니다. python3 scripts/generate-vrm-wrist-surface.py --write 로 갱신하세요.")
        print(f"손목 보정표 {'저장' if args.write else '검증'} 완료 ({len(output)}바이트)")
    except (OSError, ValueError, KeyError, IndexError, StopIteration, subprocess.CalledProcessError) as error:
        sys.exit(f"손목 표를 만들 수 없습니다. HEAD의 모델과 바디 원본을 확인하세요. {error}")
