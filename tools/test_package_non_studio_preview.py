"""실제 tar 내용·원본 보존·250 MB 실패 경계를 검사한다."""
import importlib.util
import hashlib
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location("non_studio_preview", Path(__file__).with_name("package-non-studio-preview.py"))
preview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preview)


class PreviewPackageTests(unittest.TestCase):
    def test_omit_only_redundant_flat_admin_locale_copies(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            dictionaries = {
                "i18n/admin/zh-hant.json": {"label": "標籤", "shared": "共用"},
                "i18n/admin/dashboard/zh-hant.json": {"label": "標籤", "shared": "共用"},
                "i18n/admin/audit/zh-hant.json": {"shared": "共用"},
                "i18n/admin/fr.json": {"shared": "Tableau"},
                "i18n/admin/dashboard/fr.json": {"shared": "Tableau"},
                "i18n/admin/audit/fr.json": {"shared": "Audit"},
                "i18n/admin/de.json": {"dashboard": "Start", "extra": "Nur hier"},
                "i18n/admin/dashboard/de.json": {"dashboard": "Start"},
                "i18n/admin/es.json": {"flag": True},
                "i18n/admin/dashboard/es.json": {"flag": 1},
                "i18n/admin/manifest.json": {"label": "Index"},
                "i18n/admin/dashboard/manifest.json": {"label": "Index"},
                "i18n/app/zh-hant.json": {"label": "標籤", "shared": "共用"},
            }
            for name, dictionary in dictionaries.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(json.dumps(dictionary), encoding="utf-8")
            actual = {path.relative_to(root).as_posix() for path in preview.select_preview_files(root)}
            self.assertEqual(actual, set(dictionaries) - {"i18n/admin/zh-hant.json"})

    def test_app_locale_archive_omits_only_exact_duplicates_and_preserves_all_namespace_bytes(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            dictionaries = {
                "i18n/app/zh-hant.json": {"label": "標籤", "shared": "共用"},
                "i18n/app/nav/zh-hant.json": {"label": "標籤", "shared": "共用"},
                "i18n/app/footer/zh-hant.json": {"shared": "共用"},
                "i18n/app/fr.json": {"shared": "Tableau"},
                "i18n/app/nav/fr.json": {"shared": "Tableau"},
                "i18n/app/footer/fr.json": {"shared": "Audit"},
                "i18n/app/de.json": {"dashboard": "Start", "extra": "Nur hier"},
                "i18n/app/nav/de.json": {"dashboard": "Start"},
                "i18n/app/es.json": {"flag": True},
                "i18n/app/nav/es.json": {"flag": 1},
                "i18n/app/it.json": {"label": "Etichetta"},
                "i18n/app/nav/it.json": ["Etichetta"],
                "i18n/app/ja.json": {"label": "ラベル"},
                "i18n/app/pt.json": {"label": "Rótulo"},
                "i18n/app/manifest.json": {"label": "Index"},
                "i18n/app/nav/manifest.json": {"label": "Index"},
                "i18n/app/en-gb.json": {"label": "Label"},
                "i18n/app/nav/en-gb.json": {"label": "Label"},
                "data/public.json": {"label": "Label"},
            }
            before = {}
            for name, dictionary in dictionaries.items():
                before[name] = json.dumps(dictionary, ensure_ascii=False).encode()
            # 파싱할 수 없는 합본·namespace는 자동 제외하지 않는다.
            before["i18n/app/nl.json"] = b"{"
            before["i18n/app/nav/nl.json"] = b'{"label":"Label"}'
            before["i18n/app/nav/pt.json"] = b"{"
            before["index.html"] = b"<html>public preview</html>"
            for name, content in before.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(content)
            expected = set(before) - {"i18n/app/zh-hant.json", "i18n/app/en-gb.json"}
            output = Path(temp) / "preview.tar.gz"
            result = preview.package_preview(root, output)
            with tarfile.open(output) as archive:
                self.assertEqual(set(archive.getnames()), {"dist/" + name for name in expected})
                self.assertEqual(sum(member.size for member in archive.getmembers()), result["uncompressedBytes"])
                for name in expected:
                    self.assertEqual(archive.extractfile("dist/" + name).read(), before[name])
            for name, content in before.items():
                self.assertEqual((root / name).read_bytes(), content)

    def test_unselected_app_namespace_does_not_make_a_flat_copy_redundant(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            flat = root / "i18n/app/ko.json"
            part = root / "i18n/app/nav/ko.json"
            part.parent.mkdir(parents=True)
            content = b'{"label":"Label"}'
            flat.write_bytes(content)
            part.write_bytes(content)
            self.assertFalse(preview.is_redundant_flat_locale(flat, {flat}))
            self.assertTrue(preview.is_redundant_flat_locale(flat, {flat, part}))

    def test_app_locale_omission_retains_the_runtime_namespace_request_boundary(self):
        root = Path(__file__).resolve().parents[1]
        loader = (root / "apps/web/src/shared/lib/i18n-asset-loader.ts").read_text()
        self.assertIn("i18n/app/${namespace}/${assetLocale}.json", loader)
        self.assertIn("APP_I18N_NAMESPACES.map(async (namespace)", loader)
        self.assertIn("appI18nAssetUrl(assetLocale, options.baseUrl, namespace)", loader)
        # 로더는 합본을 먼저 묻고, 없다는 답(404)에만 나눈 파일로 넘어간다. 합본을 빼도 번역이 남는 근거가 이 순서다.
        self.assertRegex(loader, r"i18n/app/\$\{assetLocale\}\.json[\s\S]*?bundleResponse\.status === 404"
                                 r"[\s\S]*?APP_I18N_NAMESPACES\.map\(async \(namespace\)")
        self.assertEqual(preview.MAX_PREVIEW_BYTES, 250_000_000)

    def test_archive_keeps_public_dependencies_and_does_not_change_production_dist(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            kept = ["index.html", "offline-draw/bootstrap.js", "assets/public-AbCd1234.js", "assets/opencv-public-demo-AbCd1234.js",
                    "assets/main-AbCd1234.css", "fonts/public.woff2", "brand/public.webp", "data/catalog/01.json",
                    "i18n/ko/common.json", "locales/en.json", "catalog/index.json", "assets/studio-bg3d-physics.worker-public-demo-AbCd1234.js",
                    "assets/studio-offline-branch.worker-public-demo-AbCd1234.js",
                    "assets/studio-bg3d-babylon-runtime-public-demo-AbCd1234.js",
                    "assets/StudioPptProDrawingPanel-AbCd1234.js", "assets/OtherStudioPanel-AbCd1234.js"]
            omitted = ["offline-draw/cache.js", "assets/opencv-AbCd1234.js", "assets/web-ifc-api-AbCd1234.js",
                       "assets/studio-bg3d-physics.worker-AbCd1234.js", "assets/studio-offline-branch.worker-AbCd1234.js",
                       "assets/studio-bg3d-babylon-runtime-AbCd1234.js",
                       "assets/3d/unused.png", "i18n/studio/unused.json"]
            sprites = "assets/studio/vibrant-sprites"
            kept.extend(f"{sprites}/{name}.webp" for name in (
                "beginner-1-story", "beginner-2-pose", "beginner-3-brush", "beginner-4-publish",
                "tool-bubble-sfx", "tool-vrm", "tool-watercolor", "emblem-studio",
            ))
            omitted.extend([f"{sprites}/brush-ink.webp", f"{sprites}/beginner-5-extra.webp",
                            "assets/studio/other/beginner-1-story.webp"])
            # 2026-11-23 production 빌드에서 확인한 고급 PPT 두 탭의 실제 출력 이름이다.
            advanced_outputs = [
                "AutoQaCollabHubPanel-DIAF5OdY.js", "Csp3dUpgradeHubPanel-CvEWnHKv.js",
                "AutoQaPixelScannerPanel-DCe1JDKz.js", "AutoQaLayoutSpecPanel-BzIUUQlF.js",
                "AutoQaContinuityPanel-BFaroA6H.js", "CollabSignoffHubPanel-B17MYUZT.js",
                "PuppetWarpStudioPanel-BxvQnoXb.js", "Model3dSurfacePaintPanel-DhORoAVA.js",
                "Model3dHandCustomizerPanel-C3cgKpBS.js", "CspWatermarkVelocityPanel-Cm9tp8Ki.js",
            ]
            omitted.extend("assets/" + name for name in advanced_outputs)
            for name in advanced_outputs:
                stem = name.split("-", 1)[0]
                kept.extend([
                    f"assets/{stem}-public-demo-AbCd1234.js", f"assets/{stem}.js",
                    f"assets/{stem}-AbCd123.js", f"assets/{stem}-AbCd12345.js",
                ])
            before = {}
            for name in kept + omitted:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                before[name] = (name + "\n").encode()
                path.write_bytes(before[name])
            output = Path(temp) / "preview.tar.gz"
            result = preview.package_preview(root, output)
            with tarfile.open(output) as archive:
                self.assertEqual(set(archive.getnames()), {"dist/" + name for name in kept})
                self.assertEqual(sum(member.size for member in archive.getmembers()), result["uncompressedBytes"])
                for name in kept:
                    self.assertEqual(archive.extractfile("dist/" + name).read(), before[name])
            for name in kept + omitted:
                self.assertEqual((root / name).read_bytes(), before[name])

    def test_exact_editor_only_outputs_are_omitted_but_public_and_similar_names_are_kept(self):
        # PR #2915와 후속 빌드에서 확인한 출력 이름이다. 공개 진입·공유 라이브러리를 이름 접두사로 제거하지 않는다.
        outputs = [
            ("studio-legacy-editor-adapter", "DuAiZQPz"), ("StudioBackground3D", "BSNomNzI"),
            ("StudioBg3dAdvancedWorkbenchHub", "DLXZTVE0"), ("StudioAiSuperSuiteModal", "BH9rMbm-"),
            ("spark.module", "DIN76ddv"), ("studio-svg-export.worker", "BrFzt7r4"),
            ("StudioInspectorAside", "BMWSV9Jq"), ("phaser.esm", "BxCDEWDb"),
        ]
        kept = ["index.html", "assets/engineering-atlas-content-Dw9uIV7G.js",
                "assets/three.webgpu-B1J9WKJU.js", "assets/pdf.worker.min-CIqJB0yW.mjs",
                "assets/StudioCharacterShaper-CNxchBWK.js", "assets/useStudioVrmPoserController-BPE66aKi.js",
                "assets/StudioVirtualSpacePage-BqNBT1tY.js", "assets/OpenEcosystemWorkflowHubPanel-B14vJxtl.js",
                "fonts/public.woff2", "i18n/ko/common.json"]
        omitted = []
        for stem, digest in outputs:
            omitted.append(f"assets/{stem}-{digest}.js")
            kept.extend([f"assets/{stem}-public-demo-AbCd1234.js", f"assets/{stem}.js",
                         f"assets/{stem}-AbCd123.js", f"assets/{stem}-AbCd12345.js",
                         f"assets/{stem}-AbCd1234.mjs", f"assets/{stem}-AbCd1234.css"])
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            before = {}
            for name in kept + omitted:
                source = root / name
                source.parent.mkdir(parents=True, exist_ok=True)
                before[name] = (name + "\n").encode()
                source.write_bytes(before[name])
            output = Path(temp) / "preview.tar.gz"
            result = preview.package_preview(root, output)
            with tarfile.open(output) as archive:
                self.assertEqual(set(archive.getnames()), {"dist/" + name for name in kept})
                self.assertEqual(sum(member.size for member in archive.getmembers()), result["uncompressedBytes"])
                for name in kept:
                    self.assertEqual(archive.extractfile("dist/" + name).read(), before[name])
            for name in kept + omitted:
                self.assertEqual((root / name).read_bytes(), before[name])

    def test_observed_growth_is_removed_before_budget_sum_without_allocating_or_rewriting_dist(self):
        # 표시된 kB에서 얻은 크기는 경로 선택 회귀용이다. 실제 최종 빌드 크기는 별도 측정한다.
        outputs = {
            "studio-legacy-editor-adapter-DuAiZQPz.js": 2_537_220,
            "StudioBackground3D-BSNomNzI.js": 1_789_680,
            "StudioBg3dAdvancedWorkbenchHub-DLXZTVE0.js": 1_478_550,
            "StudioAiSuperSuiteModal-BH9rMbm-.js": 1_208_390,
            "spark.module-DIN76ddv.js": 2_800_770,
            "studio-svg-export.worker-BrFzt7r4.js": 979_350,
            "StudioInspectorAside-BMWSV9Jq.js": 642_930,
        }
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            assets = root / "assets"
            assets.mkdir(parents=True)
            public = assets / "public-AbCd1234.js"
            sizes = {public: 255_603_742 - sum(outputs.values())}
            sizes.update({assets / name: size for name, size in outputs.items()})
            for source, size in sizes.items():
                with source.open("wb") as file:
                    file.truncate(size)
            self.assertEqual(sum(sizes.values()), 255_603_742)
            selected = preview.select_preview_files(root)
            self.assertEqual(selected, {public})
            self.assertEqual(sum(path.stat().st_size for path in selected), 244_166_852)
            self.assertLess(sum(path.stat().st_size for path in selected), preview.MAX_PREVIEW_BYTES)
            self.assertEqual({source: source.stat().st_size for source in sizes}, sizes)

    def test_editor_omission_policy_retains_explicit_lazy_entry_boundaries(self):
        # 제외 파일의 실제 소유 경계가 바뀌면 범위를 다시 검토한다. 공개·공유 파일 전체를 순회하지 않는다.
        root = Path(__file__).resolve().parents[1]
        creator = root / "apps/web/src/domains/creator"
        boundaries = {
            "studio-router/routes/StudioEditorRoute.tsx": 'import("../../studio-legacy-editor-adapter")',
            "workspace/background-3d-loader.ts": '??= import("../bg3d/StudioBackground3D")',
            "bg3d/StudioBg3dSpatialStoryboardLauncher.tsx": 'lazy(() => import("./StudioBg3dAdvancedWorkbenchHub"))',
            "ai/studio-ai-super-suite-loader.ts": 'import("./StudioAiSuperSuiteModal")',
            "scene-3d/core-runtime/specialists/splat-reference-runtime.ts": 'import("@sparkjsdev/spark")',
            "bg3d/StudioBg3dProSuitePanelContent.tsx": 'lazy(() => import("../scene-3d/core-runtime/specialists/StudioScene3dSplatReferencePanel")',
            "export/studio-svg-export-worker-client.ts": 'new Worker(new URL("./studio-svg-export.worker.ts", import.meta.url)',
            "inspector/inspector-aside-loader.ts": 'import("../StudioInspectorAside")',
        }
        for path, fragment in boundaries.items():
            with self.subTest(path=path):
                self.assertIn(fragment, (creator / path).read_text())
        self.assertEqual(preview.MAX_PREVIEW_BYTES, 250_000_000)

    def test_optional_packs_are_preserved_in_a_separate_matching_archive(self):
        base = {
            "index.html", "audit-source-sha.txt",
            "assets/auto-qa-collab-panels-pack-public-AbCd1234.js",
            "assets/studio-supergap-brush-surface-pack-AbCd1234.css",
            "assets/recast-navigation.wasm-compat-public-AbCd1234.js",
            "assets/studio-capability-brush-surface-pack-public-AbCd1234.js",
            "assets/studio-capability-unknown-pack-AbCd1234.js",
            "assets/StudioVirtualSpacePage-public-AbCd1234.js",
            "data/catalog/01.json",
            "assets/StudioVirtualSpacePage-CXKX8rB7.js",
            "assets/StoryBeatStoryAtelierWorkbench-DaA35K7G.js",
            "assets/StudioCharacterSculpt-COSYn4E_.js",
            "assets/useStudioVrmPoserController-BeGWsMrw.js",
        }
        supplement = {
            "assets/studio-supergap-brush-surface-pack-Cq7FWNir.js",
            "assets/studio-supergap-scene-rig-pack-Cq7FWNir.js",
            "assets/studio-supergap-lettering-pacing-pack-Cq7FWNir.js",
            "assets/studio-supergap-preflight-storage-pack-Cq7FWNir.js",
            "assets/studio-supergap-collab-director-pack-Cq7FWNir.js",
            "assets/studio-supergap-foundational-pack-Cq7FWNir.js",
            "assets/studio-supergap-clusters-pack-Cq7FWNir.js",
            "assets/studio-supergap-builtin-pack-Cq7FWNir.js",
            "assets/auto-qa-collab-panels-pack-DGx-J4fH.js",
            "assets/three-d-character-panels-pack-CX4KBDBV.js",
            "assets/creator-hardware-lab-panels-pack-DLQKFD6f.js",
            "assets/brush-wasm-frontier-panels-pack-BkDJ7loP.js",
            "assets/open-ecosystem-panels-pack-DTs7KHcQ.js",
            "assets/specialist.worker-ClD2yJBm.js",
            "assets/specialist-navigation-DmDOGldD.js",
            "assets/recast-navigation.wasm-compat-DGsZMHOc.js",
        }
        supplement.update(
            name.replace("studio-supergap-", "studio-capability-")
            for name in tuple(supplement) if "studio-supergap-" in name
        )
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            for name in base | supplement:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(name.encode())
            primary_archive = Path(temp) / "preview.tar.gz"
            supplemental_archive = Path(temp) / "supplement.tar.gz"
            result = preview.package_preview(root, primary_archive, supplement=supplemental_archive)
            self.assertEqual(result["uncompressedBytes"], sum(map(len, base)))
            self.assertEqual(result["supplementalUncompressedBytes"], sum(map(len, supplement)))
            self.assertEqual(result["supplementalStudioLazyFiles"], 0)
            self.assertEqual(result["supplementalStudioExtraLazyFiles"], 0)
            for filename, expected in [(primary_archive, base), (supplemental_archive, supplement)]:
                with tarfile.open(filename) as archive:
                    self.assertEqual(set(archive.getnames()), {"dist/" + name for name in expected})
                    for name in expected:
                        self.assertEqual(archive.extractfile("dist/" + name).read(), (root / name).read_bytes())
            preview.package_preview(root, primary_archive)
            with tarfile.open(primary_archive) as archive:
                self.assertEqual(set(archive.getnames()), {"dist/" + name for name in base | supplement})

    def test_budget_overflow_splits_only_extra_app_languages_without_losing_files(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            common = {
                "index.html", "audit-source-sha.txt", "data/catalog/01.json",
                "brand/public.webp", "i18n/app/footer/ko.json", "i18n/app/footer/en.json",
                "i18n/app/footer/en-gb.json", "i18n/admin/dashboard/ja.json",
                "i18n/app/nav/manifest.json", "i18n/app/nav/deeper/fr.json",
            }
            languages = {"i18n/app/footer/fr.json", "i18n/app/nav/zh-hant.json", "i18n/app/de.json"}
            studio = {"assets/studio-capability-brush-surface-pack-AbCd1234.js"}
            original = {name: name.encode() for name in common | languages | studio}
            for name, content in original.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(content)
            primary_archive = Path(temp) / "preview.tar.gz"
            supplemental_archive = Path(temp) / "supplement.tar.gz"
            def package_pair():
                return preview.package_preview(root, primary_archive, supplement=supplemental_archive)

            roomy = package_pair()
            self.assertEqual(roomy["supplementalLocaleFiles"], 0)
            limit = sum(len(original[name]) for name in common)
            with patch.object(preview, "MAX_PREVIEW_BYTES", limit):
                result = package_pair()
                with self.assertRaisesRegex(SystemExit, "exceeds 250 MB"):
                    preview.package_preview(root, Path(temp) / "no-supplement.tar.gz")
            self.assertEqual(result["supplementalLocaleFiles"], len(languages))
            self.assertEqual(result["uncompressedBytes"], limit)
            self.assertLessEqual(result["supplementalUncompressedBytes"], limit)
            for filename, expected in [(primary_archive, common), (supplemental_archive, languages | studio)]:
                with tarfile.open(filename) as archive:
                    self.assertEqual(set(archive.getnames()), {"dist/" + name for name in expected})
                    for name in expected:
                        self.assertEqual(archive.extractfile("dist/" + name).read(), original[name])
            for name, content in original.items():
                self.assertEqual((root / name).read_bytes(), content)

    def test_budget_overflow_moves_wide_scenes_only_when_their_small_twin_stays(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            scenes = "brand/ink-tide/scenes/"
            common = {"index.html", scenes + "desk-small.webp", scenes + "alone.webp", scenes + "manifest.json",
                      "brand/ink-tide/cuts/desk.webp", "brand/other/desk.webp", "brand/other/desk-small.webp"}
            languages = {"i18n/app/footer/fr.json"}
            wide = {scenes + "desk.webp"}
            original = {name: name.encode() * 8 for name in common | languages | wide}
            for name, content in original.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(content)
            primary_archive = Path(temp) / "preview.tar.gz"
            supplemental_archive = Path(temp) / "supplement.tar.gz"

            def package_pair(limit):
                with patch.object(preview, "MAX_PREVIEW_BYTES", limit):
                    return preview.package_preview(root, primary_archive, supplement=supplemental_archive)

            # 번역만 옮겨도 한도에 들면 그림은 그대로 둔다.
            self.assertEqual(package_pair(sum(len(original[name]) for name in common | wide))["supplementalSceneFiles"], 0)
            result = package_pair(sum(len(original[name]) for name in common))
            self.assertEqual(result["supplementalSceneFiles"], len(wide))
            self.assertIn("wide scene pictures", result["restore"])
            for filename, expected in [(primary_archive, common), (supplemental_archive, languages | wide)]:
                with tarfile.open(filename) as archive:
                    self.assertEqual(set(archive.getnames()), {"dist/" + name for name in expected})
                    for name in expected:
                        self.assertEqual(archive.extractfile("dist/" + name).read(), original[name])

    def test_budget_overflow_preserves_full_catalog_in_matching_supplement_and_first_shard_fallback(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            primary = {"index.html", "audit-source-sha.txt", "data/home.json", "data/tags.json", "data/catalog/00.json",
                       "data/catalog/custom.json", "data/ranking/00.json", "data/detail/deeper/00.json"}
            corpus = {"data/catalog/manifest.json", "data/catalog/01.json", "data/catalog/0f.json", "data/detail/00.json", "data/detail/7f.json"}
            original = {name: name.encode() * 8 for name in primary | corpus}
            for name, content in original.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(content)
            main = Path(temp) / "preview.tar.gz"
            supplemental = Path(temp) / "supplement.tar.gz"
            roomy = preview.package_preview(root, main, supplement=supplemental)
            self.assertEqual(roomy["supplementalCatalogFiles"], 0)
            limit = sum(len(original[name]) for name in primary)
            with patch.object(preview, "MAX_PREVIEW_BYTES", limit):
                result = preview.package_preview(root, main, supplement=supplemental)
            self.assertEqual(result["supplementalCatalogFiles"], len(corpus))
            self.assertIn("full offline catalog", result["restore"])
            self.assertLessEqual(result["uncompressedBytes"], limit)
            self.assertLessEqual(result["supplementalUncompressedBytes"], limit)
            restored = {}
            for filename, expected in ((main, primary), (supplemental, corpus)):
                with tarfile.open(filename) as archive:
                    self.assertEqual(set(archive.getnames()), {"dist/" + name for name in expected})
                    for name in expected:
                        restored[name] = archive.extractfile("dist/" + name).read()
            self.assertEqual(restored, original)
            for name, content in original.items():
                self.assertEqual((root / name).read_bytes(), content)

    def test_budget_overflow_moves_studio_whisper_tokenizer_assets_to_supplement(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            primary = {"index.html", "assets/app-AbCd1234.js"}
            asr = {
                "assets/whisper-base-tokenizer-AbCd1234.json",
                "assets/whisper-base-tokenizer-config-EfGh5678.json",
            }
            original = {
                **{name: name.encode() * 64 for name in primary},
                **{name: name.encode() * 2 for name in asr},
            }
            for name, content in original.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(content)
            main = Path(temp) / "preview.tar.gz"
            supplemental = Path(temp) / "supplement.tar.gz"
            limit = sum(len(original[name]) for name in primary)
            with patch.object(preview, "MAX_PREVIEW_BYTES", limit):
                result = preview.package_preview(root, main, supplement=supplemental)
            self.assertLessEqual(result["uncompressedBytes"], limit)
            self.assertEqual(result["supplementalFiles"], len(asr))
            restored = {}
            for filename, expected in ((main, primary), (supplemental, asr)):
                with tarfile.open(filename) as archive:
                    self.assertEqual(set(archive.getnames()), {"dist/" + name for name in expected})
                    for name in expected:
                        restored[name] = archive.extractfile("dist/" + name).read()
            self.assertEqual(restored, original)

    def test_budget_overflow_moves_verified_deferred_studio_chunks_without_losing_bytes(self):
        # PR #4748 production build: these exact names are deferred Studio consumers,
        # not the public renderer, shared vendor code, or the primary catalog fallback.
        deferred = {
            "assets/StoryBeatStoryAtelierWorkbench-DaA35K7G.js",
            "assets/StudioCutProductionDialog-Z5OgrS-7.js",
            "assets/StudioHybridDccDialog-BCvKVBlR.js",
            "assets/studio-bg3d-precision-tools-Dw_f1dew.js",
            "assets/revision-compare.worker-zOG1SHmN.js",
        }
        primary = {
            "index.html", "offline-draw/bootstrap.js", "assets/app-AbCd1234.js",
            "assets/useStudioVrmPoserController-AbCd1234.js",
            "assets/StudioVirtualSpacePage-AbCd1234.js",
            "data/catalog/00.json", "data/home.json", "data/tags.json",
            "i18n/app/nav/ko.json", "i18n/app/nav/en.json",
            "brand/ink-tide/scenes/scene-small.webp",
        }
        for name in deferred:
            stem = name[:-12]
            primary.add(f"{stem}-public-AbCd1234.js")
            primary.add(f"{stem}.js")
            primary.add(f"{stem}-AbCd123.js")
            primary.add(f"{stem}-AbCd12345.js")
            primary.add(f"{stem}-AbCd1234.css")
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            original = {
                **{name: name.encode() * 8 for name in primary},
                **{name: name.encode() * 2 for name in deferred},
            }
            for name, content in original.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(content)
            main = Path(temp) / "preview.tar.gz"
            supplemental = Path(temp) / "supplement.tar.gz"
            limit = sum(len(original[name]) for name in primary)
            with patch.object(preview, "MAX_PREVIEW_BYTES", limit):
                result = preview.package_preview(root, main, supplement=supplemental)
            self.assertEqual(result["files"], len(primary))
            self.assertEqual(result["uncompressedBytes"], limit)
            self.assertEqual(result["supplementalFiles"], len(deferred))
            self.assertEqual(result["supplementalStudioLazyFiles"], len(deferred))
            self.assertEqual(result["supplementalStudioExtraLazyFiles"], 0)
            self.assertEqual(result["supplementalUncompressedBytes"], sum(len(original[name]) for name in deferred))
            self.assertIn("Extract both archives into the same directory", result["restore"])
            self.assertIn("deferred Studio", result["restore"])
            restored_hashes = {}
            for filename, expected in ((main, primary), (supplemental, deferred)):
                with tarfile.open(filename) as archive:
                    self.assertEqual(set(archive.getnames()), {"dist/" + name for name in expected})
                    for name in expected:
                        restored_hashes[name] = hashlib.sha256(archive.extractfile("dist/" + name).read()).hexdigest()
            self.assertEqual(restored_hashes, {name: hashlib.sha256(content).hexdigest() for name, content in original.items()})
            self.assertEqual({name: (root / name).read_bytes() for name in original}, original)
            # No overflow: this new tier does not move anything. No supplement: do not silently omit.
            with patch.object(preview, "MAX_PREVIEW_BYTES", sum(map(len, original.values()))):
                normal = preview.package_preview(root, main, supplement=supplemental)
                self.assertEqual(normal["supplementalStudioLazyFiles"], 0)
                self.assertEqual(normal["files"], len(original))
                preview.package_preview(root, main)
                with tarfile.open(main) as archive:
                    self.assertEqual(set(archive.getnames()), {"dist/" + name for name in original})
            with patch.object(preview, "MAX_PREVIEW_BYTES", limit):
                with self.assertRaisesRegex(SystemExit, "exceeds 250 MB"):
                    preview.package_preview(root, main)

    def test_second_deferred_studio_tier_runs_only_after_first_and_keeps_both_caps(self):
        first = {
            "assets/StoryBeatStoryAtelierWorkbench-DaA35K7G.js",
            "assets/StudioCutProductionDialog-Z5OgrS-7.js",
            "assets/StudioHybridDccDialog-BCvKVBlR.js",
            "assets/studio-bg3d-precision-tools-Dw_f1dew.js",
            "assets/revision-compare.worker-zOG1SHmN.js",
        }
        extra = {
            "assets/useStudioVrmPoserController-BeGWsMrw.js",
            "assets/StudioCharacterSculpt-COSYn4E_.js",
            "assets/StudioVirtualSpacePage-CXKX8rB7.js",
        }
        primary = {"index.html", "assets/app-AbCd1234.js", "data/catalog/00.json"}
        for name in extra:
            stem = name[:-12]
            primary.update({
                f"{stem}-public-AbCd1234.js", f"{stem}.js", f"{stem}-AbCd123.js",
                f"{stem}-AbCd12345.js", f"{stem}-AbCd1234.css",
            })
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            original = {
                **{name: name.encode() * 8 for name in primary},
                **{name: name.encode() * 2 for name in first | extra},
            }
            for name, content in original.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(content)
            main = Path(temp) / "preview.tar.gz"
            supplement = Path(temp) / "supplement.tar.gz"
            primary_limit = sum(len(original[name]) for name in primary)
            first_limit = primary_limit + sum(len(original[name]) for name in extra)

            for limit, expected_main, expected_extra in [
                (first_limit, primary | extra, set()),
                (primary_limit, primary, extra),
            ]:
                with self.subTest(limit=limit), patch.object(preview, "MAX_PREVIEW_BYTES", limit):
                    result = preview.package_preview(root, main, supplement=supplement)
                    self.assertEqual(result["supplementalStudioLazyFiles"], len(first))
                    self.assertEqual(result["supplementalStudioExtraLazyFiles"], len(expected_extra))
                    self.assertEqual(result["uncompressedBytes"], limit)
                    self.assertLessEqual(result["supplementalUncompressedBytes"], limit)
                    self.assertIn("Extract both archives into the same directory", result["restore"])
                    if expected_extra:
                        self.assertIn("VRM poser, character sculpt and virtual-space", result["restore"])
                    hashes = {}
                    for file, expected in ((main, expected_main), (supplement, first | expected_extra)):
                        with tarfile.open(file) as archive:
                            self.assertEqual(set(archive.getnames()), {"dist/" + name for name in expected})
                            hashes.update({
                                name: hashlib.sha256(archive.extractfile("dist/" + name).read()).hexdigest()
                                for name in expected
                            })
                    self.assertEqual(hashes, {
                        name: hashlib.sha256(content).hexdigest() for name, content in original.items()
                    })
                    self.assertEqual({name: (root / name).read_bytes() for name in original}, original)

            previous = (main.read_bytes(), supplement.read_bytes())
            # Primary too large, or supplemental too large: validate both before replacing either archive.
            with patch.object(preview, "MAX_PREVIEW_BYTES", primary_limit - 1):
                with self.assertRaisesRegex(SystemExit, "exceeds 250 MB"):
                    preview.package_preview(root, main, supplement=supplement)
                self.assertEqual((main.read_bytes(), supplement.read_bytes()), previous)
            (root / next(iter(sorted(first)))).write_bytes(b"x" * (primary_limit + 1))
            with patch.object(preview, "MAX_PREVIEW_BYTES", primary_limit):
                with self.assertRaisesRegex(SystemExit, "exceeds 250 MB"):
                    preview.package_preview(root, main, supplement=supplement)
                self.assertEqual((main.read_bytes(), supplement.read_bytes()), previous)
                with self.assertRaisesRegex(SystemExit, "exceeds 250 MB"):
                    preview.package_preview(root, main)
                self.assertEqual(main.read_bytes(), previous[0])

    def test_deferred_studio_supplement_keeps_exact_creator_lazy_boundaries(self):
        root = Path(__file__).resolve().parents[1] / "apps/web/src/domains/creator"
        boundaries = {
            "planning/StudioEpisodeStoryPage.tsx": 'import("./story-beats/StoryBeatStoryAtelierWorkbench")',
            "planning/StudioStoryLivingSpecWorkbench.tsx": 'import("./story-beats/StoryBeatStoryAtelierWorkbench")',
            "cut-production/StudioCutProductionLauncher.tsx": 'import("./StudioCutProductionDialog")',
            "project/page-modal-lazy-boundaries.ts": 'import("../hybrid-dcc/StudioHybridDccDialog")',
            "bg3d/useStudioBg3dPrecisionTools.ts": 'import("./studio-bg3d-precision-tools")',
            "StudioCheckpointPanel.tsx": 'import("./studio-revision-compare-worker-client")',
            "studio-revision-compare-worker-client.ts": './workspace/revision-compare.worker.ts?worker&url',
            "studio-page-lazy-ui.ts": 'import("./character-platform/sculpt-workspace/StudioCharacterSculpt")',
            "character-platform/sculpt-workspace/StudioCharacterSculpt.tsx": 'from "../../vrm/useStudioVrmPoserController"',
            "vrm/StudioVrmPoser.tsx": 'from "./useStudioVrmPoserController"',
        }
        for path, fragment in boundaries.items():
            with self.subTest(path=path):
                self.assertIn(fragment, (root / path).read_text())
        route = root.parent.parent / "app/routes/groups/creator-route-pages.ts"
        self.assertIn('import("@/domains/creator/virtual-space/StudioVirtualSpacePage")', route.read_text())
        self.assertEqual(preview.MAX_PREVIEW_BYTES, 250_000_000)

    def test_split_archives_are_both_validated_before_write(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            assets = root / "assets"
            assets.mkdir(parents=True)
            (root / "index.html").write_text("valid public entry")
            with (assets / "studio-supergap-brush-surface-pack-AbCd1234.js").open("wb") as file:
                file.truncate(preview.MAX_PREVIEW_BYTES + 1)
            primary_archive = Path(temp) / "preview.tar.gz"
            supplemental_archive = Path(temp) / "supplement.tar.gz"
            primary_archive.write_bytes(b"prior main archive")
            supplemental_archive.write_bytes(b"prior supplement")
            with self.assertRaisesRegex(SystemExit, "exceeds 250 MB"):
                preview.package_preview(root, primary_archive, supplement=supplemental_archive)
            self.assertEqual(primary_archive.read_bytes(), b"prior main archive")
            self.assertEqual(supplemental_archive.read_bytes(), b"prior supplement")

    def test_over_budget_fails_before_overwriting_an_existing_archive(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "dist"
            root.mkdir()
            with (root / "oversized.js").open("wb") as file:
                file.truncate(250_000_001)
            output = Path(temp) / "preview.tar.gz"
            output.write_bytes(b"previous verified archive")
            with self.assertRaisesRegex(SystemExit, "exceeds 250 MB"):
                preview.package_preview(root, output)
            self.assertEqual(output.read_bytes(), b"previous verified archive")


    def test_oversize_public_input_still_fails_before_writing_archive(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "dist"
            root.mkdir()
            with (root / "index.html").open("wb") as source:
                source.truncate(preview.MAX_PREVIEW_BYTES + 1)
            output = Path(directory) / "preview.tar.gz"
            with self.assertRaisesRegex(SystemExit, "250 MB"):
                preview.package_preview(root, output)
            self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
