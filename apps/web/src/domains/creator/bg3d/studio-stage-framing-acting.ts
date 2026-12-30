import { readStageShotActing, STAGE_HEAD, STAGE_NECK, type StageShotActing } from "../contracts/studio-stage-shot-acting";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { canRememberStageActor, resolveStageCast, stageModelContentKey, type StageDialogueSelection } from "./studio-stage-dialogue-pair";
import { isStageFaceLayer } from "./studio-stage-face-binding";

// 앞머리가 양쪽 눈썹을 가리는 배역에도 두 입 모양이 있다. 나머지 채널은 실제로 기록할 때만 검사한다.
const mouth = {
  enabled: true, weight: 1,
  targets: [0, 1].map(i => ({ targetKey: "mesh-0:target-" + i, weightOffset: 0 })),
};

export function stageActingKeys(acting: StageShotActing): StageDialogueSelection {
  const key = (actor: StageShotActing[number]) => stageModelContentKey(actor.nodeId, actor.hash);
  return [key(acting[0]), key(acting[1])];
}

/** 문서의 첨부뿐 아니라 현재 화면에서 실제로 준비된 두 원본의 얼굴·목·머리도 확인한다. */
export function readCurrentStageActing(
  h: StudioBg3dEditorHostBag, scene: StudioBg3dSceneDocument, keys: StageDialogueSelection,
) {
  if (keys.length !== 2 || !keys[0] || !keys[1] || keys[0] === keys[1]) return null;
  const [a, b] = resolveStageCast(h, keys).slots;
  if (!a?.model || !b?.model) return null;
  const actors = readStageShotActing(scene, [a.model.id, b.model.id]);
  if (!actors) return null;
  const cache = h.modelRootCacheRef.current;
  for (const [i, participant] of [a, b].entries()) {
    const model = participant.model, saved = actors[i];
    if (!model?.modelId || !canRememberStageActor(h, participant)
      || !h.readyCloneIds.has(model.id) || participant.key !== keys[i] || participant.contentHash !== saved.hash) return null;
    const file = h.attachmentByStorageModelIdRef.current.get(model.modelId);
    const entry = readStudioBg3dModelCacheEntry(cache, model.modelId, h.engineRuntime?.plan?.backend);
    if (!entry || !file || file.id !== saved.attachmentId || entry.record.contentHash !== saved.hash
      || entry.record.byteSize !== file.byteSize || entry.joints.length !== 65 || !isStageFaceLayer(entry.root, mouth)
      || saved.face?.targets.length && !isStageFaceLayer(entry.root, saved.face)) return null;
    const neck = entry.joints.find(joint => joint.key === STAGE_NECK);
    const head = entry.joints.find(joint => joint.key === STAGE_HEAD);
    if (!neck || !head || !/^mixamorig:?Neck$/u.test(neck.name) || !/^mixamorig:?Head$/u.test(head.name)
      || head.parentKey !== neck.key || neck.canonicalKey !== neck.key || head.canonicalKey !== head.key) return null;
  }
  return actors;
}
