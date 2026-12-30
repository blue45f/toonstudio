import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { StudioShared3dHeldArtwork } from "./studio-shared-3d-stage-collection-normalize";

type Grip = StudioShared3dHeldArtwork | null | undefined;

/** 연결 정보 생략과 이 컷에서 명시적으로 소품을 놓은 상태는 구분한다. */
export function sameStageHeldArtwork(a: Grip, b: Grip): boolean {
  return a === b || (a != null && b != null && a.propNodeId === b.propNodeId && a.hash === b.hash && a.side === b.side);
}

/** 원고에 저장된 양손 소품은 손잡이를 잡은 손과 보조 손을 모두 사용한다. */
export function freeStageActorHand(
  actor: Pick<StudioShared3dCharacterSource, "compatibility">,
  side: StudioShared3dHeldArtwork["side"],
): boolean {
  const props = actor.compatibility.appearanceProjection.handProps;
  const bone = side + "Hand";
  return props.status !== "unsupported" && (props.status !== "supported"
    || !props.props.some(prop => prop.bone === bone || prop.secondaryHand?.bone === bone));
}
