import { normalizedScale } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { isBgObjectTransformBlocked, type Bg3dMutableVec3, type Bg3dVec3 } from "./studio-bg3d-object-ops";
import { hasStudioBg3dSelectedAncestor } from "./studio-bg3d-template-instance";

type TransformFields = "id" | "parentId" | "locked" | "visible";
type GripModel = Pick<BgCustomModelInstance, TransformFields | "handGrip">;
interface GripScene {
  readonly primitives: readonly Pick<BgPrimitive, TransformFields>[];
  readonly customModels: readonly GripModel[];
}

/** 회전한 손 소품을 나중에도 분리할 수 있도록, 쥔 인물과 그 위의 도형·모델을 함께 살핀다. */
export function stageGripScaleRequired(scene: GripScene, selectedIds: ReadonlySet<string>): boolean {
  if (!selectedIds.size || !scene.customModels.some(item => item.handGrip && item.parentId)) return false;
  const nodes = new Map<string, GripModel>();
  for (const item of scene.primitives) nodes.set(item.id, item);
  for (const item of scene.customModels) nodes.set(item.id, item);
  // 소품이 잠겼거나 숨겨져도 부모 변환은 상속한다. 실제로 변형할 수 있는 조상만 선택 대상으로 센다.
  return scene.customModels.some(item => item.handGrip && hasStudioBg3dSelectedAncestor(
    item, selectedIds, id => nodes.get(id), parent => !isBgObjectTransformBlocked(parent),
  ));
}

export function isStageGripScaleValid(scale: Bg3dVec3) {
  // 정본에서 한 축만 잘라내면 다시 비균일해지므로 범위를 벗어난 조절은 통째로 거절한다.
  return normalizedScale(scale).every((value, axis) => value === scale[axis]);
}

function restoreScale(start: Bg3dVec3, previous: Bg3dVec3): Bg3dMutableVec3 {
  if (isStageGripScaleValid(previous)) return [...previous];
  return isStageGripScaleValid(start) ? [...start] : [1, 1, 1];
}

/** 기즈모는 매번 드래그 시작값에서 변한다. 다른 물체와 함께 선택해도 원래 세 축 비율을 지킨다. */
export function stageUniformGripScale(start: Bg3dVec3, raw: Bg3dVec3, previous: Bg3dVec3): Bg3dMutableVec3 {
  if (!isStageGripScaleValid(start) || !isStageGripScaleValid(raw)) return restoreScale(start, previous);
  // 면을 잡은 경우에는 시작값 대비 가장 많이 변한 축을 따른다. 줄인 축도 같은 기준으로 고른다.
  let driver: 0 | 1 | 2 = 0;
  let factor = raw[0] / start[0];
  for (const axis of [1, 2] as const) {
    const ratio = raw[axis] / start[axis];
    if (Math.abs(ratio - 1) > Math.abs(factor - 1)) {
      driver = axis;
      factor = ratio;
    }
  }
  if (factor === 1) return [...start];
  const next: Bg3dMutableVec3 = [...start];
  for (const axis of [0, 1, 2] as const) {
    next[axis] = start[axis] === start[driver] ? raw[driver] : start[axis] * factor;
  }
  return isStageGripScaleValid(next) ? next : restoreScale(start, previous);
}
