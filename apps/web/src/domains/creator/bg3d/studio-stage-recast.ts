import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import {
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES,
  type StudioBg3dModelAttachment,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { rejectStageRecast, type StudioStageImportReplacement } from "./studio-bg3d-selected-model-replacement";
import { collectStudioBg3dEffectivelyVisibleEntityIds, readStudioBg3dHiddenTagSet } from "./studio-bg3d-hierarchy";
import { readStageArtworkGrip } from "./studio-stage-artwork-grip";
import { stageBackrestSeatId } from "./studio-stage-backrest-seat";
import { stageBodyRig } from "./studio-stage-body-rig";
import { stageModelContentKey } from "./studio-stage-dialogue-pair";
import { matchPreviousDrawing, type DrawingHistoryHost } from "./studio-stage-drawing-history";
import { planStagePoseWithProps } from "./studio-stage-hand-prop";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { dressStageDrawing, recastStageActor } from "./studio-stage-recast-anchor";
import { transferStageRecastExpression } from "./studio-stage-recast-expression";
import { recastStageHighFive } from "./studio-stage-recast-high-five";
import { stageCafeFixtureKind } from "./studio-stage-seat-fixtures";
import { stageLiveSelectionIssue } from "./studio-stage-selection";
import { fitStageRecastSeat, restoreStageSeatPose } from "./studio-stage-recast-seat";
import { readStageRecastNames, readStageRecastRoot, stageRecastActor } from "./studio-stage-recast-target";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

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
  ctx: DrawingHistoryHost,
  replacement: StudioStageImportReplacement | undefined,
  placements: readonly BgCustomModelInstance[],
  attachments: ReadonlyMap<string, StudioBg3dModelAttachment>,
  storageIds: ReadonlyMap<string, string>,
) {
  if (!replacement || "templateScene" in replacement || !replacement.cast) return;
  const { cast, instanceId, modelId } = replacement;
  const before = ctx.physicsRuntimeSourceRef.current;
  const incoming = placements[0];
  if (placements.length !== 1 || !incoming || incoming.modelId === modelId || !replacement.isCurrent(before)) {
    rejectStageRecast();
  }
  // 교체 직전의 첨부로 검증하되 아직 확정되지 않은 연결을 편집기에 쓰지 않는다.
  const editingHost = {
    ...ctx, attachmentByStorageModelIdRef: { current: attachments }, storageModelIdByAttachmentIdRef: { current: storageIds },
  };
  const rootOf = (storageId: string, hash: string, expected: "character" | "prop", held?: BgCustomModelInstance) => {
    const attachment = attachments.get(storageId);
    if (!attachment || attachment.hash !== hash || storageIds.get(attachment.id) !== storageId) rejectStageRecast();
    const classification = parseStudioGeneric3dWorkflowMetadata(attachment)?.classification;
    if (classification !== expected) {
      // 보관함에서 꺼낸 미분류 소품은 현재 손에 든 원화의 출처·권리·형상이 모두 맞을 때만 다시 쥔다.
      if (classification || expected !== "prop" || !held?.handGrip || held.modelId !== storageId
        || readStageArtworkGrip(editingHost, held)?.hash !== hash) rejectStageRecast();
    }
    return readStageRecastRoot(ctx, storageId, attachment) ?? rejectStageRecast();
  };
  // 같은 파일을 쓰는 상대역도 체형은 다를 수 있다. 첨부를 검증한 뒤 인물별로 기준 골격을 정한다.
  const actorRoot = (id: string, hash: string, shape: BgCustomModelInstance["bodyProportions"]) => {
    const root = rootOf(id, hash, "character");
    if (shape === undefined) return root;
    if (root.parent || !stageWebtoonActorForHash(hash)) rejectStageRecast();
    return stageBodyRig(root, hash, shape) ?? rejectStageRecast();
  };
  const previous = before.customModels.find(model => model.id === instanceId && model.modelId === modelId);
  if (!previous) rejectStageRecast();
  const from = actorRoot(modelId, cast.sourceHash, previous.bodyProportions);
  const to = actorRoot(incoming.modelId, cast.targetHash, previous.bodyProportions);
  const names = readStageRecastNames(cast, from);
  const props = before.customModels.filter(model => model.parentId === instanceId);
  if (!names || (names.drawing && props.length)) rejectStageRecast();
  const previousFace = previous.morph;
  const nextFace = previousFace && transferStageRecastExpression(previousFace, from, cast, to);
  if (nextFace === null) rejectStageRecast();
  for (const model of props) {
    const attachment = attachments.get(model.modelId);
    if (!attachment || !model.handGrip) rejectStageRecast();
    rootOf(model.modelId, attachment.hash, "prop", model);
  }
  const visible = collectStudioBg3dEffectivelyVisibleEntityIds(
    [...before.primitives, ...before.customModels], readStudioBg3dHiddenTagSet(before.document),
  );
  if (!visible.has(instanceId) || props.some(item => !visible.has(item.id))) rejectStageRecast();
  const partner = cast.highFivePartner;
  const seats = names.drawing || partner ? [] : before.customModels.flatMap(model => {
    const hash = attachments.get(model.modelId)?.hash;
    const kind = stageCafeFixtureKind(hash) ?? stageBackrestSeatId(hash);
    if (!hash || !kind || kind === "linden-tea" || !visible.has(model.id)) return [];
    // 서 있는 배역은 좌판을 쓰지 않는다. 착석이 확인된 뒤에만 의자 원본과 첨부를 대조한다.
    return [{ model, kind, get root() { return rootOf(model.modelId, hash, "prop"); } }];
  });
  const plan = planStagePoseWithProps({
    physicsRuntimeSourceRef: ctx.physicsRuntimeSourceRef, modelRootCacheRef: ctx.modelRootCacheRef,
    backend: ctx.materialBackend, blocked: false, editingHost,
  }, instanceId, models => {
    const original = models.find(model => model.id === instanceId && model.modelId === modelId);
    if (!original || !jsonStructuresEqual(original.morph, previousFace)) return null;
    // 기본 인물의 메시 순번과 빈 레이어는 팔과 좌석 계산에 쓰지 않는다. 검증한 표정을 그 뒤에 복원한다.
    const separateFace = nextFace && (names.before?.kind === "vrm-character" || !nextFace.targets.length);
    const body = separateFace ? { ...original, morph: undefined } : original;
    const withFace = (model: BgCustomModelInstance) => separateFace ? { ...model, morph: nextFace } : model;
    const label = webtoonStageModel(names.after, "desktop").labelKo;
    if (partner) {
      const other = models.find(model => model.id === partner.id && model.modelId === partner.modelId);
      const ids = new Set([instanceId, partner.id]);
      if (!other || names.drawing || !stageRecastActor(partner.hash) || stageLiveSelectionIssue(before, ids)
        || ctx.canRecastStageFamily?.([...ids]) === false || [...before.primitives, ...models].some(item =>
          (item.parentId && ids.has(item.parentId)) || (item.linkedSourceId && ids.has(item.linkedSourceId)))) return null;
      const pair = recastStageHighFive(
        { model: body, root: from, contentHash: cast.sourceHash, name: names.before.labelKo },
        { model: incoming, root: to, contentHash: cast.targetHash, name: label },
        { model: other, root: actorRoot(partner.modelId, partner.hash, other.bodyProportions), contentHash: partner.hash },
      );
      if (!pair || !jsonStructuresEqual(other.morph, pair[1].morph)
        || !jsonStructuresEqual(other.bodyProportions, pair[1].bodyProportions)) return null;
      return {
        customModels: models.map(model => model === original ? withFace(pair[0]) : model === other ? pair[1] : model),
        command: { commandId: "studio.bg3d.model.recast", label: "하이파이브 배역 바꾸기", source: "menu" as const },
      };
    }
    const castModel = names.drawing
      ? dressStageDrawing(original, incoming, from, to, names.drawing, cast.targetHash, label)
      : recastStageActor(restoreStageSeatPose(body, from), incoming, from, to,
        names.before.labelKo, label);
    const next = names.drawing ? castModel : castModel && fitStageRecastSeat(body, castModel, from, to, seats);
    if (!next) return null;
    return {
      customModels: models.map(model => model === original ? withFace(next) : model),
      command: { commandId: "studio.bg3d.model.recast", label: names.drawing ? "배역 입히기" : "배역 바꾸기", source: "menu" as const },
    };
  });
  if (!plan) rejectStageRecast();

  const { command } = plan;
  const next = plan.customModels.find(model => model.id === instanceId);
  const matched = names.drawing && next ? matchPreviousDrawing(ctx, {
    next, drawing: names.drawing, from, to, attachments, storageIds,
  }) : null;
  const customModels = matched ? plan.customModels.map(model =>
    model.id === matched[0].id ? matched[0] : model.id === instanceId ? matched[1] : model) : plan.customModels;
  // 직전 편집이 아직 노드로 직렬화되지 않았을 수 있다. 모델 목록 전체를 저장과 똑같은 경로로 확인한다.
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
  const expected = customModels.find(model => model.id === instanceId);
  if (selected?.kind !== "model" || selected.attachmentId !== attachments.get(incoming.modelId)?.id
    || !expected || !jsonStructuresEqual(selected.pose, expected.pose)
    || !jsonStructuresEqual(expected.bodyProportions, previous.bodyProportions)
    || !jsonStructuresEqual(selected.bodyProportions, previous.bodyProportions)
    || !jsonStructuresEqual(selected.morph, names.drawing ? expected.morph : nextFace)
    || !jsonStructuresEqual(document.materialEditing, before.document.materialEditing)
    || !jsonStructuresEqual(document.camera, before.document.camera)
    || !jsonStructuresEqual(document.shots, baseDocument.shots)
    || !jsonStructuresEqual(document.output, before.document.output)) rejectStageRecast();
  const first = matched?.[0] ?? (partner && customModels.find(model => model.id === partner.id));
  if (first) {
    const saved = document.nodes.find(node => node.id === first.id);
    if (saved?.kind !== "model" || saved.attachmentId !== attachments.get(first.modelId)?.id
      || !jsonStructuresEqual(saved.bodyProportions, first.bodyProportions)
      || !jsonStructuresEqual(saved.pose, first.pose) || !jsonStructuresEqual(saved.morph, first.morph)) rejectStageRecast();
  }
  for (const prop of props) {
    const saved = document.nodes.find(node => node.id === prop.id);
    if (saved?.kind !== "model" || saved.parentId !== instanceId || saved.handGrip?.side !== prop.handGrip?.side
      || saved.attachmentId !== attachments.get(prop.modelId)?.id) rejectStageRecast();
  }
  if (ctx.physicsRuntimeSourceRef.current !== before || !replacement.isCurrent(before)) rejectStageRecast();
  return { before, customModels, command, document, instanceId };
}
