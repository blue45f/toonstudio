import { Euler, Vector3, type Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { MAX_WORLD_COORDINATE } from "../contracts/studio-bg3d-scene-document-primitives";
import { splitStudioBg3dInstanceNameStem } from "./studio-bg3d-instance-naming";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { copyStudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import { groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { transferStageActorPose } from "./studio-stage-actor-pose-transfer";
import { isStageFaceLayer } from "./studio-stage-face-binding";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";

type Model = BgCustomModelInstance;
type Placement = ReturnType<typeof measureStudioBg3dPlacementAsset>;

function recastName(actor: Model, incoming: Model, fromName: string, toName: string) {
  const name = actor.name?.trim();
  if (name) {
    // 가져오기에서 붙이는 '시안 3'만 자동 이름이다. '시안 03'과 같은 별칭은 그대로 둔다.
    const { suffix } = splitStudioBg3dInstanceNameStem(name);
    if (suffix === null || name !== fromName + " " + suffix) return actor.name;
  }
  // 이미 장면의 다른 이름들과 대조해 배정한 순번을 쓴다.
  return incoming.name?.trim() || toName;
}

/** XZ는 처음 배치할 때의 바닥 중앙, Y는 현재 포즈에서 가장 낮은 밑창이다. */
function floorOffset(model: Model, root: Object3D, placement: Placement) {
  const skin = findStageWebtoonSkin(root);
  if (!skin || skin.body.skeleton.bones.length !== 65) return null;
  const offset = new Vector3(...placement.localInsertionPoint)
    .multiply(new Vector3(...model.scale)).applyEuler(new Euler(...model.rotation));
  // 현재 자세에서 정면 기본 자세로 돌아갈 때의 접지 보정량은 두 자세의 밑창 높이 차이다.
  // 공유 원본은 기본 자세이므로 인물마다 실제 뼈를 움직이거나 지오메트리를 복제할 필요가 없다.
  const flat = groundBgCustomModelPose(model, {
    ...model, position: [0, 0, 0], rotation: [0, 0, 0], pose: undefined,
  }, root);
  offset.y = measureStageWebtoonSoleY(skin) * model.scale[1] + flat.position[1];
  return offset;
}

const validCoordinate = (value: number) => Number.isFinite(value) && Math.abs(value) <= MAX_WORLD_COORDINATE;

/** 같은 번호의 외부 모프는 전혀 다른 부위일 수 있다. 복제 전 두 원본의 공통 얼굴 키만 받는다. */
export function canRecastStageFace(morph: Model["morph"], from: Object3D, to: Object3D) {
  return morph === undefined || (isStageFaceLayer(from, morph) && isStageFaceLayer(to, morph));
}

/** 양손 소품을 잠시 뗀 배역을 같은 자리에 교체한다. 검증한 두 모델의 캐시 원본만 받는다. */
export function recastStageActor(
  actor: Model, incoming: Model, from: Object3D, to: Object3D, fromName: string, toName: string,
): Model | null {
  if (from.parent || to.parent || !incoming.modelId.trim() || actor.parentId || actor.linkedSourceId || actor.locked
    || actor.animation || actor.constraints || actor.handGrip
    || !actor.position.every(validCoordinate) || !actor.rotation.every(Number.isFinite)) return null;
  try {
    if (!canRecastStageFace(actor.morph, from, to)) return null;
    const pose = transferStageActorPose(actor.pose, from, to);
    if (pose === null) return null;
    const before = measureStudioBg3dPlacementAsset(from);
    const after = measureStudioBg3dPlacementAsset(to);
    // 손을 들거나 앉아도 기본 키는 변하지 않는다. 직접 조절한 세 축의 비율도 함께 보존한다.
    const ratio = before.size[1] / after.size[1];
    const scale = copyStudioBg3dMetricInstanceScale(actor.scale.map(axis => axis * ratio));
    const next: Model = {
      ...actor, modelId: incoming.modelId, name: recastName(actor, incoming, fromName, toName),
      pose, scale, rotation: [...actor.rotation],
    };
    const previousOffset = floorOffset(actor, from, before), nextOffset = floorOffset(next, to, after);
    if (!previousOffset || !nextOffset) return null;
    const position = new Vector3(...actor.position).add(previousOffset.sub(nextOffset)).toArray();
    if (!position.every(validCoordinate)) return null;
    return { ...next, position };
  } catch {
    // 치수가 없거나 원고의 허용 배율을 넘으면 원본 배역과 부착물을 함께 유지한다.
    return null;
  }
}
