import type { RefObject } from "react";
import { Euler, Quaternion, type Camera } from "three";

import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { commitStageFormationOnHost } from "./studio-stage-formation";
import { createStageBodyClearance } from "./studio-stage-body-clearance";
import { resolveStageCameraSubjects } from "./studio-stage-dialogue-pair";
import { stageFloorStep, type StagePlanShift } from "./studio-stage-floor-axis";
import { seatedShift, stageFootHeight, stageSeatedCompanion } from "./studio-stage-floor-contact";
import { readStageFloorSurface, resolveStageFloorSurfaceTarget, stageSurfaceRise } from "./studio-stage-floor-surface";
import { readStagePlanAxes, readStagePlanObjects } from "./studio-stage-overhead-objects";

export interface StageFloorViewport {
  readonly target: HTMLElement;
  readonly track: RefObject<HTMLElement | null>;
  readonly onOpen?: () => void;
}

/** 화면에 실제로 선택된 인물만 옮긴다. 카메라의 기본 피사체는 선택을 대신할 수 없다. */
export function selectedFloorActor(h: Host) {
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  if (h.selectedPrimitive || h.captureInFlightRef?.current || ids?.size !== h.selectedIds?.size || (ids?.size ?? 0) > 1) return null;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  const actor = resolveStageCameraSubjects(h, undefined, undefined, models).actors.find(({ model, linked }) =>
    model ? ids?.has(model.id) && h.selectedIds?.has(model.id) && !model.parentId
      : !ids?.size && linked && linked.elementId === h.effectiveSelectedSharedCharacterElementId
        && linked.elementId === h.effectiveSelectedSharedCharacter?.elementId
        && linked.runtimeKey === h.effectiveSelectedSharedCharacter.runtimeKey
        && linked.placementHash === h.effectiveSelectedSharedCharacter.placementHash);
  if (!actor || actor.status !== "ready" || actor.locked || actor.previewOnly) return null;
  const { model, linked } = actor;
  const scope = JSON.stringify([h.cutWorkId, h.cutDocumentKey, h.sharedStageSessionScopeKey, actor.id, actor.key,
    actor.position, actor.yaw, actor.height, model?.rotation, model?.scale, linked?.runtimeKey, linked?.placementHash]);
  return { actor, scope };
}

function cameraValues(camera: Camera) {
  return [...camera.matrixWorldInverse.elements, ...camera.projectionMatrix.elements];
}

/** 모델의 원점이 골반이나 뒤꿈치에 있어도 평면도와 같은 두 발의 가운데를 기준으로 삼는다. */
export function readStageFloorFrame(h: Host, viewport: StageFloorViewport, scope: string) {
  const current = selectedFloorActor(h);
  const camera = h.captureRef?.current?.camera;
  const track = viewport.track.current;
  if (current?.scope !== scope || !camera || !track) return null;
  const { actor } = current;
  const [foot] = readStagePlanObjects(h, [{
    id: actor.model?.id ?? actor.id, linkedId: actor.linked?.elementId, name: actor.label,
  }]);
  if (!foot || foot.kind !== "character") return null;
  const group = actor.model && h.primitiveObjectsRef?.current.get(actor.model.id);
  // 원고가 먼저 이동하고 R3F가 다음 프레임을 그리기 전에는 이전 발점을 재사용하지 않는다.
  if (group && (group.position.toArray().some((v, i) => Math.abs(v - actor.position[i]) > 0.001)
    || actor.model?.scale?.some((v, i) => Math.abs(v - group.scale.getComponent(i)) > 0.0001)
    || actor.model?.rotation && group.quaternion.angleTo(new Quaternion().setFromEuler(new Euler(...actor.model.rotation))) > 0.0001)) return null;
  const y = stageFootHeight(h, actor, group);
  if (!Number.isFinite(y)) return null;
  const origin = [foot.x, y, foot.z] as const;
  const ground = readStageFloorSurface(h, origin);
  const body = group ?? (actor.linked && stageSubjectObject(h, actor));
  const companion = body ? stageSeatedCompanion(h, body) : null;
  const clearance = createStageBodyClearance(body, origin, ground);
  const rect = track.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return null;
  return { camera, track, rect, scope, origin, ground, companion, clearance, values: cameraValues(camera) };
}

