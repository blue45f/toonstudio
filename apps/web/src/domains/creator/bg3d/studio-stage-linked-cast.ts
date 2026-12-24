import type { StudioCharacterStageCast } from "../contracts/studio-character-stage-cast";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import { linkedStageActorFeetOnFloor, type LinkedActorViewHost } from "./studio-bg3d-location-linked-actor";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";

type StartActor = NonNullable<StudioStageSpawnerHostLike["sharedCharacters"]>[number]
  & Partial<Pick<StudioShared3dCharacterSource, "sourceHash" | "compatibility">>;

interface StartState extends LinkedActorViewHost {
  readonly liveSharedSceneSession?: {
    readonly enteringElementId?: string;
    readonly enteringCast?: StudioCharacterStageCast;
  };
  readonly operation?: "insert" | "update";
  readonly sharedCharacters?: readonly StartActor[];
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

/** 신발 굽과 발 모양 때문에 선 자세의 원점이 바닥에서 뜨는 보통 높이(m)의 한계. 의자나 바닥에 앉은 자세는 10cm 이상 내려간다. */
const STANDING_HEIGHT_LIMIT = 0.06;

/** 레이디코이처럼 발이 원점보다 훨씬 아래까지 내려오는 캐릭터는 원점이 높아도 바닥을 딛는다. 띄운 인물과는 실제 발 높이로 가른다. */
function standsAtHeight(h: StartState, { elementId, sourceHash, placementHash, compatibility, stageTransform }: StartActor) {
  const y = stageTransform.position[1];
  if (Math.abs(y) < STANDING_HEIGHT_LIMIT) return true;
  return y > 0 && sourceHash !== undefined && compatibility !== undefined
    && linkedStageActorFeetOnFloor(h, { elementId, sourceHash, placementHash, compatibility });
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
  // 높이는 작업실이 발을 바닥에 맞추며 잰 값이라 사용자가 옮긴 자리로 보지 않는다.
  const [x, , z] = actor.stageTransform.position;
  return actor.elementId === linked[0] && Math.abs(x) < 0.001 && Math.abs(z) < 0.001
    && Math.abs(actor.stageTransform.rotationY) < 0.001 && standsAtHeight(h, actor);
}
