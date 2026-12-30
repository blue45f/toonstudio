import { getAuthSessionRevision, getAuthUserId } from "@/platform/auth-session-bridge";
import { freeStageActorHand, sameStageHeldArtwork } from "../contracts/studio-shared-3d-actor-hands";
import type { StudioShared3dHeldArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { readStageArtworkGripMesh } from "./studio-stage-artwork-grip";
import { stageArtworkChange } from "./studio-stage-linked-artwork";
import { stageVrmArtworkPlate } from "./studio-stage-vrm-artwork-plate";
import type { StageVrmHeldProp } from "./studio-stage-vrm-held-prop";

type Host = StudioBg3dEditorHostBag;
type Actor = StudioShared3dCharacterSource;
type Hand = StudioShared3dHeldArtwork["side"];

function readPlate(h: Host, model: BgCustomModelInstance) {
  const { id, modelId, scale, constraints } = model;
  const file = h.attachmentByStorageModelIdRef.current.get(modelId);
  if (file?.metricPolicy !== "authored-metres" || model.parentId || model.handGrip || model.locked
    || model.visible === false || model.linkedSourceId || model.billboard || model.materialOverride || model.modelTexturePaint
    || model.morph || model.pose || (constraints?.enabled && (constraints.aims.length || constraints.twoBoneIks.length))
    || !h.effectivelyVisibleLayerIds.has(id) || h.failedCloneIds.has(id)
    || h.sceneHierarchy.childrenByParent.get(id)?.length || scale.some(value => !(value > 0 && Math.abs(value - scale[0]) < 1e-8))) return null;
  const grip = readStageArtworkGripMesh(h, model);
  if (!grip) return null;
  const worldScale = scale[0] * grip.normalizationScale;
  if (!stageVrmArtworkPlate(grip.geometry, worldScale)) return null;
  return { ...grip, file, worldScale };
}

/** 바닥과 손에 같은 그림을 두 번 그리지 않도록 유효한 손 연결과 바닥 제외 목록을 함께 만든다. */
export function stageActorArtworkViews(h: Host) {
  const heldProps = new Map<string, StageVrmHeldProp>();
  const heldIds = new Set<string>();
  for (const actor of h.sharedCharacters) {
    const held = actor.heldArtwork;
    if (!held || !freeStageActorHand(actor, held.side) || actor.compatibility.previewOmissions.length
      || h.sharedCharacters.some(other => other !== actor && other.heldArtwork?.propNodeId === held.propNodeId)) continue;
    const model = h.customModelById.get(held.propNodeId);
    if (!model) continue;
    const plate = readPlate(h, model);
    if (!plate || plate.hash !== held.hash) continue;
    const { mesh, geometry, file, worldScale } = plate;
    const { id, modelId } = model;
    const cache = h.modelRootCacheRef.current;
    const entry = readStudioBg3dModelCacheEntry(cache, modelId, h.materialBackend);
    const account = getAuthUserId();
    const revision = getAuthSessionRevision();
    const session = h.modalAssetSessionRef.current;
    if (!entry || mesh.parent !== entry.root) continue;
    // 매 프레임 출처를 재파싱하지 않는다. 손을 표시하는 동안 원본과 사용자의 동일성만 확인한다.
    const isCurrent = () => h.open && h.modalAssetSessionRef.current === session
      && account === getAuthUserId() && revision === getAuthSessionRevision()
      && h.attachmentByStorageModelIdRef.current.get(modelId) === file
      && h.storageModelIdByAttachmentIdRef.current.get(file.id) === modelId
      && h.modelRootCacheRef.current === cache && h.isMaterialBackendCurrent()
      && readStudioBg3dModelCacheEntry(cache, modelId, h.materialBackend) === entry
      && mesh.parent === entry.root && h.customModelById.get(id) === model && !h.failedCloneIds.has(id);
    heldProps.set(actor.elementId, { ...held, mesh, geometry, worldScale, isCurrent });
    heldIds.add(id);
  }
  return { heldProps, heldIds };
}

export function availableStageArtwork(h: Host, actor: Actor) {
  if (actor.heldArtwork || h.frozenCut || actor.locked || actor.compatibility.previewOmissions.length
    || !h.includeSharedCharactersInCapture || h.sceneBaseDocument.output.sixPassLt) return [];
  const used = new Set(h.sharedCharacters.map(item => item.heldArtwork?.propNodeId));
  return h.customModels.flatMap(model => {
    if (used.has(model.id)) return [];
    const source = readPlate(h, model);
    if (!source) return [];
    return [{ id: model.id, hash: source.hash, name: model.name || source.file.name,
      cm: Math.round(source.worldScale * source.geometry.height * 10_000) / 100 }];
  });
}

export function stageArtworkBusy(h: Host, actor: Actor) {
  const live = h.physicsRuntimeSourceRef.current;
  return !h.open || h.frozenCut || actor.locked || h.isRestoringScene || h.isCapturing || h.captureInFlightRef.current
    || h.ltInsertAbortRef.current !== null || h.isBatchRenderingShots || h.isUploadingModel || Boolean(h.deletingModelId)
    || Boolean(h.applyingTemplateId) || h.destructiveMutationGuardRef.current.blocksClose || h.physicsInteractionLocked
    || h.isTransforming || h.placementActive || h.placementSessionRef.current.phase === "preview"
    || Boolean(h.sceneRecoveryError) || live.revision !== h.canonicalRevision || live.customModels !== h.customModels
    || (!actor.heldArtwork && (h.sharedCharacterStatuses[actor.runtimeKey] !== "ready"
      || !h.sharedCharacterCaptureElementIds.includes(actor.elementId) || h.hasPendingClone || h.hasCloneFailure
      || h.readinessState.phase !== "ready" || Boolean(h.sharedStageUpdateBlockedReason)));
}

/** 원고 쪽의 양손 소품을 덮지 않는다. 실패한 소품도 선택한 배역에서 내려놓을 수 있다. */
export function changeStageActorArtwork(
  h: Host, actor: Actor, choice: ReturnType<typeof availableStageArtwork>[number] | null, side: Hand,
) {
  const current = h.effectiveSelectedSharedCharacter;
  if (!current || current.elementId !== actor.elementId || current.runtimeKey !== actor.runtimeKey
    || current.placementHash !== actor.placementHash || !sameStageHeldArtwork(current.heldArtwork, actor.heldArtwork)
    || h.selectedIdsRef.current.size || stageArtworkBusy(h, current)) return false;
  if (!choice) return Boolean(current.heldArtwork && h.commitHeldArtwork(stageArtworkChange(current, null)));
  if (!freeStageActorHand(current, side) || !availableStageArtwork(h, current)
    .some(item => item.id === choice.id && item.hash === choice.hash)) return false;
  return h.commitHeldArtwork(stageArtworkChange(current, { propNodeId: choice.id, hash: choice.hash, side }));
}
