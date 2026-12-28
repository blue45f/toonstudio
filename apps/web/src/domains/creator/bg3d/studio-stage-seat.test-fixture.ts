import { Group } from "three";

import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { planStageCafeSeating } from "./studio-stage-cafe-seating";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import type { StageSeatSupport } from "./studio-stage-seat-support";
import { WORKSHOP_SEAT } from "./studio-stage-workshop";

/** 실제 가져오기와 같은 정규화·회전·배율을 거쳐 캐시 원본과 장면의 복제본을 따로 만든다. */
export async function placedWorkshopSeat(seat: StageSeatSupport) {
  const request = planStageCafeSeating({
    seats: [seat], table: false, stool: "caster-wheel-bench", existing: [], profile: "desktop",
  }).models?.[0];
  if (!request?.positionOffset || !request.entry.furnitureHeightMeters || request.entry.id !== WORKSHOP_SEAT.entry.id) {
    throw new Error("작업 의자 배치 정보가 없습니다.");
  }
  const { entry, positionOffset, rotationYRadians } = request;
  const { root } = await loadStageMesh(entry.assetUrl);
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 1),
    { root, normalizationScale, joints: [] }, undefined, {
      classification: "prop", position: positionOffset, heightMeters: request.entry.furnitureHeightMeters, rotationYRadians,
    });
  const copy = root.clone();
  const group = new Group().add(copy);
  group.position.set(...model.position);
  group.rotation.set(...model.rotation);
  group.scale.set(...model.scale);
  group.updateMatrixWorld(true);
  rememberStageModelFootprint(group, measureStudioBg3dModelBounds(copy), copy);
  return { root, model, group, entry, kind: "caster-wheel-bench" as const };
}
