import { stageBodyTransformIssue } from "./studio-stage-body-rig";
import { editableStageCharacter, type StageCharacterPoseHost } from "./studio-stage-character-controls";
import { isStagePoseTarget } from "./studio-stage-grip-occupancy";
import { createStageModelResolver, stageWebtoonActorForHash } from "./studio-stage-model-identity";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export type StageBodyHost = StageCharacterPoseHost & Pick<StudioUnifiedStageHostLike,
    "open" | "effectivelyVisibleLayerIds" | "commitStageBodyProportions" | "frozenCut" | "isTransforming"
    | "renderingThumbnail" | "updateCustomModelTransform">;

export const bodyFields = ["headScale", "shoulderRatio", "torsoRatio", "armRatio", "legRatio"] as const;
export function readBodyTarget(h: StageBodyHost) {
  if (h.open === false) return null;
  const selected = editableStageCharacter(h);
  if (!selected || !isStagePoseTarget(h, selected) || h.effectivelyVisibleLayerIds?.has(selected.id) === false) return null;
  const actor = h.getSelectedCustomModel?.() ?? selected;
  if (!actor.modelId) return null;
  const { contentHash } = createStageModelResolver(h)(actor);
  const issue = stageBodyTransformIssue(actor);
  const saved = actor.bodyProportions;
  // 같은 배치의 배역 교체·키 변경·되돌리기도 이전 조절값과 섞이지 않게 한다.
  const key = JSON.stringify([actor.id, actor.modelId, contentHash, issue, actor.scale, saved && bodyFields.map(field => saved[field])]);
  const cache = h.selectedModelCacheEntry;
  const scale = actor.scale;
  const preview = cache && cache.record.id === actor.modelId && cache.record.contentHash === contentHash
    && cache.record.byteSize > 0 && !issue && scale
    ? { root: cache.root, hash: cache.record.contentHash, scale: scale[1] } : null;
  return { key, actorId: actor.id, actorModelId: actor.modelId, saved, contentHash, preview, issue };
}

/** 복제본을 교체하는 동안에만 패널 자리를 유지한다. 편집에는 항상 실제 준비 상태를 쓴다. */
export function reloadingStageBodyKey(h: StageBodyHost) {
  const id = h.selectedCustomModel?.id;
  if (!id || !h.commitStageBodyProportions || h.readyCloneIds?.has(id) !== false) return null;
  const pending = readBodyTarget({ ...h, readyCloneIds: undefined });
  return pending && !pending.issue && stageWebtoonActorForHash(pending.contentHash)
    ? "body:" + pending.actorId + ":" + pending.actorModelId : null;
}
