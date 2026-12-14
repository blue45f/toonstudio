"""실제 Blender에서 생성 GLB의 재질·변형·동작·편집본·미리보기를 검증한다."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import runpy
import struct
import sys
from tempfile import TemporaryDirectory

import bpy

ADAPTER = Path(__file__).resolve().parents[1] / "adapters/blender-model.py"


def run_adapter(source: Path, operation: str, output: Path, editable: Path | None = None) -> None:
    original = sys.argv
    try:
        sys.argv = [str(ADAPTER), "--", str(source), operation, str(output)]
        if editable is not None:
            sys.argv.append(str(editable))
        runpy.run_path(str(ADAPTER), run_name="__main__")
    finally:
        sys.argv = original


def document(path: Path) -> dict:
    with path.open("rb") as stream:
        magic, version, size, length, kind = struct.unpack("<4sIIII", stream.read(20))
        assert magic == b"glTF" and version == 2 and size == path.stat().st_size
        assert kind == 0x4E4F534A
        return json.loads(stream.read(length))


def image_metrics(path: Path) -> dict:
    assert struct.unpack_from(">II", path.read_bytes(), 16) == (1024, 1024)
    image = bpy.data.images.load(str(path), check_existing=False)
    try:
        pixels = list(image.pixels)
        metrics = {"visible": 0, "colored": 0, "dark": 0, "white": 0}
        for index in range(0, len(pixels), 4):
            if pixels[index + 3] <= 0.5:
                continue
            low = min(pixels[index:index + 3])
            high = max(pixels[index:index + 3])
            metrics["visible"] += 1
            metrics["colored"] += int(high - low > 0.15)
            metrics["dark"] += int(high < 0.5)
            metrics["white"] += int(low > 0.95)
        return metrics
    finally:
        bpy.data.images.remove(image)


def main() -> None:
    with TemporaryDirectory(prefix="toonbridge-model-integration-") as temporary:
        directory = Path(temporary)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.mesh.primitive_cube_add(location=(2.0, -3.0, 1.0))
        model = bpy.context.object
        model.name = "GeneratedTexturedProp"
        model.scale = (0.4, 0.3, 0.6)
        model.shape_key_add(name="Basis")
        expression = model.shape_key_add(name="Stretch")
        expression.data[0].co.z += 0.15
        model.keyframe_insert(data_path="location", frame=1)
        model.location.x += 0.25
        model.keyframe_insert(data_path="location", frame=8)
        bpy.context.scene.frame_set(1)
        material = bpy.data.materials.new("GeneratedMaterial")
        material.use_nodes = True
        texture = bpy.data.images.new("EmbeddedChecker", 2, 2)
        texture.pixels[:] = [1, 0.05, 0.1, 1, 0.05, 0.2, 1, 1] * 2
        texture.pack()
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = texture
        shader = material.node_tree.nodes.get("Principled BSDF")
        material.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
        model.data.materials.append(material)
        source = directory / "generated.glb"
        bpy.ops.export_scene.gltf(filepath=str(source), export_format="GLB", export_animations=True)
        source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
        before = document(source)
        assert before.get("images") and before.get("animations"), "입력 fixture에 재질·동작이 없습니다."

        output = directory / "roundtrip.glb"
        editable = directory / "editable.blend"
        run_adapter(source, "export-glb", output, editable)
        after = document(output)
        assert after.get("images") and all("bufferView" in item for item in after["images"])
        assert after.get("animations"), "애니메이션이 왕복 중 사라졌습니다."
        assert any(primitive.get("targets") for mesh in after["meshes"] for primitive in mesh["primitives"])
        assert editable.stat().st_size > 0
        bpy.ops.wm.open_mainfile(filepath=str(editable))
        meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
        assert len(meshes) == 1, "미리보기 큐브가 편집본에 섞였습니다."
        assert meshes[0].data.shape_keys is not None
        assert bpy.context.scene.camera is not None
        assert any(image.packed_file is not None for image in bpy.data.images if image.type == "IMAGE")
        assert any(abs(obj.matrix_world.translation.x - 2.0) < 0.0001 for obj in meshes), "모델 좌표가 변경됐습니다."

        preview = directory / "preview.png"
        run_adapter(source, "render-scene", preview)
        preview_metrics = image_metrics(preview)
        assert preview_metrics["visible"] > 1000 and preview_metrics["colored"] > 1000, preview_metrics
        lines = directory / "lines.png"
        run_adapter(source, "line-art", lines)
        line_metrics = image_metrics(lines)
        assert line_metrics["dark"] > 0 and line_metrics["white"] > 1000, line_metrics
        assert hashlib.sha256(source.read_bytes()).hexdigest() == source_hash
        print("RESULT " + json.dumps({
            "version": bpy.app.version_string,
            "materialTexturePreserved": True,
            "shapeKeysPreserved": True,
            "animationPreserved": True,
            "editableBlendPacked": True,
            "modelTransformPreserved": True,
            "sourceUnchanged": True,
            "preview": preview_metrics,
            "lineArt": line_metrics,
        }, ensure_ascii=False))


if __name__ == "__main__":
    main()
