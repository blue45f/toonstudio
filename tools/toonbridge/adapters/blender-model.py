"""자체 포함 GLB를 원본 변경 없이 Blender 편집·렌더·선화 작업으로 연결한다."""
from __future__ import annotations

import json
import math
from pathlib import Path
import runpy
import struct
import sys

MAX_GLB_BYTES = 256 * 1024 * 1024
MAX_JSON_BYTES = 16 * 1024 * 1024
OPERATIONS = {
    "export-glb": (".glb", "blender-export-glb.py"),
    "render-scene": (".png", "blender-render-scene.py"),
    "line-art": (".png", "blender-line-art.py"),
}


def validate_glb(source: Path) -> None:
    """Blender가 파일 URI를 읽기 전에 컨테이너와 외부 참조를 검사한다."""
    if source.suffix.lower() != ".glb" or not source.is_file():
        raise RuntimeError("텍스처를 포함한 .glb 입력 파일이 필요합니다.")
    size = source.stat().st_size
    if size < 20 or size > MAX_GLB_BYTES:
        raise RuntimeError("GLB 파일은 256 MiB 이하여야 하며 유효한 헤더가 있어야 합니다.")
    document = None
    with source.open("rb") as stream:
        magic, version, declared_size = struct.unpack("<4sII", stream.read(12))
        if magic != b"glTF" or version != 2 or declared_size != size:
            raise RuntimeError("GLB 헤더 또는 파일 길이가 올바르지 않습니다.")
        offset = 12
        binary_seen = False
        while offset < size:
            header = stream.read(8)
            if len(header) != 8:
                raise RuntimeError("GLB 청크 헤더가 잘렸습니다.")
            length, kind = struct.unpack("<II", header)
            if length % 4 != 0 or offset + 8 + length > size:
                raise RuntimeError("GLB 청크 길이가 올바르지 않습니다.")
            if kind == 0x4E4F534A:
                if document is not None or offset != 12 or length > MAX_JSON_BYTES:
                    raise RuntimeError("GLB JSON은 첫 청크 하나이며 16 MiB 이하여야 합니다.")
                try:
                    document = json.loads(stream.read(length))
                except (ValueError, RecursionError) as error:
                    raise RuntimeError("GLB JSON을 읽을 수 없습니다.") from error
            elif kind == 0x004E4942:
                if document is None or binary_seen:
                    raise RuntimeError("GLB 바이너리 청크 순서가 올바르지 않습니다.")
                binary_seen = True
                stream.seek(length, 1)
            else:
                raise RuntimeError("지원하지 않는 GLB 청크가 있습니다.")
            offset += 8 + length
    if not isinstance(document, dict) or not isinstance(document.get("asset"), dict) or document["asset"].get("version") != "2.0":
        raise RuntimeError("glTF 2.0 모델이 필요합니다.")
    pending = [document]
    while pending:
        value = pending.pop()
        if isinstance(value, dict):
            for key, item in value.items():
                if key == "uri" and (not isinstance(item, str) or not item.startswith("data:")):
                    raise RuntimeError("외부 파일·URL 참조는 가져올 수 없습니다. 텍스처를 GLB에 포함해 주세요.")
                pending.append(item)
        elif isinstance(value, list):
            pending.extend(value)


def parse_arguments(arguments: list[str]) -> tuple[Path, str, Path, Path | None]:
    if len(arguments) not in (3, 4):
        raise RuntimeError("GLB 입력, 작업, 결과 경로를 지정하세요.")
    source = Path(arguments[0]).resolve(strict=True)
    operation = arguments[1]
    spec = OPERATIONS.get(operation)
    if spec is None:
        raise RuntimeError("지원하지 않는 Blender 모델 작업입니다.")
    if len(arguments) != (4 if operation == "export-glb" else 3):
        raise RuntimeError("GLB 내보내기에는 별도의 Blender 편집본 경로가 필요합니다.")
    output = Path(arguments[2]).resolve(strict=False)
    editable = Path(arguments[3]).resolve(strict=False) if len(arguments) == 4 else None
    if output.suffix.lower() != spec[0] or (editable and editable.suffix.lower() != ".blend"):
        raise RuntimeError("Blender 결과 파일 확장자가 올바르지 않습니다.")
    for target in (output, editable):
        if target is not None and (target == source or target.exists()):
            raise RuntimeError("원본 또는 기존 파일을 덮어쓸 수 없습니다. 새 출력 경로를 선택하세요.")
    return source, operation, output, editable


