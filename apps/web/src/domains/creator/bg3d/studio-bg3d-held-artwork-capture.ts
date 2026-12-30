import { freeStageActorHand } from "../contracts/studio-shared-3d-actor-hands";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { matchesStudioShared3dHeldArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dSharedCharacterCaptureAuthorityLease } from "./studio-bg3d-shared-character-capture-authority";

type CurrentStage = Pick<StudioBg3dEditorHostBag, "sharedCharacters" | "physicsRuntimeSourceRef" | "failedCloneIds"
  | "attachmentByStorageModelIdRef" | "storageModelIdByAttachmentIdRef">;

/** 촬영을 시작한 배역과 현재 손을 대조한다. 소품 원본은 저장한 파일을 찾을 때마다 같은 검증을 다시 거친다. */
export function studioBg3dHeldArtworkCaptureCurrent(
  host: CurrentStage, lease: StudioBg3dSharedCharacterCaptureAuthorityLease,
  actors: readonly StudioShared3dCharacterSource[], models: readonly BgCustomModelInstance[],
  scene: StudioBg3dSceneDocument, readVerifiedHash: (model: BgCustomModelInstance) => string | undefined,
): boolean {
  const live = host.sharedCharacters;
  const requested = actors.filter(actor => actor.heldArtwork !== undefined);
  if (live.filter(actor => actor.heldArtwork !== undefined).length !== requested.length) return false;
  if (!requested.length) return true;
  const expected = lease.snapshot.expectedCharacters.filter(actor => actor.heldArtwork !== undefined);
  if (requested.length !== expected.length) return false;
  for (const actor of requested) {
    const receipt = expected.find(item => item.elementId === actor.elementId);
    const current = live.find(item => item.elementId === actor.elementId);
    if (!receipt || !current || receipt.runtimeKey !== actor.runtimeKey || current.runtimeKey !== actor.runtimeKey
      || receipt.placementHash !== actor.placementHash || current.placementHash !== actor.placementHash
      || !jsonStructuresEqual(receipt.heldArtwork, actor.heldArtwork)
      || !jsonStructuresEqual(current.heldArtwork, receipt.heldArtwork)) return false;
    const held = receipt.heldArtwork;
    if (!held) continue;
    if (!freeStageActorHand(current, held.side) || !lease.captureElementIds.includes(actor.elementId) || !matchesStudioShared3dHeldArtwork(held, scene)) return false;
    const captured = models.find(model => model.id === held.propNodeId);
    const matches = host.physicsRuntimeSourceRef.current.customModels.filter(model => model.id === held.propNodeId);
    const model = matches[0];
    if (matches.length !== 1 || !model || !captured || !jsonStructuresEqual(model, captured)
      || host.failedCloneIds.has(model.id)) return false;
    const file = host.attachmentByStorageModelIdRef.current.get(model.modelId);
    if (!file || file.hash !== held.hash || host.storageModelIdByAttachmentIdRef.current.get(file.id) !== model.modelId
      || !jsonStructuresEqual(file, scene.attachments.find(item => item.id === file.id))
      || readVerifiedHash(model) !== held.hash) return false;
  }
  return true;
}
