"""정점 공유 후에도 재질, 면 방향과 UV 경계를 포함해 삼각형의 원래 속성이 남는지 확인한다."""

import json
import struct
import unittest

import numpy as np

from generate_self_authored_environment_pack import (
    ARCHIVED, ASSETS, merge_manifest,
    STEEL, _index_identical_vertices, _srgb_to_linear, box, build_glb, hex_rgb, part_triangles,
)


class AuthoredEnvironmentVerticesTest(unittest.TestCase):
    def test_attributes_must_be_equal(self):
        # 같은 좌표의 법선, UV, 색 가운데 하나만 달라도 분리한다. 근삿값으로 합치지 않는다.
        rows = np.ones((9, 11), dtype=np.float32)
        rows[:, 2] = 0
        rows[1, 0] = np.nextafter(np.float32(1), np.float32(2))
        rows[3, 4] = -1
        rows[4, 7] = .75
        rows[5, 8] = .5
        rows[6, 2] = -0.0
        rows[7] = rows[1]
        rows[8] = rows[4]
        attributes = np.split(rows, (3, 6, 8), axis=1)
        *shared, indices = _index_identical_vertices(*attributes)
        self.assertEqual(indices.dtype, np.uint32)
        np.testing.assert_array_equal(indices, [0, 1, 0, 2, 3, 4, 0, 1, 3])
        for expected, actual in zip(attributes, shared):
            np.testing.assert_array_equal(actual[indices], expected)

    def test_active_pack_edges_have_at_most_two_incident_faces(self):
        for asset in ASSETS:
            if asset["slug"] in ARCHIVED:
                continue
            with self.subTest(place=asset["slug"]):
                positions = np.vstack([part_triangles(p)[0] for p in asset["build"]()])
                _, index = np.unique(positions, axis=0, return_inverse=True)
                faces = index.reshape(-1, 3)
                edges = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
                self.assertFalse(np.any(edges[:, 0] == edges[:, 1]))
                _, counts = np.unique(np.sort(edges, axis=1), axis=0, return_counts=True)
                self.assertLessEqual(int(counts.max()), 2)

    def test_one_record_update_preserves_archived_entries_and_catalog_order(self):
        original = [{"id": a["id"], "sha256": "original"} for a in ASSETS]
        change = dict(original[0], sha256="changed")
        self.assertEqual(merge_manifest(original, [change])["assets"], [change, *original[1:]])

    def test_exported_glb_preserves_triangle_order_and_material_boundaries(self):
        parts = [
            box(0, 1, 0, .6, .7, .8, "#445566"),
            box(0, 1, 0, .6, .7, .8, "#aaccee"),
            box(1, 1, 0, .6, .7, .8, STEEL),
        ]
        asset = {"id": "sample", "slug": "sample"}
        data, _, count, _, materials = build_glb(asset, parts)
        self.assertEqual(count, 2)
        self.assertEqual(materials, 2)
        size, = struct.unpack_from("<I", data, 12)
        doc = json.loads(data[20:20 + size])
        body = memoryview(data)[28 + size:]

        def unpack(index):
            field = doc["accessors"][index]
            view = doc["bufferViews"][field["bufferView"]]
            dtype = {5125: "<u4", 5126: "<f4"}[field["componentType"]]
            width = {"SCALAR": 1, "VEC3": 3, "VEC2": 2}[field["type"]]
            return np.frombuffer(body, dtype, field["count"] * width, view["byteOffset"]).reshape(-1, width)

        for mesh, group in zip(doc["meshes"], (parts[:2], parts[2:])):
            primitive, = mesh["primitives"]
            ids = unpack(primitive["indices"]).ravel()
            attrs = primitive["attributes"]
            expected_pos, expected_normals, expected_colors = [], [], []
            for part in group:
                pos, nor = part_triangles(part)
                expected_pos.append(pos)
                expected_normals.append(nor)
                color = [_srgb_to_linear(c) for c in hex_rgb(part["color"])]
                expected_colors.append(np.broadcast_to(np.array(color, dtype=np.float32), pos.shape))
            vertices = unpack(attrs["POSITION"])
            self.assertLess(len(vertices), len(ids))
            np.testing.assert_array_equal(vertices[ids], np.vstack(expected_pos))
            np.testing.assert_array_equal(unpack(attrs["NORMAL"])[ids], np.vstack(expected_normals))
            np.testing.assert_array_equal(unpack(attrs["COLOR_0"])[ids], np.vstack(expected_colors))
            xyz = np.vstack(expected_pos)
            axis = np.argmax(np.abs(np.vstack(expected_normals)), axis=1)
            uv = np.column_stack((np.where(axis == 0, xyz[:, 2], xyz[:, 0]),
                                  np.where(axis == 1, xyz[:, 2], xyz[:, 1]))) * .5
            np.testing.assert_array_equal(unpack(attrs["TEXCOORD_0"])[ids], uv)


if __name__ == "__main__":
    unittest.main()