def configure_preview() -> None:
    """원본의 크기·좌표·리그를 바꾸지 않고 모델을 감싸는 카메라를 만든다."""
    import bpy
    from mathutils import Vector

    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    points = [
        evaluated.matrix_world @ Vector(corner)
        for obj in scene.objects if obj.type == "MESH"
        for evaluated in [obj.evaluated_get(depsgraph)]
        for corner in evaluated.bound_box
    ]
    if not points or any(not math.isfinite(component) for point in points for component in point):
        raise RuntimeError("미리보기를 만들 수 있는 유한한 메시 형상이 없습니다.")
    low = Vector(tuple(min(point[axis] for point in points) for axis in range(3)))
    high = Vector(tuple(max(point[axis] for point in points) for axis in range(3)))
    center = (low + high) * 0.5
    radius = max((high - low).length * 0.5, 0.01)
    camera_data = bpy.data.cameras.new("ToonBridgePreviewCamera")
    camera = bpy.data.objects.new("ToonBridgePreviewCamera", camera_data)
    scene.collection.objects.link(camera)
    camera.location = center + Vector((1.4, -1.8, 1.2)).normalized() * radius * 4
    camera.rotation_euler = (center - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = radius * 2.4
    camera_data.clip_start = max(radius * 0.001, 0.0001)
    camera_data.clip_end = max(radius * 10, 100)
    scene.camera = camera
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    else:
        raise RuntimeError("GLB 미리보기에 Eevee 렌더 엔진이 필요합니다.")
    scene.world = bpy.data.worlds.new("ToonBridgePreviewWorld")
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (0.35, 0.35, 0.35, 1)
    background.inputs["Strength"].default_value = 0.5
    for name, direction, energy in (
        ("Key", (2, -3, 4), 850),
        ("Fill", (-3, -1, 2), 500),
        ("Rim", (1, 3, 3), 700),
    ):
        data = bpy.data.lights.new(f"ToonBridge{name}", "AREA")
        data.energy = energy * radius * radius
        data.shape = "DISK"
        data.size = radius * 3
        light = bpy.data.objects.new(f"ToonBridge{name}", data)
        scene.collection.objects.link(light)
        light.location = center + Vector(direction) * radius
        light.rotation_euler = (center - light.location).to_track_quat("-Z", "Y").to_euler()


def main() -> None:
    import bpy

    try:
        separator = sys.argv.index("--")
    except ValueError as error:
        raise RuntimeError("GLB 입력과 결과 경로를 지정하세요.") from error
    source, operation, output, editable = parse_arguments(sys.argv[separator + 1:])
    validate_glb(source)
    # ToonBridge가 전용 headless 프로세스를 시작하며 원본 .blend는 열지 않는다.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    result = bpy.ops.import_scene.gltf(filepath=str(source))
    if result != {"FINISHED"} or not any(obj.type == "MESH" for obj in bpy.context.scene.objects):
        raise RuntimeError("GLB에서 편집 가능한 메시를 가져오지 못했습니다.")
    configure_preview()
    if editable is not None:
        editable.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.file.pack_all()
        result = bpy.ops.wm.save_as_mainfile(filepath=str(editable), copy=True)
        if result != {"FINISHED"} or not editable.is_file():
            raise RuntimeError("Blender 편집본을 저장하지 못했습니다.")
    script = Path(__file__).resolve().parent / OPERATIONS[operation][1]
    original = sys.argv
    try:
        sys.argv = [str(script), "--", str(output)]
        runpy.run_path(str(script), run_name="__main__")
    finally:
        sys.argv = original


if __name__ == "__main__":
    main()
