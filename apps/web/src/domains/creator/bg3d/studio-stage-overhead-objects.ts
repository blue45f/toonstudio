import { Vector3, type Object3D } from "three";

import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { readStudioBg3dCameraDutchRollDegrees } from "./studio-bg3d-camera-orientation";
import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { resolveStageCameraSubjects } from "./studio-stage-dialogue-pair";
import { stageScreenRight, stageTowardCamera } from "./studio-stage-floor-axis";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { readStageSeatPlan } from "./studio-stage-seat-support";
import type { StagePlanAnchor, StagePlanOption } from "./studio-stage-overhead-plan";

export function readStagePlanAxes(h: Host) {
  const view = h.viewportApiRef ? h.viewportApiRef.current?.readFramingState?.()?.view : h.sceneBaseDocument?.camera;
  if (!view?.position || !view.target) return null;
  const camera = { ...view, position: view.position, target: view.target };
  const axis = stageScreenRight(camera);
  if (!axis) return null;
  // 카메라가 정지해도 행렬을 갱신할 때 생기는 부동소수점 오차로 드래그를 취소하지 않는다.
  const levelRight = { x: Math.round(axis.x * 1e12) / 1e12, z: Math.round(axis.z * 1e12) / 1e12 };
  // 더치 앵글이 90°를 넘으면 좌우는 바뀌지만 카메라 쪽은 그대로다.
  const roll = Math.abs(readStudioBg3dCameraDutchRollDegrees(camera));
  if (Math.abs(roll - 90) < 0.01) return null;
  const right = roll > 90 ? { x: -levelRight.x || 0, z: -levelRight.z || 0 } : levelRight;
  return { right, toward: stageTowardCamera(levelRight) };
}

function betweenFeet(left?: Object3D | null, right?: Object3D | null) {
  return left && right ? left.getWorldPosition(new Vector3()).lerp(right.getWorldPosition(new Vector3()), 0.5) : null;
}

/** 앉은 사람은 좌판에서, 선 사람은 발목 사이에서 위치와 거리를 잰다. */
function worldPlacement(group: Object3D, actor: boolean) {
  group.updateWorldMatrix(true, false);
  const matrix = group.matrixWorld;
  const m = matrix.elements;
  const footprint = stageContactFootprint(group);
  const seat = actor && readStageSeatPlan(footprint?.root ?? group);
  if (seat) return seat;
  const feet = actor && footprint?.feet;
  const center = (feet && betweenFeet(feet.left.ankle, feet.right.ankle))
    || (footprint?.center.clone() ?? new Vector3()).applyMatrix4(matrix);
  const outline = !actor && footprint ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) =>
    new Vector3(x * footprint.width / 2, 0, z * footprint.depth / 2).add(footprint.center).applyMatrix4(matrix)) : undefined;
  const yaw = actor && Math.hypot(m[8], m[10]) > 1e-6 ? Math.atan2(m[8], m[10]) : undefined;
  return { x: center.x, z: center.z, yaw, outline };
}

/** 목록에서 허용한 항목만 쓴다. 원고 인물 ID와 로컬 모델 ID가 같아도 서로의 위치를 읽지 않는다. */
export function readStagePlanObjects(h: Host, nodes: readonly StagePlanOption[]): StagePlanAnchor[] {
  const identify = createStageModelResolver(h);
  const models = new Map(h.customModels?.map(model => [model.id, model]));
  const shapes = new Map(h.primitives?.map(node => [node.id, node]));
  const linked = resolveStageCameraSubjects(h, []).actors;
  const result: StagePlanAnchor[] = [];
  for (const option of nodes) {
    if (option.linkedId !== undefined) {
      const actor = linked.find(a => a.linked?.elementId === option.linkedId);
      if (!actor?.linked || actor.status !== "ready" || actor.previewOnly
        || h.sharedCharacterStatuses?.[actor.linked.runtimeKey] !== "ready") continue;
      const root = stageSubjectObject(h, actor);
      if (h.captureRef && !root) continue;
      const seat = root && readStageSeatPlan(stageContactFootprint(root)?.root ?? root);
      if (seat) {
        result.push({ ...option, kind: "character", ...seat });
        continue;
      }
      const rig = root && readStagePortraitRig(root);
      const feet = betweenFeet(rig?.getRawBoneNode("leftFoot"), rig?.getRawBoneNode("rightFoot"));
      result.push({ ...option, kind: "character", x: feet?.x ?? actor.position[0], z: feet?.z ?? actor.position[2], yaw: actor.yaw });
      continue;
    }
    const model = models.get(option.id);
    const node = model ?? shapes.get(option.id);
    if (!node || node.visible === false || h.effectivelyVisibleLayerIds?.has(node.id) === false) continue;
    if (model && (h.failedCloneIds?.has(model.id) || h.readyCloneIds?.has(model.id) === false)) continue;
    const group = h.primitiveObjectsRef?.current.get(node.id);
    if (!group && (node.parentId || h.primitiveObjectsRef || !node.position?.every(Number.isFinite))) continue;
    const kind = model ? identify(model).kind : "prop";
    if (group) {
      let parent: Object3D | null = group;
      while (parent?.visible) parent = parent.parent;
      if (parent) continue;
      result.push({ ...option, kind, ...worldPlacement(group, kind === "character") });
    } else if (node.position) {
      result.push({ ...option, kind, x: node.position[0], z: node.position[2], yaw: kind === "character" ? node.rotation?.[1] : undefined });
    }
  }
  return result;
}
