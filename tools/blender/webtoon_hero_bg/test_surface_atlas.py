"""실제 아틀라스 함수의 실수 축소·PNG 양자화 회귀. Blender 실행은 별도다."""

import ast
from pathlib import Path
import struct
import tempfile
import unittest
import zlib

import numpy as np


def load_pixel_functions():
    # bpy 초기화 없이 원본의 두 순수 함수를 그대로 실행한다.
    source = Path(__file__).with_name("surface_atlas.py")
    module = ast.parse(source.read_text(encoding="utf-8"))
    save = next(node for node in module.body if isinstance(node, ast.FunctionDef) and node.name == "save_png")
    build = next(node for node in module.body if isinstance(node, ast.FunctionDef) and node.name == "build_atlas_material")
    downsample = next(node for node in build.body if isinstance(node, ast.FunctionDef) and node.name == "_downsample_2x")
    namespace = {"np": np, "Path": Path, "struct": struct, "zlib": zlib}
    selected = ast.fix_missing_locations(ast.Module(body=[save, downsample], type_ignores=[]))
    exec(compile(selected, str(source), "exec"), namespace)
    return namespace["save_png"], namespace["_downsample_2x"]


def decode_generated_png(path):
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise AssertionError("PNG 서명 불일치")
    offset, compressed, dimensions = 8, bytearray(), None
    while offset < len(data):
        length = struct.unpack_from(">I", data, offset)[0]
        tag, payload = data[offset + 4:offset + 8], data[offset + 8:offset + 8 + length]
        crc = struct.unpack_from(">I", data, offset + 8 + length)[0]
        if zlib.crc32(tag + payload) & 0xFFFFFFFF != crc:
            raise AssertionError("PNG CRC 불일치")
        if tag == b"IHDR":
            width, height, depth, color, _, _, interlace = struct.unpack(">2I5B", payload)
            if (depth, color, interlace) != (8, 2, 0):
                raise AssertionError("생성 PNG의 RGB8 계약 불일치")
            dimensions = width, height
        elif tag == b"IDAT":
            compressed.extend(payload)
        offset += length + 12
    width, height = dimensions
    rows = np.frombuffer(zlib.decompress(compressed), dtype=np.uint8).reshape(height, width * 3 + 1)
    if np.any(rows[:, 0]):
        raise AssertionError("생성 PNG의 비필터 행 계약 불일치")
    return rows[:, 1:].reshape(height, width, 3)


class AtlasPixelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        save, downsample = load_pixel_functions()
        cls.save = staticmethod(save)
        cls.downsample = staticmethod(downsample)

    def png_pixels(self, pixels):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "map.png"
            self.save(path, pixels)
            return decode_generated_png(path).copy()

    def test_normal_float_survives_downsample_until_png_quantization(self):
        normal = np.broadcast_to(np.array([0.5, 0.5, 1.0], np.float32), (2048, 4, 3))
        result = self.downsample(normal)
        self.assertEqual(result.dtype, np.float32)
        self.assertEqual(result.shape, (1024, 2, 3))
        self.assertEqual(float(result.min()), 0.5)
        np.testing.assert_array_equal(self.png_pixels(result)[0, 0], [128, 128, 255])

    def test_orm_retains_ao_roughness_and_metallic(self):
        orm = np.broadcast_to(np.array([1.0, 0.6, 0.12], np.float32), (2048, 4, 3))
        result = self.downsample(orm)
        self.assertEqual(result.dtype, np.float32)
        np.testing.assert_allclose(result[0, 0], [1.0, 0.6, 0.12], rtol=1e-7)
        np.testing.assert_array_equal(self.png_pixels(result)[0, 0], [255, 153, 31])

    def test_float_gradient_keeps_subpixel_averages_and_many_png_levels(self):
        gradient = np.linspace(0.1, 0.9, 2048, dtype=np.float32)
        source = np.broadcast_to(gradient[:, None, None], (2048, 4, 3))
        result = self.downsample(source)
        expected = (gradient[::2] + gradient[1::2]) / 2
        np.testing.assert_allclose(result[:, 0, 0], expected, atol=1e-7)
        self.assertGreater(float(result.min()), 0.1)
        self.assertLess(float(result.max()), 0.9)
        decoded = self.png_pixels(result)
        self.assertGreater(len(np.unique(decoded[:, 0, 0])), 190)
        self.assertTrue(np.all(np.diff(decoded[:, 0, 0].astype(int)) >= 0))

    def test_mobile_float_maps_are_not_changed(self):
        source = np.full((1024, 4, 3), 0.5, dtype=np.float32)
        self.assertIs(self.downsample(source), source)
        np.testing.assert_array_equal(self.png_pixels(source)[0, 0], [128, 128, 128])

    def test_byte_input_keeps_existing_truncation_contract(self):
        source = np.empty((2048, 2, 3), dtype=np.uint8)
        source[::2] = [10, 21, 240]
        source[1::2] = [31, 42, 255]
        result = self.downsample(source)
        self.assertEqual(result.dtype, np.uint8)
        np.testing.assert_array_equal(self.png_pixels(result)[0, 0], [20, 31, 247])

    def test_single_channel_and_float64_preserve_type(self):
        source = np.full((4, 2048), 0.37, dtype=np.float64)
        result = self.downsample(source)
        self.assertEqual(result.dtype, np.float64)
        self.assertEqual(result.shape, (2, 1024))
        np.testing.assert_array_equal(result, np.full((2, 1024), 0.37))


if __name__ == "__main__":
    unittest.main()
