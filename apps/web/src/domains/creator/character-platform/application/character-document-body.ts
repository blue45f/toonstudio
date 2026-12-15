import { sanitizeAvatarForgeState, type AvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { STUDIO_VRM_BODY_MATRIX_AXES, parseStudioVrmBodyMatrixAuthoring } from "../../vrm/studio-vrm-body-matrix-authoring";
import { STUDIO_VRM_BODY_SHAPE_KEYS } from "../../vrm/studio-vrm-body-shape-core";
import { STUDIO_VRM_PROPORTION_KEYS } from "../../vrm/studio-vrm-proportion-core";

import type { CharacterDeformationLayerV3, CharacterDocumentV3 } from "../document/character-document-document";

export const CHARACTER_BODY_LAYER = "deform:body-proportions";
type BodyLayer = Extract<CharacterDeformationLayerV3, { kind: "proportion" }>;

export function characterBodyLayer(forge: AvatarForgeState): BodyLayer {
  const measurements: Record<string, number> = {};
  for (const key of STUDIO_VRM_PROPORTION_KEYS) measurements[key] = forge.proportions[key];
  for (const key of STUDIO_VRM_BODY_SHAPE_KEYS) measurements[`shape.${key}`] = forge.proportions.bodyShape?.[key] ?? 0;
  if (forge.legacyHipWidth !== undefined) measurements.legacyHipWidth = forge.legacyHipWidth;
  const draft = forge.bodyMatrix;
  if (draft) {
    measurements.muscularityX = draft.matrix.muscularityX;
    measurements.fullnessY = draft.matrix.fullnessY;
    for (const key of STUDIO_VRM_PROPORTION_KEYS) measurements[`base.${key}`] = draft.base[key];
    for (const [key, offset] of Object.entries(draft.sliderOffsets)) measurements[`offset.${key}`] = offset;
  }
  return { kind: "proportion", layerId: CHARACTER_BODY_LAYER, name: "체형 비율", enabled: true, measurements,
    ...(forge.presetId ? { forgePresetId: forge.presetId } : {}),
    ...(forge.proportions.presetId ? { presetId: forge.proportions.presetId } : {}),
    ...(forge.bodyPresetId ? { silhouetteId: forge.bodyPresetId } : {}) };
}

export function readCharacterBodyLayer(layer: BodyLayer, current: AvatarForgeState): AvatarForgeState {
  const values = layer.measurements;
  const bodyMatrix = parseStudioVrmBodyMatrixAuthoring({
    base: Object.fromEntries(STUDIO_VRM_PROPORTION_KEYS.map(key => [key, values[`base.${key}`]])),
    matrix: { muscularityX: values.muscularityX, fullnessY: values.fullnessY },
    sliderOffsets: Object.fromEntries(STUDIO_VRM_BODY_MATRIX_AXES.map(key => [key, values[`offset.${key}`]])),
  });
  // 둘레를 기록하기 전 원고를 열면 기존 모델의 둘레를 유지한다. 새 원고의 0은 명시적인 중립값이다.
  const hasShape = STUDIO_VRM_BODY_SHAPE_KEYS.some(key => values[`shape.${key}`] !== undefined);
  const bodyShape = hasShape
    ? Object.fromEntries(STUDIO_VRM_BODY_SHAPE_KEYS.map(key => [key, values[`shape.${key}`]]))
    : current.proportions.bodyShape;
  const next = sanitizeAvatarForgeState({ ...current, presetId: layer.forgePresetId, bodyPresetId: layer.silhouetteId,
    legacyHipWidth: values.legacyHipWidth ?? current.legacyHipWidth, proportions: { ...values, presetId: layer.presetId, bodyShape }, bodyMatrix });
  const canonical = characterBodyLayer(next);
  if (Object.entries(values).some(([key, value]) => canonical.measurements[key] !== value)
    || !STUDIO_VRM_PROPORTION_KEYS.every(key => values[key] === canonical.measurements[key])
    || canonical.silhouetteId !== layer.silhouetteId || canonical.forgePresetId !== layer.forgePresetId) throw new Error("현재 관절 리그에서 문서의 체형 비율을 재생할 수 없습니다.");
  return next;
}

export function writeCharacterBody(document: CharacterDocumentV3, forge: AvatarForgeState): CharacterDocumentV3 {
  const slots = { ...document.recipe.slots };
  if (!forge.proportions.presetId) delete slots.body;
  return { ...document, recipe: { ...document.recipe, slots }, deformation: { layers: [
    ...document.deformation.layers.filter(layer => layer.layerId !== CHARACTER_BODY_LAYER), characterBodyLayer(forge),
  ] } };
}
