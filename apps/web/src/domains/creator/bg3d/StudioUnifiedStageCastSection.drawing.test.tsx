// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Group, MeshBasicMaterial, SphereGeometry, Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";

import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import { solveStudioMannequinDuoPlacement } from "../scene-3d/studio-mannequin-duo-composition";
import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "../scene-3d/studio-mannequin-model";
import { createStudioMannequinRestPose, findStudioMannequinPosePreset } from "../scene-3d/studio-mannequin-poses";
import { resolveStudioMannequinLibraryPresetPose } from "../scene-3d/studio-mannequin-preset-application";
import { createStudioMannequinSceneFigure } from "../scene-3d/studio-mannequin-scene-figure";
import {
  createStudioMannequinMaterialPalette, createStudioMannequinToonGradientTexture, disposeStudioMannequinMaterialPalette,
} from "../scene-3d/studio-mannequin-scene-materials";
import { captureDrawingPair, type DrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
import { highFiveHands } from "../scene-3d/use-studio-mannequin-hand-pose";
import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { matchDrawingPalms } from "./studio-stage-drawing-contact";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { dressStageDrawing } from "./studio-stage-recast-anchor";
import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";

afterEach(cleanup);

function drawings() {
  const preset = findStudioMannequinPosePreset("couple-high-five");
  if (!preset) throw new Error("하이파이브 자세가 필요합니다.");
  const body = STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS;
  const leadPose = resolveStudioMannequinLibraryPresetPose(preset, body, createStudioMannequinRestPose());
  const pair = solveStudioMannequinDuoPlacement({ presetId: preset.id, leadPose });
  const gradient = createStudioMannequinToonGradientTexture();
  const palette = createStudioMannequinMaterialPalette("wood", gradient);
  const material = new MeshBasicMaterial(), handleGeometry = new SphereGeometry();
  const figures = (["lead", "partner"] as const).map(id => {
    const hands = highFiveHands(pair, id);
    return createStudioMannequinSceneFigure({
      id, initialEcorcheState: { ...hands }, spec: buildStudioMannequinSpec(body, hands?.fingerPose),
      pose: id === "lead" ? pair.leadPose : pair.partnerPose,
      materials: { palette: () => palette, selected: material, handle: material, handleGeometry, outline: material, outlineVisible: () => false },
    });
  });
  try {
    figures[1].setPlacement(pair.partnerOffset, pair.partnerYawRad);
    return captureDrawingPair(figures);
  } finally {
    for (const figure of figures) figure.dispose();
    disposeStudioMannequinMaterialPalette(palette);
    for (const asset of [material, handleGeometry, gradient]) asset.dispose();
  }
}

async function dress(name: "seoyun" | "dojin", drawing: DrawingFigure) {
  const { root, entry } = await loadStageActor(name, "mobile");
  const hash = "sha256:" + entry.sha256;
  prepareStageHandSurface(root, hash);
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const model = dressStageDrawing(createBgCustomModelInstance(drawing.id, 0),
    createBgCustomModelInstance(entry.id, 0), new Group(), root, drawing, hash, name);
  const palm = drawing.palm;
  if (!model || !palm) throw new Error("손을 맞댄 인형에 배역을 입히지 못했습니다.");
  const record = { id: "loaded-" + entry.id, contentHash: hash, byteSize: entry.byteLength };
  const cached = { root, record, normalizationScale, runtimeVariant: studioBg3dModelRuntimeVariant("webgpu") };
  return { model, root, entry, cached, hash, side: palm.side, normal: new Vector3(...palm.normal), point: new Vector3(...palm.point) };
}

it("인형에서 입힌 배역도 복원한 실제 손 접촉에만 단독 반전을 막고 직접 편집한 쇄골은 보존한다", async () => {
  const figures = drawings();
  const a = await dress("seoyun", figures[0]), b = await dress("dojin", figures[1]);
  const matched = matchDrawingPalms(a, b);
  if (!matched) throw new Error("두 배역의 손을 맞추지 못했습니다.");
  const [first, second] = reopenStageActors(matched, [a.entry, b.entry]);
  const before = structuredClone([first, second]);
  const cast = [a, b];
  const cache = new Map(cast.map(({ cached }) => [studioBg3dModelCacheKey(cached.record.id, "webgpu"), cached]));
  const files = new Map(cast.map(({ cached, hash }) => [cached.record.id, { hash, byteSize: cached.record.byteSize }]));
  const update = vi.fn();
  const models = [first, second];
  const view = (index = 0) => {
    const selected = models[index];
    const h = {
      selectedCustomModel: selected, selectedIds: new Set([selected.id]),
      selectedModelCacheEntry: cast[index].cached, selectedModelJoints: collectStudioBg3dThreeJoints(cast[index].root),
      genericModelClassifications: new Map(models.map(model => [model.modelId, "character"])),
      attachmentByStorageModelIdRef: { current: files }, modelRootCacheRef: { current: cache },
      customModels: [...models], getCustomModels: () => models, updateCustomModelPose: update,
    };
    return <StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={vi.fn()} />;
  };
  const { rerender } = render(view());
  const mirror = () => screen.getByTestId("unified-cast-mirror-pose-btn");
  expect(mirror()).toHaveProperty("disabled", true);
  fireEvent.click(mirror());
  rerender(view(1));
  expect(mirror()).toHaveProperty("disabled", true);
  // 머리 크기만 바꾸면 접촉을 유지하지만 팔 길이가 달라지면 이전 판정을 재사용하지 않는다.
  const shape = { ...DEFAULT_STAGE_BODY_PROPORTIONS, headScale: 1.12 };
  models[1] = { ...second, bodyProportions: shape };
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", true);
  models[1] = { ...second, bodyProportions: { ...shape, armRatio: 0.9 } };
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", false);
  models[1] = second;
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", true);
  models[1] = { ...second, locked: true };
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", true);
  models[1] = { ...second, visible: false };
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", false);
  models.pop();
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", false);

  // 손 방향과 팔 각도를 그대로 두고 손바닥 간격만 2cm 넓힌다.
  models[1] = { ...second, position: new Vector3(...second.position).addScaledVector(a.normal, 0.02).toArray() };
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", false);
  models[1] = second;
  fireEvent.click(mirror());
  expect(update).not.toHaveBeenCalled();
  expect([first, second]).toEqual(before);
  files.set(second.modelId, { hash: "sha256:" + "0".repeat(64), byteSize: b.entry.byteLength });
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", false);
  files.set(second.modelId, { hash: b.hash, byteSize: b.entry.byteLength });
  // 대화 목록의 첫 두 자리가 아닌 경우에도 맞닿은 상대만 찾는다.
  models.splice(1, 0, { ...second, id: "distant", position: [4, 0, 2] });
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", true);
  models.splice(1, 1);

  const shoulder = collectStudioBg3dThreeJoints(a.root).find(joint => joint.name.endsWith("RightShoulder"));
  if (!first.pose || !shoulder) throw new Error("오른쪽 쇄골이 필요합니다.");
  const manual = applyBgCustomModelPoseUpdate(first, {
    joints: first.pose.joints.map(j => j.jointKey === shoulder.key ? { ...j, rotationOffset: [0, 0.6, 0, 0.8] } : j),
  });
  models[0] = manual;
  rerender(view());
  expect(mirror()).toHaveProperty("disabled", false);
  fireEvent.click(mirror());
  expect(update).toHaveBeenCalledOnce();
  const reflected = applyBgCustomModelPoseUpdate(manual, update.mock.calls[0][1]);
  expect(reflected.pose?.joints.find(j => j.jointKey === shoulder.key))
    .toEqual(manual.pose?.joints.find(j => j.jointKey === shoulder.key));
});
