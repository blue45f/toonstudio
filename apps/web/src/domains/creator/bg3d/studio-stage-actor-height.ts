import type { Object3D } from "three";

import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { stageSoleLift } from "./studio-bg3d-pose-grounding";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { stageModelSoleY } from "./studio-stage-floor-contact";
import { readStageVerticalExtent } from "./studio-stage-model-contact";

export type StageHeightPurpose = "display" | "resize" | "arrange";
const restHeights = new WeakMap<Object3D, number>();

/** 원본 또는 체형별 기준 골격에서 서 있을 때의 키를 한 번만 잰다. 화면의 포즈와 손 소품은 제외한다. */
export function stageStandingHeight(root: Object3D): number {
  const cached = restHeights.get(root);
  if (cached !== undefined) return cached;
  const bounds = measureStudioBg3dModelBounds(root);
  const height = bounds.max.y - bounds.min.y;
  if (Number.isFinite(height) && height > 0) restHeights.set(root, height);
  return height;
}

/** 발판 중심을 배우의 로컬 좌표로 되돌린다. 슬라이더가 렌더보다 앞서도 최신 배율만 적용한다. */
export function measureStageActorGeometry(group: Object3D, actor: StudioStageModel, purpose: StageHeightPurpose) {
  const extent = readStageVerticalExtent(group);
  const bounds = extent ? null : readStudioBg3dObjectWorldBounds(group, { visibleOnly: true });
  const foot = extent?.base ?? (bounds && group.position.clone().set(
    (bounds.min[0] + bounds.max[0]) / 2, bounds.min[1], (bounds.min[2] + bounds.max[2]) / 2,
  ));
  if (!foot || group.matrixWorld.determinant() === 0) return null;
  const visibleHeight = extent?.height ?? (bounds ? bounds.max[1] - foot.y : 0);
  const scale = actor.scale ?? group.scale.toArray();
  const height = visibleHeight * scale[1] / group.scale.y;
  if (!(height > 0) || !Number.isFinite(height)) return null;
  // 마주 보기에서는 선택 여부와 관계없이 두 복제본의 현재 밑창을 잰다. 키 표시에는 캐시를 쓴다.
  const lift = purpose === "display" ? 0 : stageSoleLift({ pose: actor.pose, scale });
  const jump = lift ? group.position.clone().set(0, 1, 0) : null;
  if (jump || purpose === "arrange") foot.y = stageModelSoleY(group, Boolean(jump)) ?? foot.y;
  if (jump) {
    if (group.parent) jump.setFromMatrixColumn(group.parent.matrixWorld.clone().invert(), 1);
    jump.multiplyScalar(lift / scale[1]);
  }
  const local = foot.applyMatrix4(group.matrixWorld.clone().invert());
  const rotation = actor.rotation ? group.rotation.clone().set(...actor.rotation) : group.rotation;
  const offset = ([x, y, z]: readonly [number, number, number]) => {
    const sole = local.clone().set(local.x * x, local.y * y, local.z * z).applyEuler(rotation);
    return jump ? sole.addScaledVector(jump, -y) : sole;
  };
  const base = group.position.clone();
  if (actor.position) base.set(...actor.position);
  base.add(offset(scale));
  return base.toArray().every(Number.isFinite) ? { height, base, scale, offset } : null;
}
