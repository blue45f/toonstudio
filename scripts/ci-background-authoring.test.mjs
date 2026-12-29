import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  REQUIRED_VITEST_TARGETS, SHARD_COMMANDS, SHARD_NAMES,
  executionTargetsByShard, expandGlobTargets, shardForTarget,
} from "./ci-core-regression-shards.mjs";
import { resolveRequiredTargets } from "./run-core-vitest.mjs";
import { SERIAL_TEST_FILES } from "../vitest.serial-test-files.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("배경 저작의 실제 출력·저장·편집 회귀를 필수 3D 검사에서 수집한다", () => {
  const execution = executionTargetsByShard();
  const files = Object.fromEntries(SHARD_NAMES.map(name => [name, resolveRequiredTargets(expandGlobTargets(execution[name]))]));
  const critical = [
    "studio-bg3d-bundle-release.test.ts",
    "studio-bg3d-bundle-theme-packs.test.ts",
    "studio-bg3d-backplate-archive.test.ts",
    "studio-bg3d-capture-host-settlement.test.ts",
    "studio-bg3d-capture-submission.test.ts",
    "studio-bg3d-distance-style-contract.test.ts",
    "studio-bg3d-dolly-zoom-controller.test.ts",
    "studio-bg3d-dolly-zoom-input.test.ts",
    "studio-bg3d-editor-transform-host.canonical.test.tsx",
    "studio-bg3d-geographic-sun.test.ts",
    "studio-bg3d-framed-tiled-settlement.test.ts",
    "studio-bg3d-image-character-glb.test.ts",
    "studio-bg3d-material-library-runtime.test.ts",
    "studio-bg3d-model-import-canonical.test.tsx",
    "studio-bg3d-object-clipboard-controller.test.ts",
    "studio-bg3d-output-preview-capture.test.ts",
    "studio-bg3d-recovery-capture.test.ts",
    "studio-bg3d-recovery-quality.integration.test.tsx",
    "studio-bg3d-recovery-quality.test.ts",
    "studio-bg3d-render-effects-webgl.test.ts",
    "studio-bg3d-section-geometry.test.ts",
    "studio-bg3d-section-runtime.test.ts",
    "studio-bg3d-shot-thumbnail-capture.test.ts",
    "studio-bg3d-shot-thumbnail-viewport-owner.test.tsx",
    "studio-bg3d-shot-batch-scene-owner.test.ts",
    "studio-bg3d-shot-psd.test.ts",
    "studio-stage-backrest-seat.test.ts",
    "studio-stage-companion-placement.test.ts",
    "studio-stage-character-controls.test.ts",
    "StudioWebtoonStageLibrary.props.test.tsx",
    "studio-stage-seat-clearance.test.ts",
    "studio-stage-waist-contact.test.ts",
    "studio-bg3d-actor-detail.test.ts",
    "StudioStageActorDetailView.test.tsx",
    "StudioStageHandSelection.test.tsx",
    "studio-bg3d-shadow-frustum.test.ts",
    "studio-arcade-display.test.ts",
    "studio-bg3d-scene-glb-artifact.test.ts",
    "studio-bg3d-scene-glb-presentation.test.ts",
    "studio-bg3d-three-six-pass-capture.test.ts",
    "studio-campfire.test.ts",
    "studio-stage-display-surfaces.test.ts",
    "studio-stage-face-offsets.test.ts",
    "studio-stage-iris-surface.test.ts",
    "studio-vending-display.test.ts",
    "studio-bg3d-scene-glb-host.test.ts",
    "studio-bg3d-scene-glb-source.test.ts",
    "studio-bg3d-scene-glb-export-provenance.test.ts",
    "studio-stage-pair-gaze.test.ts",
    "StudioStageGripTools.test.tsx",
    "studio-bg3d-shared-vrm-runtime.test.ts",
    "StudioBg3dSharedVrmAppearanceRuntime.test.tsx",
    "StudioBg3dSharedVrmCharacter.test.ts",
    "StudioUnifiedStageInspector.test.tsx",
    "studio-stage-cone-stand.test.ts",
    "useStudioBg3dModelSurfaceMaterials.test.tsx",
    "studio-stage-hand-spacing.test.ts",
    "studio-stage-sleeve-contact.test.ts",
    "studio-stage-hand-view.test.ts",
    "studio-stage-character-gaze.test.ts",
    "StudioStageAssistantPanel.test.tsx",
    "StudioBg3dMobileViewportToolbar.test.tsx",
    "studio-stage-preview-crop.test.ts",
    "StudioBg3dCanvasView.test.tsx",
    "studio-bg3d-view-track-render.test.ts",
    "useStageSelectionPreview.test.tsx",
    "StudioBg3dCameraNavigationBridge.test.tsx",
    "studio-stage-hand-prop.test.ts",
    "studio-stage-grip-rig.test.ts",
    "studio-stage-cone-grip.test.ts",
    "StudioBg3dEnvironmentCameraButton.test.tsx",
    "studio-stage-cast-placement.test.ts",
    "studio-bathtub.test.ts",
    "studio-backpack.test.ts",
    "studio-fireplace.test.ts",
    "StudioBg3dEssentialPosePropPanel.test.tsx",
    "studio-stage-layout-catalog.test.ts",
    "studio-stage-scene-offset.test.ts",
    "studio-stage-room-placement.test.ts",
    "studio-bg3d-import-placement.test.ts",
    "StudioStageRoomDisclosure.test.tsx",
    "StudioStageRoomLayout.test.tsx",
    "StudioBg3dCharacterCompositePanel.test.tsx",
    "studio-stage-shot-psd-credit.test.ts",
    "StudioStageShotFile.test.tsx",
    "StudioBg3dSceneAssistantWorkspace.private-assets.test.tsx",
    "studio-bg3d-smart-placement-controller.test.ts",
    "StudioBg3dProductionPassSelector.test.tsx",
    "StudioBg3dCaptureInteractionBoundary.test.tsx",
    "StudioBg3dBundleThemePackPanel.test.tsx",
    "StudioBg3dGlbTexturePaintMount.compiler.test.mjs",
    "useStudioBg3dObjectClipboardPlacement.test.tsx",
    "useStudioBg3dOutputPreview.test.tsx",
  ].map(name => `apps/web/src/domains/creator/bg3d/${name}`);
  for (const target of critical) {
    assert.ok(REQUIRED_VITEST_TARGETS.includes(target), `배경 저작 필수 회귀 누락: ${target}`);
    assert.equal(shardForTarget(target), "studio-3d", target);
    assert.deepEqual(SHARD_NAMES.filter(name => files[name].includes(target)), ["studio-3d"], target);
    assert.ok(!SERIAL_TEST_FILES.includes(target), `일반 3D 검사에서 제외된 회귀: ${target}`);
  }
  const opacity = "apps/desktop/src/window-opacity.test.ts";
  assert.ok(REQUIRED_VITEST_TARGETS.includes(opacity));
  assert.deepEqual(SHARD_NAMES.filter(name => files[name].includes(opacity)), ["studio-foundation"]);
});

test("보조 화면의 성공 판정 검사는 브라우저 성공을 가정하지 않고 별도 Node 명령으로 실행한다", () => {
  for (const target of ["scripts/ci-background-authoring.test.mjs", "e2e/helpers/studio-bg3d-component-ui-contract.test.mjs"]) {
    assert.ok(existsSync(fileURLToPath(new URL(`../${target}`, import.meta.url))), target);
    const owners = SHARD_NAMES.filter(name => SHARD_COMMANDS[name].some(({ argv }) => argv[0] === "node" && argv.includes("--test") && argv.includes(target)));
    assert.deepEqual(owners, ["studio-3d"], target);
  }
});
