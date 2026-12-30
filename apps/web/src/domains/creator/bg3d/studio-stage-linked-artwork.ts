import { freeStageActorHand, sameStageHeldArtwork } from "../contracts/studio-shared-3d-actor-hands";
import {
  parseStudioShared3dHeldArtwork,
  type StudioShared3dHeldArtwork,
} from "../contracts/studio-shared-3d-stage-collection-normalize";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";

type Grip = StudioShared3dHeldArtwork | null;
type Actor = StudioShared3dCharacterSource;

/** undefined는 아직 소품을 바꾼 적 없는 배우, null은 기존 결합을 명시적으로 푼 배우다. */
export interface StudioStageArtworkChange {
  readonly heldArtwork: true;
  readonly elementId: string;
  readonly runtimeKey: string;
  readonly placementHash: string;
  readonly before: Grip | undefined;
  readonly after: Grip;
}

/** 손 결합만 기록한다. 원고의 캐릭터 문서와 소품의 바닥 위치는 바꾸지 않는다. */
export function stageArtworkChange(actor: Actor, after: Grip): StudioStageArtworkChange {
  return Object.freeze({
    heldArtwork: true, elementId: actor.elementId, runtimeKey: actor.runtimeKey, placementHash: actor.placementHash,
    before: actor.heldArtwork, after,
  });
}

export function planStageLinkedArtwork(
  actors: readonly Actor[],
  change: StudioStageArtworkChange,
  direction: "commit" | "undo" | "redo",
  captureIds: readonly string[],
) {
  const actor = actors.find(item => item.elementId === change.elementId);
  const before = direction === "undo" ? change.after : change.before;
  const after = direction === "undo" ? change.before : change.after;
  if (!actor || actor.locked || actor.runtimeKey !== change.runtimeKey || actor.placementHash !== change.placementHash
    || !sameStageHeldArtwork(actor.heldArtwork, before) || sameStageHeldArtwork(before, after)) return null;
  if (after && (!parseStudioShared3dHeldArtwork(after) || !freeStageActorHand(actor, after.side)
    || actors.some(item => item !== actor && item.heldArtwork?.propNodeId === after.propNodeId)
    || (direction === "commit" && !captureIds.includes(actor.elementId)))) return null;
  return { actor, after };
}