/** 원고 인물과 장면 소품을 하나의 배치 이력으로 기록한다. 의자나 원고만 따로 옮기지 않는다. */
export function commitSeatedFloorShift(
  h: Host, expected: NonNullable<Host["effectiveSelectedSharedCharacter"]>, shift: StagePlanShift,
) {
  const current = selectedFloorActor(h);
  const actor = current?.actor;
  const source = actor?.linked;
  if (!actor || !source || !shift.seatId || source.runtimeKey !== expected.runtimeKey
    || source.elementId !== expected.elementId || source.placementHash !== expected.placementHash
    || !h.sharedCharacterCaptureElementIds?.includes(source.elementId) || h.includeSharedCharactersInCapture === false) return false;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  const stool = models?.find(item => item.id === shift.seatId);
  const root = stageSubjectObject(h, actor);
  const step = stageFloorStep(shift, 1);
  if (!models || !stool || !root || !step) return false;
  const companion = stageSeatedCompanion(h, root, models);
  if (!companion || companion === "blocked" || companion.id !== stool.id || !seatedShift(companion, shift)) return false;
  const move = ([x, y, z]: readonly [number, number, number]) =>
    [x + step.x, y + (step.y ?? 0), z + step.z] as const;
  return commitStageFormationOnHost(h, [
    { sourceType: "sharedCharacter", nodeId: source.elementId, position: move(source.stageTransform.position) },
    { sourceType: "customModel", nodeId: stool.id, position: move(stool.position ?? [0, 0, 0]) },
  ], models);
}

export type StageFloorFrame = NonNullable<ReturnType<typeof readStageFloorFrame>>;

/** 렌더러가 아주 작은 오차로 행렬을 다시 써도 같은 구도다. 실제로 이동했거나 화면이 바뀌면 놓기를 취소한다. */
export function sameStageFloorFrame(start: StageFloorFrame, end: StageFloorFrame | null) {
  return Boolean(end && start.camera === end.camera && start.track === end.track && start.scope === end.scope
    && start.rect.left === end.rect.left && start.rect.top === end.rect.top
    && start.rect.width === end.rect.width && start.rect.height === end.rect.height
    && start.ground?.key === end.ground?.key && start.companion !== "blocked" && end.companion !== "blocked"
    && start.companion?.id === end.companion?.id
    && start.origin.every((p, i) => Math.abs(p - end.origin[i]) < 0.001)
    && start.values.every((v, i) => Math.abs(v - end.values[i]) < 1e-7));
}

function withCompanion(frame: StageFloorFrame, shift: StagePlanShift, rise: number): StagePlanShift | "seat" | "body" | null {
  const move = seatedShift(frame.companion, rise ? { ...shift, rise } : shift);
  const { companion, ground } = frame;
  if (!move) return "seat";
  const step = stageFloorStep(move, 1);
  if (!step) return null;
  if (frame.clearance && !frame.clearance(step)) return "body";
  if (!ground || !companion || companion === "blocked") return move;
  const [x, , z] = companion.seat.center;
  const seatRise = stageSurfaceRise(ground, x + step.x, z + step.z);
  if (seatRise === null || Math.abs(ground.level + seatRise - companion.seat.floorY - rise) > 0.01) return "seat";
  return move;
}

/** 방향키로 한 칸 움직일 때도 포인터와 같은 지면과 의자 검사를 거친다. */
export function stageFloorArrow(h: Host, frame: StageFloorFrame, depth: boolean, sign: -1 | 1) {
  const axes = readStagePlanAxes(h);
  if (!axes) return null;
  const shift: StagePlanShift = { ...axes, kind: "plan", across: depth ? 0 : sign, depth: depth ? sign : 0 };
  const step = stageFloorStep(shift, 1);
  if (!step) return null;
  const rise = frame.ground ? stageSurfaceRise(frame.ground, frame.origin[0] + step.x, frame.origin[2] + step.z) : 0;
  return rise === null ? null : withCompanion(frame, shift, rise);
}

export function stageFloorPointer(frame: StageFloorFrame, surface: HTMLElement, x: number, y: number) {
  const { camera, rect, origin } = frame;
  const target = resolveStageFloorSurfaceTarget(camera, origin, (x - rect.left) / rect.width, (y - rect.top) / rect.height, frame.ground);
  if (!target) return null;
  const shift = target.shift && withCompanion(frame, target.shift, target.rise);
  if (typeof shift === "string") return shift;
  if (target.shift && !shift) return null;
  const overlay = surface.getBoundingClientRect();
  return { left: rect.left + target.u * rect.width - overlay.left, top: rect.top + target.v * rect.height - overlay.top, shift };
}
