"""Blender 없이 유적 분수의 기하, 정점색과 교체 대상을 검증한다."""

from collections import Counter
import importlib.util
from math import hypot, isfinite
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "blender" / "rune_fountain.py"
spec = importlib.util.spec_from_file_location(SCRIPT.stem, SCRIPT)
if spec is None or spec.loader is None:
    raise RuntimeError(f"{SCRIPT}을 불러올 수 없습니다.")
fountain = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fountain)


class RuneFountainTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # 원본 기둥은 반지름 4.55m인 원 위에서 같은 간격을 두지 않는다.
        cls.columns = [(fountain.radial(a, 4.55, .36), h) for a, h in zip(
            (.25, 1.35, 2.45, 3.55, 4.65, 5.75), (4.8, 3.6, 5.4, 2.9, 4.2, 5.1))]
        cls.groups = fountain.fountain_surfaces(cls.columns)

    def test_geometry_is_closed_and_has_no_degenerate_faces(self):
        for group in self.groups:
            with self.subTest(name=group.name):
                points = group.vertices
                self.assertTrue(all(isfinite(v) for p in points for v in p))
                edges = Counter()
                for face in group.faces:
                    a, b, c = (points[i] for i in face)
                    normal = (b - a).cross(c - a)
                    self.assertGreater(sum(v*v for v in normal), 1e-13)
                    edges.update(zip(face, face[1:] + face[:1]))
                self.assertTrue(all(n == 1 and edges[b, a] == 1 for (a, b), n in edges.items()))

    def test_rebuild_keeps_geometry_and_material_budget(self):
        self.assertEqual(len(self.groups), 5)
        self.assertLess(sum(len(g.vertices) for g in self.groups), 30000)
        self.assertLess(sum(len(g.faces) for g in self.groups), 52000)
        for group, rebuilt in zip(self.groups, fountain.fountain_surfaces(self.columns)):
            with self.subTest(name=group.name):
                self.assertTrue(group.vertices == rebuilt.vertices)
                self.assertTrue(group.faces == rebuilt.faces)
                self.assertTrue(group.colors == rebuilt.colors)
                self.assertTrue(group.facets == rebuilt.facets)

    def test_gem_has_independent_gradients_at_shared_corners(self):
        _, gold, gem, water, _ = self.groups
        self.assertGreater(gold.metallic, gem.metallic)
        self.assertGreater(gold.roughness, water.roughness)
        corners = {}
        for face_id, colors in gem.facets.items():
            self.assertEqual(len(colors), 3)
            self.assertGreater(len(set(colors)), 1)
            for i, color in zip(gem.faces[face_id], colors):
                corners.setdefault(i, set()).add(color)
        self.assertGreaterEqual(sum(len(tints) > 1 for tints in corners.values()), 24)
        for group in self.groups:
            self.assertEqual(len(group.vertices), len(group.colors))
            self.assertTrue(all(0 <= v <= 1 for color in group.colors for v in color))

    def test_palette_preserves_corner_colors_and_separates_surface_properties(self):
        width, pbr, glow = fountain.palette_data(self.groups)
        points, faces, tint, uv = fountain.palette_geometry(self.groups, width)
        self.assertEqual(width, 8)
        self.assertEqual(len(pbr), 4*width)
        self.assertEqual(len(glow), 4*width)
        self.assertEqual(len(tint), 3*len(faces))
        self.assertEqual(len(uv), 2*len(tint))
        start, offset = 0, 0
        for i, group in enumerate(self.groups):
            end = start + len(group.faces)
            self.assertEqual(pbr[4*i+1:4*i+3], [group.roughness, group.metallic])
            for encoded, expected in zip(glow[4*i:4*i+3], group.emission):
                value = round(encoded * 255) / 255
                linear = value/12.92 if value < .04045 else ((value+.055)/1.055)**2.4
                self.assertAlmostEqual(linear, expected, delta=.001)
            self.assertTrue(uv[start*6:end*6] == [(i+.5)/width, .5] * (3*len(group.faces)))
            self.assertTrue(faces[start:end] == [tuple(v+offset for v in face) for face in group.faces])
            for index, face in enumerate(group.faces):
                colors = group.facets.get(index) or tuple(group.colors[v] for v in face)
                first = (start+index)*3
                self.assertEqual(tint[first:first+3], list(colors))
            start, offset = end, offset+len(group.vertices)
        self.assertEqual((len(points), len(faces)), (offset, start))

    def test_only_identical_stone_graphs_can_share_material(self):
        def stone(name, image, strength):
            node = SimpleNamespace(name="Color", type="TEX_IMAGE", image=image, inputs=[])
            normal = SimpleNamespace(name="Normal", type="NORMAL_MAP", inputs=[
                SimpleNamespace(is_linked=False, default_value=strength)])
            return SimpleNamespace(name=name, node_tree=SimpleNamespace(nodes=[node, normal]),
                                   use_backface_culling=False, surface_render_method="DITHERED")

        for image, strength, merge in (("limestone", .32, True), ("moss", .32, False), ("limestone", .2, False)):
            with self.subTest(image=image, strength=strength):
                dark = stone("Ruin_DarkStone", image, strength)
                light = stone("Ruin_Limestone", "limestone", .32)
                moss = stone("Ruin_MossyStone", "moss", .32)
                materials = [dark, light, moss]
                fountain.merge_stone_materials([SimpleNamespace(data=SimpleNamespace(materials=materials))])
                self.assertIs(materials[0], light if merge else dark)
                self.assertIs(materials[1], light)
                self.assertIs(materials[2], moss)

    def test_export_keeps_tangents_required_by_normal_maps(self):
        extension = fountain.glTF2ExportUserExtension()
        for name, normal in ((fountain.FOUNTAIN_MESH, None), (fountain.FOUNTAIN_MESH, 0), ("Stone", 0)):
            attributes = {"TANGENT": 2, "TEXCOORD_0": 1, "COLOR_0": 3}
            primitive = SimpleNamespace(material=SimpleNamespace(normal_texture=normal), attributes=attributes)
            extension.gather_mesh_hook(SimpleNamespace(name=name, primitives=[primitive]))
            self.assertEqual("TANGENT" in attributes, normal is not None)
            self.assertEqual((attributes["TEXCOORD_0"], attributes["COLOR_0"]), (1, 3))

    def test_export_restores_blender_settings_on_failure(self):
        class Addons(list):
            def new(self):
                self.append(SimpleNamespace())
                return self[-1]

        preferences = SimpleNamespace(addons=Addons(["other"]), is_dirty=False)
        blender = SimpleNamespace(context=SimpleNamespace(preferences=preferences))
        with patch.dict(sys.modules, {"bpy": blender}):
            with self.assertRaisesRegex(RuntimeError, "중단"):
                with fountain.fountain_export():
                    self.assertEqual(preferences.addons[-1].module, fountain.__name__)
                    preferences.is_dirty = True
                    raise RuntimeError("내보내기 중단")
            self.assertEqual(preferences.addons, ["other"])
            self.assertFalse(preferences.is_dirty)
            preferences.addons.append(fountain.__name__)
            with fountain.fountain_export():
                self.assertEqual(len(preferences.addons), 2)
            self.assertEqual(preferences.addons, ["other", fountain.__name__])

    def test_water_reaches_both_bowls_and_foliage_stays_outside(self):
        _, _, _, water, plants = self.groups
        self.assertGreater(max(p.z for p in water.vertices), 1.74)
        self.assertLess(min(p.z for p in water.vertices), .65)
        self.assertLess(max(hypot(p.x, p.y) for p in water.vertices), 1.06)
        self.assertGreater(min(hypot(p.x, p.y) for p in plants.vertices), 1.08)
        self.assertLess(max(p.z for p in plants.vertices), 5.98)

    def test_replace_only_known_original_decorations(self):
        names = ["Fountain_Base", "Fountain_Basin", "Fountain_Pedestal", "Fountain_RuneCrystal", "Fountain_Water"]
        names.extend(f"Fountain_SatelliteCrystal_{i}" for i in range(1, 7))
        names.extend(f"Vine_{i}{suffix}" for i in range(1, 15) for suffix in ("", "_Leaf_1", "_Leaf_2", "_Leaf_3"))
        names.extend(f"Wildflower{part}_{i}" for part in ("Bloom", "Stem") for i in range(1, 13))
        names.extend(f"Courtyard_Inlay_{i}" for i in range(1, 4))
        names.extend(f"Column_{i}_FluteBand_{j}" for i in range(1, 7) for j in range(1, 6))
        shafts = [f"Column_{i}_Shaft" for i in range(1, 7)]
        keep = ["Fountain_Arch", "Vine_15", "WildflowerStem_1.001", "Column_2_Base"]
        objects = [SimpleNamespace(name=name) for name in names + shafts[::-1] + keep]
        columns, replaced = fountain.courtyard_parts(objects)
        self.assertEqual([item.name for item in columns], shafts)
        self.assertCountEqual([item.name for item in replaced], names)
        with self.assertRaisesRegex(ValueError, "Fountain_Base"):
            fountain.courtyard_parts(objects[1:])


if __name__ == "__main__":
    unittest.main()
