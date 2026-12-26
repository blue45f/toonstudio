import { Vector3, type PerspectiveCamera } from "three";
import type { StudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import type { StageGroundAxis } from "./studio-stage-floor-axis";
import { illustrated } from "./studio-stage-illustrated-models";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";

interface SoloShot {
  readonly entry: StudioStageActorCatalogEntry;
  readonly position: readonly [number, number, number];
  readonly right: StageGroundAxis;
  readonly toward: StageGroundAxis;
  readonly camera: PerspectiveCamera;
  readonly frame: StudioBg3dCaptureFrame;
  readonly objects: readonly { across: number; half: number; front: number }[];
  readonly propsInFrame: readonly { left: number; right: number }[];
}

// 화면 좌우로 20° 튼 짝다리의 양쪽 배포 모델을 실측했다. 신발·팔꿈치·머리는
// 서로 다른 높이에서 돌출되므로 몸 전체를 가장 긴 발끝까지 늘려 잡지 않는다.
export const STAGE_SOLO_BOUNDS = [
  { bottom: 0, top: 0.21, left: -0.44, right: 0.29, back: -0.18, front: 0.33 },
  { bottom: 0.21, top: 0.78, left: -0.45, right: 0.37, back: -0.28, front: 0.31 },
  { bottom: 0.78, top: 1.01, left: -0.35, right: 0.26, back: -0.23, front: 0.21 },
] as const;

/** 새 배역의 발점은 고정하고 카메라의 수평축을 기준으로 화면 안쪽에 어깨를 연다. */
export function planStageSoloActing({ entry, position, right, toward, camera, frame, objects, propsInFrame }: SoloShot) {
  const actor = stageWebtoonActorForHash("sha256:" + entry.sha256);
  const height = entry.defaultHeightMeters;
  // 화윤은 두 밑창의 높이 차가 2cm를 넘고, 다혜의 치맛단은 발끝보다 5cm 더 나온다.
  if (!actor || actor === "hwayun" || actor === "dahye" || entry.id !== "webtoon-" + actor || entry.kind !== "rigged-character"
    || !height || height !== illustrated[actor].height || position[1] !== 0 || camera.up.y < 0.9999) return;
  const [x, , z] = position;
  const across = x * right.x + z * right.z;
  const depth = x * toward.x + z * toward.z;
  const offset = across - camera.position.x * right.x - camera.position.z * right.z;
  const distance = camera.position.x * toward.x + camera.position.z * toward.z - depth;
  // 이미 많이 비스듬하거나 위아래로 급하게 내려다보는 구도에서는 정면을 지킨다.
  if (!(distance > 0) || Math.abs(offset) > distance * 0.25 || Math.abs(camera.position.y - height / 2) > distance) return;
  const point = new Vector3(x, height / 2, z).project(camera);
  if (point.x * offset < -0.001) return;
  const angle = (point.x > 0.001 ? -1 : 1) * Math.PI / 9;
  for (const part of STAGE_SOLO_BOUNDS) {
    if (objects.some(item => item.front > depth + part.back - 0.01
      && item.across + item.half > across + part.left - 0.01
      && item.across - item.half < across + part.right + 0.01)) return;
    let lo = Infinity, hi = -Infinity;
    for (const side of [part.left, part.right]) for (const reach of [part.back, part.front]) {
      for (const level of [part.bottom, part.top]) {
        point.set(x + right.x * side + toward.x * reach, height * level, z + right.z * side + toward.z * reach).project(camera);
        if (!(Math.abs(point.z) < 1 && Math.abs(point.x) * frame.scaleX <= 0.98
          && Math.abs(point.y) * frame.scaleY <= 0.98)) return;
        lo = Math.min(lo, point.x);
        hi = Math.max(hi, point.x);
      }
    }
    if (propsInFrame.some(prop => prop.left < hi && prop.right > lo)) return;
  }
  return { position, rotationYRadians: Math.atan2(toward.x, toward.z) + angle, poseId: "contrapposto-idle" } as const;
}
