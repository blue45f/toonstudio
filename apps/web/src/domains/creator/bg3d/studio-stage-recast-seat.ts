import { Group, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { stageCafeSeatStatus, type StageCafeFixture } from "./studio-stage-cafe-seating";
import { findStageWebtoonSkin, measureStageSeatSupport, type StageSeatSupport } from "./studio-stage-seat-support";

type Stool = { readonly model: BgCustomModelInstance; readonly root: Object3D };

/** 캐시 원본의 정규화 배율을 유지하고 그 바깥에 원고의 변환을 한 번만 적용한다. */
function placed(model: BgCustomModelInstance, copy: Object3D) {
  if (model.parentId || model.animation || model.morph?.enabled || model.constraints?.enabled
    || !model.scale.every(value => Number.isFinite(value) && value > 0)
    || !model.rotation.every(Number.isFinite) || !model.position.every(Number.isFinite)) return null;
  const frame = new Group().add(copy);
  frame.position.set(...model.position);
  frame.rotation.set(...model.rotation);
  frame.scale.set(...model.scale);
  return frame;
}

function posedSeat(model: BgCustomModelInstance, root: Object3D): StageSeatSupport | "standing" | null {
  if (root.parent) return null;
  const copy = clone(root);
  const frame = placed(model, copy);
  const skin = findStageWebtoonSkin(copy);
  if (!frame || !skin) return null;
  const controller = createStudioBg3dThreePoseController(copy);
  const keys = new Set(controller.joints.map(joint => joint.key));
  if (model.pose?.joints.some(turn => !keys.has(turn.jointKey))) return null;
  controller.applyFromRestPose(model.pose);
  frame.updateMatrixWorld(true);
  // 포즈 ID는 저장되지 않는다. 한쪽이라도 허벅지가 아래로 서 있으면 좌판·발 정점 검사를 생략한다.
  for (const { hip, knee } of [skin.left, skin.right]) {
    const thigh = new Vector3().setFromMatrixPosition(knee.matrixWorld)
      .sub(new Vector3().setFromMatrixPosition(hip.matrixWorld));
    if (!(thigh.lengthSq() > 1e-12)) return null;
    if (thigh.y < -0.4 * thigh.length()) return "standing";
  }
  return measureStageSeatSupport(copy);
}

function fixture({ model, root }: Stool): StageCafeFixture | null {
  // 기울어진 의자는 경계의 최고점이 좌판이 아니다. 부모 좌표도 이 시점에는 알 수 없다.
  if (root.parent || model.rotation[0] !== 0 || model.rotation[2] !== 0) return null;
  const frame = placed(model, root.clone());
  const bounds = frame && readStudioBg3dObjectWorldBounds(frame, { visibleOnly: true });
  if (!bounds) return null;
  const { min, max } = bounds;
  if (min.some((value, axis) => value >= max[axis])) return null;
  return {
    kind: "linden-stool", heightMeters: max[1] - min[1],
    position: [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2],
  };
}

/** 이미 앉은 의자를 유지한다. 옆 의자가 새 자세에 맞더라도 원래 좌석을 대신할 수 없다. */
export function fitsStageRecastSeat(
  actor: BgCustomModelInstance, next: BgCustomModelInstance, from: Object3D, to: Object3D,
  stools: readonly Stool[],
): boolean {
  if (!stools.some(({ model }) => model.visible !== false) || !actor.pose?.enabled || actor.pose.weight === 0) return true;
  try {
    const before = posedSeat(actor, from);
    if (before === "standing") return true;
    if (!before) return false;
    const after = posedSeat(next, to);
    if (!after || after === "standing") return false;
    for (const stool of stools) {
      if (stool.model.visible === false) continue;
      const chair = fixture(stool);
      if (!chair) return false;
      const status = stageCafeSeatStatus(after, chair);
      if (status === "occupied") return false;
      if (status !== "present" && stageCafeSeatStatus(before, chair) === "present") return false;
      // 바닥 높이와 의자 키의 오차가 같은 방향으로 더해져도 좌판에서 2cm 이상 떨어지면 안 된다.
      if (status === "present" && Math.abs(after.center[1] - chair.position[1] - chair.heightMeters) >= 0.02) return false;
    }
    return true;
  } catch {
    // 스킨이나 경계를 읽지 못했을 때는 원래 배역과 가구를 그대로 둔다.
    return false;
  }
}
