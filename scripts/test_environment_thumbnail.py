"""모형 미리보기의 겹친 면, 정사각형 오려내기와 재현성을 검증한다."""

from copy import deepcopy
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import unittest
import zlib

import numpy as np

from generate_self_authored_environment_pack import render_thumbnail


class EnvironmentThumbnailTest(unittest.TestCase):
    def test_coplanar_signs_fit_rounded_square_without_speckles(self):
        parts = []
        for x, y in ((-1.5, .4), (1.5, 3.65)):
            vertices = [(x + u, y + v, 0.) for u, v in ((-.3, -.3), (.3, -.3), (.3, .3), (-.3, .3))]
            # 첫 면과 정확히 겹치는 다른 대각선의 면과 뒷면을 구분한다.
            for color, triangles in (("#182133", [(0, 1, 2), (0, 2, 3)]),
                                     ("#ff0000", [(1, 2, 3), (1, 3, 0)])):
                parts.append({"shape": "mesh", "color": color, "vertices": vertices, "indices": triangles})
            parts.append({"shape": "mesh", "color": "#00ff00", "indices": [(0, 2, 1), (0, 3, 2)],
                          "vertices": [(u, v, .04) for u, v, _ in vertices]})
        original = deepcopy(parts)
        with TemporaryDirectory() as folder:
            path = Path(folder) / "sign.png"
            render_thumbnail(parts, path, 193, 145)
            data = path.read_bytes()
            render_thumbnail(parts, path, 193, 145)
            self.assertEqual(data, path.read_bytes())
        self.assertEqual(parts, original)

        # 생성기가 내보내는 RGB8 단일 IDAT의 실제 색을 별도 PNG 패키지 없이 읽는다.
        self.assertEqual(struct.unpack_from(">IIBB", data, 16), (193, 145, 8, 2))
        size, kind = struct.unpack_from(">I4s", data, 33)
        self.assertEqual(kind, b"IDAT")
        rows = np.frombuffer(zlib.decompress(data[41:41 + size]), np.uint8).reshape(145, -1)
        self.assertFalse(rows[:, 0].any())
        rgb = rows[:, 1:].reshape(145, 193, 3).astype(int)
        self.assertFalse(((rgb[:, :, :2] - rgb[:, :, 2:]) > 80).any())
        y, x = np.nonzero(np.all(rgb < 85, axis=2))
        self.assertGreater(np.count_nonzero(x < 96), 50)
        self.assertGreater(np.count_nonzero(x > 96), 50)
        # 52×52, 모서리 반지름 8px인 카드에서 피사체가 가장자리 안쪽에 남는다.
        square = np.abs(np.column_stack([x - 96, y - 72])) * (52 / 145)
        radius = np.linalg.norm(np.maximum(square - 18, 0), axis=1)
        self.assertLess(radius.max(), 7.25)


if __name__ == "__main__":
    unittest.main()
