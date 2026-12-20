import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import {
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES,
  type StudioBg3dModelAttachment,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { rejectStageRecast, type StudioStageReplacement } from "./studio-bg3d-selected-model-replacement";
import { collectStudioBg3dEffectivelyVisibleEntityIds, readStudioBg3dHiddenTagSet } from "./studio-bg3d-hierarchy";
import { stageModelContentKey } from "./studio-stage-dialogue-pair";
import { planStagePoseWithProps } from "./studio-stage-hand-prop";
import { recastStageActor } from "./studio-stage-recast-anchor";
import { fitStageRecastSeat, restoreStageSeatPose } from "./studio-stage-recast-seat";
import { readStageRecastNames } from "./studio-stage-recast-target";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

type Model = Pick<StudioBg3dModelRootCacheEntry, "root" | "normalizationScale" | "runtimeVariant"> & {
  readonly record: Pick<StudioBg3dModelRootCacheEntry["record"], "id" | "contentHash" | "byteSize">;
};
interface Host extends Pick<StudioBg3dModelImportActionsContext, "materialBackend" | "physicsRuntimeSourceRef"> {
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, Model> };
}

const stoolHashes = new Set(["sha256:" + webtoonStageModel("linden-stool", "desktop").sha256,
  "sha256:" + webtoonStageModel("linden-stool", "mobile").sha256]);

/** 명시적으로 교체한 자리와 원본이 모두 일치하는 컷만 잇는다. 카메라와 발화자 순서는 유지한다. */
function recastDialogue(document: StudioBg3dSceneDocument, previous: string, next: string): StudioBg3dSceneDocument {
  if (!document.shots?.some(shot => shot.dialogue?.actorKeys.includes(previous))) return document;
  const shots = document.shots.map(shot => {
    if (!shot.dialogue) return shot;
    const [a, b] = shot.dialogue.actorKeys;
    if (a === next || b === next || (a !== previous && b !== previous)) return shot;
    const actorKeys = [a === previous ? next : a, b === previous ? next : b] as const;
    return { ...shot, dialogue: { ...shot.dialogue, actorKeys } };
  });
  return { ...document, shots };
}

/** 저장소가 새 파일을 준비한 뒤, 원고에 새 연결을 공개하기 직전에 한 번만 계산한다. */
export function planStageRecast(
  ctx: Host,
  replacement: StudioStageReplacement | undefined,
  placements: readonly BgCustomModelInstance[],
  attachments: ReadonlyMap<string, StudioBg3dModelAttachment>,
  storageIds: ReadonlyMap<string, string>,
) {
  if (!replacement?.cast) return;
  const { cast, instanceId, modelId } = replacement;
  const names = readStageRecastNames(cast);
  const before = ctx.physicsRuntimeSourceRef.current;
  const incoming = placements[0];
  if (!names || placements.length !== 1 || !incoming || incoming.modelId === modelId || !replacement.isCurrent(before)) {
    rejectStageRecast();
  }
  const rootOf = (storageId: string, hash: string, character: boolean) => {
    const attachment = attachments.get(storageId);
    const cached = readStudioBg3dModelCacheEntry(ctx.modelRootCacheRef.current, storageId, ctx.materialBackend);
    if (!attachment || attachment.hash !== hash || storageIds.get(attachment.id) !== storageId
      || parseStudioGeneric3dWorkflowMetadata(attachment)?.classification !== (character ? "character" : "prop")
      || !cached || cached.record.id !== storageId || cached.record.contentHash !== hash
      || cached.record.byteSize !== attachment.byteSize) rejectStageRecast();
    return cached.root;
  };
  const from = rootOf(modelId, cast.sourceHash, true);
  const to = rootOf(incoming.modelId, cast.targetHash, true);
  const props = before.customModels.filter(model => model.parentId === instanceId);
  for (const model of props) {
    const attachment = attachments.get(model.modelId);
    if (!attachment || !model.handGrip) rejectStageRecast();
    rootOf(model.modelId, attachment.hash, false);
  }
  const visible = collectStudioBg3dEffectivelyVisibleEntityIds(
    [...before.primitives, ...before.customModels], readStudioBg3dHiddenTagSet(before.document),
  );
  if (!visible.has(instanceId) || props.some(item => !visible.has(item.id))) rejectStageRecast();
  const stools = before.customModels.flatMap(model => {
    const hash = attachments.get(model.modelId)?.hash;
    return hash && stoolHashes.has(hash) && visible.has(model.id)
      ? [{ model, root: rootOf(model.modelId, hash, false) }] : [];
  });
  const plan = planStagePoseWithProps({
    physicsRuntimeSourceRef: ctx.physicsRuntimeSourceRef, modelRootCacheRef: ctx.modelRootCacheRef,
    backend: ctx.materialBackend, blocked: false,
  }, instanceId, models => {
    const original = models.find(model => model.id === instanceId && model.modelId === modelId);
    if (!original) return null;
    const castModel = recastStageActor(restoreStageSeatPose(original, from), incoming, from, to,
      webtoonStageModel(names.before, "desktop").labelKo, webtoonStageModel(names.after, "desktop").labelKo);
    const next = castModel && fitStageRecastSeat(original, castModel, from, to, stools);
    if (!next) return null;
    return {
      customModels: models.map(model => model === original ? next : model),
      command: { commandId: "studio.bg3d.model.recast", label: "배역 바꾸기", source: "menu" as const },
    };
  });
  if (!plan) rejectStageRecast();

  // 직전 편집이 아직 노드로 직렬화되지 않았을 수 있다. 모델 목록 전체를 저장과 똑같은 경로로 확인한다.
  const { customModels, command } = plan;
  const baseDocument = recastDialogue(before.document,
    stageModelContentKey(instanceId, cast.sourceHash), stageModelContentKey(instanceId, cast.targetHash));
  const candidate = tryAdaptStudioBg3dRuntimeToDocument({
    primitives: before.primitives, customModels, baseDocument, attachmentByStorageModelId: attachments,
  });
  if (!candidate.ok || candidate.value.counts.droppedPrimitives || candidate.value.counts.droppedCustomModels
    || candidate.value.diagnostics.length || candidate.value.counts.emittedPrimitives !== before.primitives.length
    || candidate.value.counts.emittedCustomModels !== before.customModels.length
    || new TextEncoder().encode(candidate.value.serialized).byteLength > STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES) rejectStageRecast();
  const { document } = candidate.value;
  const selected = document.nodes.find(node => node.id === instanceId);
  if (selected?.kind !== "model" || selected.attachmentId !== attachments.get(incoming.modelId)?.id
    || !jsonStructuresEqual(document.materialEditing, before.document.materialEditing)
    || !jsonStructuresEqual(document.shots, baseDocument.shots)
    || !jsonStructuresEqual(document.output, before.document.output)) rejectStageRecast();
  for (const prop of props) {
    const saved = document.nodes.find(node => node.id === prop.id);
    if (saved?.kind !== "model" || saved.parentId !== instanceId || saved.handGrip?.side !== prop.handGrip?.side
      || saved.attachmentId !== attachments.get(prop.modelId)?.id) rejectStageRecast();
  }
  if (ctx.physicsRuntimeSourceRef.current !== before || !replacement.isCurrent(before)) rejectStageRecast();
  return { before, customModels, command, document, instanceId };
}
