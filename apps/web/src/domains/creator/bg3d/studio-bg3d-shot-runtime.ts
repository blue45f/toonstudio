/**
 * Projects an already-canonical scene document's shot-owned runtime fields back to the editor's
 * legacy arrays. Shot application is rejected when the two representations no longer describe
 * exactly the same node set; silently dropping or inventing an entity would make a storyboard cut
 * destructive.
 */

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { applyStageShotActing, type StageShotActing } from "../contracts/studio-stage-shot-acting";
import { STAGE_FACE_BROW_KEYS } from "./studio-stage-face-binding";
import { stageFaceMeasurements } from "./studio-stage-face-measurements";

export interface StudioBg3dShotRuntimeProjection {
  readonly primitives: BgPrimitive[];
  readonly customModels: BgCustomModelInstance[];
}

/**
 * Pins every embedded model clip to its stored timeline sample for deterministic batch capture.
 * The persisted shot remains untouched; only the transient document projected into the renderer
 * is frozen. Pose, morph, constraints, and the sampled `timeSeconds` are preserved exactly.
 */
export function freezeStudioBg3dShotAnimationsForBatch(
  document: StudioBg3dSceneDocument,
): StudioBg3dSceneDocument {
  let changed = false;
  const nodes = document.nodes.map((node) => {
    if (node.kind !== "model" || !node.animation?.playing) return node;
    changed = true;
    return {
      ...node,
      animation: {
        ...node.animation,
        playing: false,
      },
    };
  });
  return changed ? { ...document, nodes } : document;
}

export function projectStudioBg3dShotVisibilityToRuntime(
  primitives: readonly BgPrimitive[],
  customModels: readonly BgCustomModelInstance[],
  document: StudioBg3dSceneDocument,
  applyActing = true,
): StudioBg3dShotRuntimeProjection | null {
  if (document.nodes.length !== primitives.length + customModels.length) return null;

  const nodeById = new Map(document.nodes.map((node) => [node.id, node] as const));
  if (nodeById.size !== document.nodes.length) return null;

  const nextPrimitives: BgPrimitive[] = [];
  for (const primitive of primitives) {
    const node = nodeById.get(primitive.id);
    if (!node || node.kind !== "primitive" || node.primitiveKind !== primitive.kind) return null;
    nextPrimitives.push({ ...primitive, visible: node.visible });
    nodeById.delete(primitive.id);
  }

  const acting = applyActing && document.shots?.find(shot => shot.id === document.activeShotId)?.acting;
  const models = acting ? projectStageShotActors(customModels, document, acting) : customModels;
  if (!models) return null;
  const nextCustomModels: BgCustomModelInstance[] = [];
  for (const model of models) {
    const node = nodeById.get(model.id);
    if (!node || node.kind !== "model") return null;
    nextCustomModels.push({
      ...model,
      visible: node.visible,
      ...(node.animation || model.animation
        ? { animation: node.animation ? { ...node.animation } : undefined }
        : {}),
    });
    nodeById.delete(model.id);
  }

  return nodeById.size === 0
    ? { primitives: nextPrimitives, customModels: nextCustomModels }
    : null;
}

/** 촬영과 편집 모두 검증이 끝난 같은 장면에서 두 배역만 읽는다. 한쪽이라도 빠지면 둘 다 변경하지 않는다. */
export function projectStageShotActors(
  models: readonly BgCustomModelInstance[], scene: StudioBg3dSceneDocument, acting: StageShotActing,
) {
  if (applyStageShotActing(scene, acting) !== scene) return null;
  const result = [...models];
  for (const actor of acting) {
    const face = stageFaceMeasurements(actor.hash);
    if (!face || !face.hasBrows && actor.face?.targets.some(target => STAGE_FACE_BROW_KEYS.has(target.targetKey))) return null;
    const index = models.findIndex(model => model.id === actor.nodeId);
    const model = models[index], node = scene.nodes.find(item => item.id === actor.nodeId);
    if (!model || node?.kind !== "model" || model.visible === false || model.locked || model.linkedSourceId
      || model.parentId || model.handGrip || model.animation || model.billboard) return null;
    result[index] = { ...model, pose: node.pose, morph: node.morph };
  }
  return result;
}
