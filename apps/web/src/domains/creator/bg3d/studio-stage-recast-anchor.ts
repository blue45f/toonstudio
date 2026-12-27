import { Euler, Quaternion, Vector3, type Object3D } from "three";

import type { DrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { MAX_WORLD_COORDINATE, normalizedRotation } from "../contracts/studio-bg3d-scene-document-primitives";
import { collectStudioBg3dThreeMorphTargets } from "./studio-background-3d-rig";
import { splitStudioBg3dInstanceNameStem } from "./studio-bg3d-instance-naming";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { copyStudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import { groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { transferStageActorPose } from "./studio-stage-actor-pose-transfer";
import { resolveStageFaceSupport } from "./studio-stage-character-controls";
import { transferDrawingPose } from "./studio-stage-drawing-pose";
import { isStageFaceLayer } from "./studio-stage-face-binding";
import { stageFaceMeasurements } from "./studio-stage-face-measurements";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";

type Model = BgCustomModelInstance;
type Placement = ReturnType<typeof measureStudioBg3dPlacementAsset>;

function recastName(actor: Model, incoming: Model, stems: readonly string[], toName: string) {
  const name = actor.name?.trim();
  if (name) {
    // 가져오기에서 붙이는 '시안 3'만 자동 이름이다. '시안 03'과 같은 별칭은 그대로 둔다.
    const { suffix } = splitStudioBg3dInstanceNameStem(name);
    if (suffix === null || !stems.some(stem => name === stem + " " + suffix)) return actor.name;
  }
  // 이미 장면의 다른 이름들과 대조해 배정한 순번을 쓴다.
  return incoming.name?.trim() || toName;
}

/** XZ는 처음 배치할 때의 바닥 중앙, Y는 현재 포즈에서 가장 낮은 밑창이다. */
function floorOffset(model: Model, root: Object3D, placement: Placement, source = false) {
  const skin = findStageWebtoonSkin(root);
  if (!skin || (skin.body.skeleton.bones.length !== 65 && !(source && skin.body.name === "TS_Body"))) return null;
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

function validPlacement(actor: Model, incoming: Model, from: Object3D, to: Object3D) {
  return !from.parent && !to.parent && incoming.modelId.trim() && !actor.parentId && !actor.linkedSourceId && !actor.locked
    && !actor.animation && !actor.constraints && !actor.handGrip
    && actor.position.every(validCoordinate) && actor.rotation.every(Number.isFinite);
}

/** 인형과 장면의 얼굴 편집기가 공통으로 지원하는 프리셋만 원고에 남긴다. */
function drawingFace(expression: DrawingFigure["expression"], to: Object3D, hash: string): Model["morph"] | null {
  if (!expression || expression === "calm" || expression === "surprise"
    || (expression === "angry" && !stageFaceMeasurements(hash)?.hasBrows)) return;
  const id = { smile: "joy", sad: "sorrow", angry: "angry" }[expression];
  const support = resolveStageFaceSupport(collectStudioBg3dThreeMorphTargets(to), hash);
  const preset = support.presets.find(item => item.preset.id === id);
  if (!preset?.weights.length) return null;
  const targets = preset.weights.map(({ key, weight }) => ({ targetKey: key, weightOffset: weight }));
  const morph = { enabled: true, weight: 1, targets };
  return isStageFaceLayer(to, morph) ? morph : null;
}

/** 인형의 방향은 정점에 이미 들어 있으므로 장면에서 추가로 돌린 각도 뒤에 합성한다. */
function drawingRotation([x, y, z]: Model["rotation"], yaw: number): Model["rotation"] {
  if (!z) return [x, normalizedRotation([0, y + yaw, 0])[1], 0];
  const combined = new Quaternion().setFromEuler(new Euler(x, y, z))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw));
  const rotation = new Euler().setFromQuaternion(combined);
  return [rotation.x, rotation.y, rotation.z];
}

/** 정적 인형은 숙이거나 한 팔을 들어도 파일 경계 대신 저장한 신장과 회전 중심을 기준으로 입힌다. */
export function dressStageDrawing(
  actor: Model, incoming: Model, from: Object3D, to: Object3D, drawing: DrawingFigure, hash: string, toName: string,
): Model | null {
  if (!validPlacement(actor, incoming, from, to) || actor.pose || actor.morph || actor.visible === false
    || from.position.lengthSq() !== 0 || Math.abs(from.quaternion.w) !== 1
    || !(from.scale.y > 0) || from.scale.x !== from.scale.y || from.scale.z !== from.scale.y) return null;
  try {
    const pose = transferDrawingPose(drawing, to);
    if (!pose?.enabled || pose.weight !== 1 || !pose.joints.length) return null;
    const morph = drawingFace(drawing.expression, to, hash);
    if (morph === null) return null;
    const after = measureStudioBg3dPlacementAsset(to);
    // 인형 GLB의 미터 좌표에 캐시의 자동 맞춤 배율과 사용자가 편집한 세 축의 배율을 한 번씩만 적용한다.
    const sourceScale = new Vector3(...actor.scale).multiply(from.scale);
    const scale = copyStudioBg3dMetricInstanceScale(sourceScale.clone().multiplyScalar(drawing.heightM / after.size[1]).toArray());
    const stems = drawing.id === "lead" ? ["포즈 인형", "Posed figure"] : ["상대 인형", "Posed partner"];
    const next: Model = {
      ...actor, modelId: incoming.modelId, name: recastName(actor, incoming, stems, toName),
      pose, ...(morph && { morph }), scale, rotation: drawingRotation(actor.rotation, drawing.yawRad),
    };
    const target = floorOffset(next, to, after);
    if (!target) return null;
    const floor = new Vector3(...drawing.floor).multiply(sourceScale).applyEuler(new Euler(...actor.rotation));
    const position = new Vector3(...actor.position).add(floor).sub(target).toArray();
    return position.every(validCoordinate) ? { ...next, position } : null;
  } catch {
    // 첨부나 골격을 해석하지 못하면 새 인스턴스를 만들지 않고 기존 원고를 그대로 둔다.
    return null;
  }
}

/** 같은 번호의 외부 모프는 전혀 다른 부위일 수 있다. 복제 전 두 원본의 공통 얼굴 키만 받는다. */
export function canRecastStageFace(morph: Model["morph"], from: Object3D, to: Object3D) {
  return morph === undefined || (isStageFaceLayer(from, morph) && isStageFaceLayer(to, morph));
}

/** 양손 소품을 잠시 뗀 배역을 같은 자리에 교체한다. 검증한 두 모델의 캐시 원본만 받는다. */
export function recastStageActor(
  actor: Model, incoming: Model, from: Object3D, to: Object3D, fromName: string, toName: string,
): Model | null {
  if (!validPlacement(actor, incoming, from, to)) return null;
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
      ...actor, modelId: incoming.modelId, name: recastName(actor, incoming, [fromName], toName),
      pose, scale, rotation: [...actor.rotation],
    };
    const previousOffset = floorOffset(actor, from, before, true), nextOffset = floorOffset(next, to, after);
    if (!previousOffset || !nextOffset) return null;
    const position = new Vector3(...actor.position).add(previousOffset.sub(nextOffset)).toArray();
    if (!position.every(validCoordinate)) return null;
    return { ...next, position };
  } catch {
    // 치수가 없거나 원고의 허용 배율을 넘으면 원본 배역과 부착물을 함께 유지한다.
    return null;
  }
}
