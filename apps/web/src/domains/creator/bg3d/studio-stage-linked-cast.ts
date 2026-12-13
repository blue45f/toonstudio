import type { StudioCharacterStageCast } from "../contracts/studio-character-stage-cast";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";

interface StartState {
  readonly liveSharedSceneSession?: {
    readonly enteringElementId?: string;
    readonly enteringCast?: StudioCharacterStageCast;
  };
  readonly operation?: "insert" | "update";
  readonly sharedCharacters?: StudioStageSpawnerHostLike["sharedCharacters"];
  readonly sharedCharacterCaptureElementIds?: readonly string[];
  readonly primitives?: readonly unknown[];
  readonly customModels?: readonly unknown[];
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
}

/** 작업실에서 방금 보낸 인물에게 배경을 정하는 첫 화면이다. 이미 편집한 장면은 기존 선택을 연다. */
export function startsWithLinkedCast(h: StartState): boolean {
  const linked = h.sharedCharacterCaptureElementIds;
  return h.operation === "insert" && Boolean(linked?.length)
    && !h.primitives?.length && !h.customModels?.length && !h.canUndo && !h.canRedo;
}

/** 처음 보낸 중앙의 캐릭터에만 장소별 시작 구도를 적용한다. 위치를 편집했거나 참고용인 인물은 그대로 둔다. */
export function canFrameIncomingCast(h: StartState): boolean {
  const actors = h.sharedCharacters;
  const linked = h.sharedCharacterCaptureElementIds;
  if (!actors?.length) return !linked?.length;
  if (!startsWithLinkedCast(h) || actors.length !== 1 || linked?.length !== 1) return false;
  const actor = actors[0];
  const lead = h.liveSharedSceneSession?.enteringCast?.lead;
  if (lead) return actor.elementId === linked[0] && actor.elementId === h.liveSharedSceneSession?.enteringElementId
    && actor.stageTransform.rotationY === lead.rotationY
    && actor.stageTransform.position.every((coordinate, i) => coordinate === lead.position[i]);
  return actor.elementId === linked[0] && actor.stageTransform.position.every(coordinate => Math.abs(coordinate) < 0.001)
    && Math.abs(actor.stageTransform.rotationY) < 0.001;
}
