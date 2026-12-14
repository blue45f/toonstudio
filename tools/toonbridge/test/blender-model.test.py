"""Blender 설치 없이 GLB 컨테이너·참조·출력 보존 경계를 확인한다."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "adapters/blender-model.py"
SPEC = importlib.util.spec_from_file_location("blender_model", SCRIPT)
adapter = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(adapter)


def glb(document: dict, binary: bytes = b"\0\0\0\0") -> bytes:
    data = json.dumps(document).encode("utf-8")
    data += b" " * (-len(data) % 4)
    chunks = struct.pack("<II", len(data), 0x4E4F534A) + data
    chunks += struct.pack("<II", len(binary), 0x004E4942) + binary
    return struct.pack("<4sII", b"glTF", 2, len(chunks) + 12) + chunks


class BlenderModelValidation(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = TemporaryDirectory(prefix="toonbridge-glb-validation-")
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        self.source = self.directory / "source.glb"
        self.source.write_bytes(glb({"asset": {"version": "2.0"}}))

    def test_embedded_resources_are_accepted(self) -> None:
        self.source.write_bytes(glb({
            "asset": {"version": "2.0"},
            "buffers": [{"byteLength": 4}],
            "images": [{"bufferView": 0}, {"uri": "data:image/png;base64,aGVsbG8="}],
        }))
        adapter.validate_glb(self.source)

    def test_external_buffer_image_and_extension_uris_are_rejected(self) -> None:
        for uri in ["texture.png", "../private.env", "file:///etc/passwd", "https://example.com/a", "DATA:image/png;base64,eA==", None]:
            for location in ("buffers", "images", "extensions"):
                with self.subTest(uri=uri, location=location):
                    self.source.write_bytes(glb({"asset": {"version": "2.0"}, location: [{"uri": uri}]}))
                    with self.assertRaisesRegex(RuntimeError, "외부 파일"):
                        adapter.validate_glb(self.source)

    def test_invalid_container_and_metadata_are_rejected(self) -> None:
        valid = self.source.read_bytes()
        for data in [
            b"not a GLB file",
            valid[:-1],
            valid + b"tail",
            valid[:4] + struct.pack("<I", 1) + valid[8:],
            glb({"asset": None}),
            glb({"asset": {"version": "1.0"}}),
            glb({"asset": {"version": "2.0"}}, b"x"),
        ]:
            with self.subTest(data=data[:20]):
                self.source.write_bytes(data)
                with self.assertRaises(RuntimeError):
                    adapter.validate_glb(self.source)

    def test_json_budget_and_total_size_are_checked_before_reading_body(self) -> None:
        oversized = struct.pack("<4sIIII", b"glTF", 2, adapter.MAX_JSON_BYTES + 24, adapter.MAX_JSON_BYTES + 4, 0x4E4F534A)
        with self.source.open("wb") as stream:
            stream.write(oversized)
            stream.truncate(adapter.MAX_JSON_BYTES + 24)
        with self.assertRaisesRegex(RuntimeError, "16 MiB"):
            adapter.validate_glb(self.source)
        with self.source.open("wb") as stream:
            stream.truncate(adapter.MAX_GLB_BYTES + 1)
        with self.assertRaisesRegex(RuntimeError, "256 MiB"):
            adapter.validate_glb(self.source)

    def test_source_and_existing_outputs_are_preserved(self) -> None:
        before = self.source.read_bytes()
        output = self.directory / "output.glb"
        editable = self.directory / "model.blend"
        for target in [self.source, output]:
            target.write_bytes(before)
            with self.assertRaisesRegex(RuntimeError, "덮어쓸"):
                adapter.parse_arguments([str(self.source), "export-glb", str(target), str(editable)])
        output.unlink()
        editable.write_text("keep this")
        with self.assertRaisesRegex(RuntimeError, "덮어쓸"):
            adapter.parse_arguments([str(self.source), "export-glb", str(output), str(editable)])
        self.assertEqual(self.source.read_bytes(), before)
        self.assertEqual(editable.read_text(), "keep this")

    def test_operation_and_output_contracts_are_enforced(self) -> None:
        for arguments in [
            [str(self.source), "execute-python", str(self.directory / "out.png")],
            [str(self.source), "export-glb", str(self.directory / "out.glb")],
            [str(self.source), "render-scene", str(self.directory / "out.blend")],
            [str(self.source), "line-art", str(self.directory / "out.png"), str(self.directory / "out.blend")],
        ]:
            with self.subTest(arguments=arguments), self.assertRaises(RuntimeError):
                adapter.parse_arguments(arguments)


if __name__ == "__main__":
    unittest.main()
