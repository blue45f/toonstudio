import { Vector3 } from "three";

import { stageWorkshopActorForHash } from "./studio-stage-model-identity";

// 53관절 배역은 눈 본이 없다. 정면 UV에서 두 홍채 중심을 짚고 각각 ±2mm 범위의
// 표면 깊이 25개 중 중앙값을 썼다. 아래 값은 Head 원점에서 양쪽 눈 중앙까지의 모델 좌표 변위(mm)다.
const offsets = new Map<string, readonly [number, number, number]>([
  ["pottery-mentor", [-5.75, 111, 99]],
  ["gallery-runner", [4.25, 91, 98.38]],
  ["heroine-scribe", [-2.25, 55, 97.51]],
]);

export function stageWorkshopEyeOffset(hash: string | null | undefined) {
  const actor = stageWorkshopActorForHash(hash);
  const offset = actor && offsets.get(actor.id);
  return offset ? new Vector3(...offset).multiplyScalar(0.001) : undefined;
}
