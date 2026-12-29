import { Matrix4, Vector3, type Object3D } from "three";

import { composeStudioBg3dDriverWorldMatrix } from "./studio-bg3d-multi-transform";
import type { StudioBg3dLiveSceneSnapshot } from "./studio-bg3d-scene-removal";
import { hasStudioBg3dSelectedAncestor } from "./studio-bg3d-template-instance";
import { calculateStudioBg3dThreeWorldDeltaTransform } from "./studio-bg3d-three-hierarchy";
import { stageFloorStep, type StageGroundAxis, type StagePlanShift } from "./studio-stage-floor-axis";
import { hasLockedStageGrip, stageModelTransformCurrent, stageSeatedTurnPosition, type FurnitureHost } from "./studio-stage-floor-contact";
import { stageHeldPropNudgeIssue, stageLiveSelectionIssue } from "./studio-stage-selection";

export type StageNudgeAxis = "x" | "z" | "turn" | StageGroundAxis | StagePlanShift;
type Entity = StudioBg3dLiveSceneSnapshot["primitives"][number] | StudioBg3dLiveSceneSnapshot["customModels"][number];
type Transform = Pick<Entity, "position" | "rotation">;

/** 선택 묶음의 중심을 기준으로 바닥에서 움직인다. 선택된 자손은 부모를 따라 한 번만 움직인다. */
export function planStudioBg3dSelectionNudge(
  live: StudioBg3dLiveSceneSnapshot,
  ids: ReadonlySet<string>,
  axis: StageNudgeAxis,
  direction: -1 | 1,
  objects?: ReadonlyMap<string, Object3D>,
  host?: FurnitureHost,
) {
  if (!ids.size || stageLiveSelectionIssue(live, ids) || stageHeldPropNudgeIssue(live.customModels, ids)
    || hasLockedStageGrip(live.customModels, ids) || (direction !== 1 && direction !== -1)) return null;
  const step = axis === "turn" ? null : stageFloorStep(axis, direction);
  if (axis !== "turn" && !step) return null;
  const entities = [...live.primitives, ...live.customModels];
  const byId = new Map(entities.map(entity => [entity.id, entity]));
  const roots = entities.filter(node => ids.has(node.id)
    && !hasStudioBg3dSelectedAncestor(node, ids, id => byId.get(id)));
  if (!roots.length) return null;
  const world = new Map<string, Matrix4>();
  const center = new Vector3();
  for (const root of roots) {
    // 긴 계층도 재귀 없이, 공유하는 부모의 월드 행렬은 한 번씩만 계산한다.
    const path: Entity[] = [];
    let cursor: Entity | undefined = root;
    while (cursor && !world.has(cursor.id)) {
      path.push(cursor);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    let matrix = cursor && world.get(cursor.id);
    for (const node of path.reverse()) {
      matrix = composeStudioBg3dDriverWorldMatrix(node, matrix);
      world.set(node.id, matrix);
    }
    if (!matrix) return null;
    center.add(new Vector3().setFromMatrixPosition(matrix));
  }
  center.divideScalar(roots.length);
  const yaw = direction * Math.PI / 12;
  const delta = step
    ? new Matrix4().makeTranslation(step.x, step.y ?? 0, step.z)
    : new Matrix4().makeTranslation(center.x, 0, center.z).multiply(new Matrix4().makeRotationY(yaw))
      .multiply(new Matrix4().makeTranslation(-center.x, 0, -center.z));
  const identity = new Matrix4();
  const updates = new Map<string, Transform>();
  for (const node of roots) {
    const matrix = world.get(node.id);
    if (!matrix) return null;
    const local = calculateStudioBg3dThreeWorldDeltaTransform({
      initialDriverWorldMatrix: identity, currentDriverWorldMatrix: delta, initialTargetWorldMatrix: matrix,
      targetParentWorldMatrix: node.parentId ? world.get(node.parentId) : null,
    });
    if (!local || local.position.some(value => Math.abs(value) > 10_000)
      || local.scale.some((value, i) => Math.abs(value - node.scale[i]) > 1e-6)) return null;

    // 서 있는 인물의 큰 회전도 X·Z축이 반 바퀴씩 뒤집힌 오일러 값으로 저장하지 않는다.
    let rotation = node.rotation;
    if (axis === "turn") {
      const angle = node.rotation[1] + yaw;
      rotation = !node.parentId && node.rotation[0] === 0 && node.rotation[2] === 0
        ? [0, Math.atan2(Math.sin(angle), Math.cos(angle)), 0] : local.rotation;
    }
    let position = local.position;
    if (axis === "turn" && roots.length === 1) {
      const body = !node.parentId && "modelId" in node && !node.rotation[0] && !node.rotation[2] ? objects?.get(node.id) : null;
      if (body && !stageModelTransformCurrent(node, body)) return null;
      const target = host && "modelId" in node ? { host, model: node, models: live.customModels } : undefined;
      const pivoted = stageSeatedTurnPosition(body, node.position, yaw, target);
      if (pivoted === null) return null;
      position = pivoted ?? node.position;
      if (position.some(value => !Number.isFinite(value) || Math.abs(value) > 10_000)) return null;
    }
    updates.set(node.id, { position, rotation });
  }
  const move = <T extends Entity>(node: T): T => {
    const update = updates.get(node.id);
    return update ? { ...node, ...update } : node;
  };
  return { primitives: live.primitives.map(move), customModels: live.customModels.map(move) };
}
