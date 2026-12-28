import type { RefObject } from "react";
import type { Camera } from "three";

import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { commitStageFormationOnHost } from "./studio-stage-formation";
import { createStageBodyClearance } from "./studio-stage-body-clearance";
import { resolveStageCameraSubjects } from "./studio-stage-dialogue-pair";
import { stageFloorStep, type StagePlanShift } from "./studio-stage-floor-axis";
import { seatedShift, stageActorTransformCurrent, stageFloorActorSelection, stageFootHeight, stageSeatedCompanion } from "./studio-stage-floor-contact";
import { readStageFloorSurface, readStageSoleOffsets, resolveStageFloorSurfaceTarget, stageSurfaceRise } from "./studio-stage-floor-surface";
import { readStagePlanAxes, readStagePlanObjects } from "./studio-stage-overhead-objects";
import { stageHeldPropNudgeIssue, stageSelectionIssue } from "./studio-stage-selection";

export interface StageFloorViewport {
  readonly target: HTMLElement;
  readonly track: RefObject<HTMLElement | null>;
  readonly onOpen?: () => void;
}

function liveModels(h: Host) {
  return h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
}

/** 화면에 실제로 선택된 인물만 옮긴다. 카메라의 기본 피사체는 선택을 대신할 수 없다. */
function floorSubject(h: Host, models: ReturnType<typeof liveModels>) {
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  if (h.captureInFlightRef?.current || ids?.size !== h.selectedIds?.size
    || (ids && [...ids].some(id => !h.selectedIds?.has(id)))) return null;
  const selection = stageFloorActorSelection(h, models, ids);
  if (ids?.size) {
    if (selection?.blocked || stageSelectionIssue([...(models ?? []), ...(h.primitives ?? [])], ids, h.effectivelyVisibleLayerIds)
      || stageHeldPropNudgeIssue(models, ids)) return null;
    // 버튼을 그린 뒤 소품이 분리되면 이전 입력을 일반 다중 이동으로 바꾸지 않는다.
    if (ids.size > 1 && models !== h.customModels
      && selection?.gripKey !== stageFloorActorSelection(h, h.customModels, ids)?.gripKey) return null;
    if (!selection) return "manual" as const;
  }
  if (h.selectedPrimitive) return null;
  const actor = resolveStageCameraSubjects(h, undefined, undefined, models).actors.find(({ model, linked }) =>
    model ? model.id === selection?.actor.id
      : !ids?.size && linked && linked.elementId === h.effectiveSelectedSharedCharacterElementId
        && linked.elementId === h.effectiveSelectedSharedCharacter?.elementId
        && linked.runtimeKey === h.effectiveSelectedSharedCharacter.runtimeKey
        && linked.placementHash === h.effectiveSelectedSharedCharacter.placementHash);
  if (!actor || actor.status !== "ready" || actor.locked || actor.previewOnly) return null;
  const { model, linked } = actor;
  const scope = JSON.stringify([h.cutWorkId, h.cutDocumentKey, h.sharedStageSessionScopeKey, actor.id, actor.key,
    actor.position, actor.yaw, actor.height, model?.modelId, model?.rotation, model?.scale, linked?.runtimeKey, linked?.placementHash,
    selection?.gripKey]);
  return { actor, scope };
}

export function selectedFloorActor(h: Host) {
  const subject = floorSubject(h, liveModels(h));
  return subject === "manual" ? null : subject;
}

function cameraValues(camera: Camera) {
  return [...camera.matrixWorldInverse.elements, ...camera.projectionMatrix.elements];
}

/** 선택한 인물의 두 발과 장소를 한 번만 읽는다. 독립된 소품·여러 인물은 기존 수동 이동을 쓰되
 *  인물이나 문서가 아직 준비되지 않았으면 수동 이동으로 우회하지 않는다. */
export function readStageFloorContext(h: Host, scope?: string) {
  if (!h.open || h.frozenCut || h.physicsInteractionLocked || h.immersiveSceneActive || h.isTransforming
    || h.isCapturing || h.captureInFlightRef?.current || h.isBatchRenderingShots || h.isRestoringScene || h.placementActive) return null;
  const models = liveModels(h);
  const current = floorSubject(h, models);
  if (current === "manual") return scope === undefined ? "manual" as const : null;
  if (!current || (scope !== undefined && scope !== current.scope)) return null;
  const { actor } = current;
  if (actor.linked && (h.sharedStageUpdateBlockedReason || h.includeSharedCharactersInCapture === false
    || !h.sharedCharacterCaptureElementIds?.includes(actor.linked.elementId))) return null;
  const [foot] = readStagePlanObjects(h, [{
    id: actor.model?.id ?? actor.id, linkedId: actor.linked?.elementId, name: actor.label,
  }]);
  if (!foot || foot.kind !== "character" || !Number.isFinite(foot.x) || !Number.isFinite(foot.z)) return null;
  const group = actor.model && h.primitiveObjectsRef?.current.get(actor.model.id);
  const body = group ?? (actor.linked && stageSubjectObject(h, actor));
  if (!stageActorTransformCurrent(actor, body, h)) return null;
  const y = stageFootHeight(h, actor, group);
  if (!Number.isFinite(y)) return null;
  const origin = [foot.x, y, foot.z] as const;
  const ground = readStageFloorSurface(h, origin);
  const soles = ground && body ? readStageSoleOffsets(body, origin) : [];
  const companion = body ? stageSeatedCompanion(h, body, models) : null;
  const clearance = createStageBodyClearance(body, origin, ground);
  return { scope: current.scope, bodyId: body?.uuid, origin, ground, soles, companion, clearance };
}

export type StageFloorContext = Exclude<ReturnType<typeof readStageFloorContext>, "manual" | null>;

/** 놓기 직전에 같은 장면·밑창·지면·좌판인지 확인한다. */
export function sameStageFloorContext(start: StageFloorContext, end: ReturnType<typeof readStageFloorContext>) {
  return Boolean(end && end !== "manual" && start.scope === end.scope && start.bodyId === end.bodyId
    && start.ground?.key === end.ground?.key && start.companion !== "blocked" && end.companion !== "blocked"
    && start.companion?.key === end.companion?.key
    && start.soles.length === end.soles.length
    && start.soles.every((p, i) => Math.hypot(p.x - end.soles[i].x, p.z - end.soles[i].z) < 0.001)
    && start.origin.every((p, i) => Math.abs(p - end.origin[i]) < 0.001));
}

/** 촬영 화면에서만 카메라와 입력 영역이 필요하다. */
export function readStageFloorFrame(h: Host, viewport: StageFloorViewport, scope: string) {
  const camera = h.captureRef?.current?.camera;
  const track = viewport.track.current;
  if (!camera || !track) return null;
  const rect = track.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return null;
  const context = readStageFloorContext(h, scope);
  if (!context || context === "manual") return null;
  return { ...context, camera, track, rect, values: cameraValues(camera) };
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
  const models = liveModels(h);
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
  return Boolean(end && sameStageFloorContext(start, end) && start.camera === end.camera && start.track === end.track
    && start.rect.left === end.rect.left && start.rect.top === end.rect.top
    && start.rect.width === end.rect.width && start.rect.height === end.rect.height
    && start.values.every((v, i) => Math.abs(v - end.values[i]) < 1e-7));
}

function withCompanion(frame: StageFloorContext, shift: StagePlanShift, rise: number): StagePlanShift | "seat" | "body" | null {
  const move = seatedShift(frame.companion, rise ? { ...shift, rise } : shift);
  const { companion, ground } = frame;
  if (!move) return "seat";
  const step = stageFloorStep(move, 1);
  if (!step) return null;
  if (frame.clearance && !frame.clearance(step)) return "body";
  if (!ground || !companion || companion === "blocked") return move;
  const [x, y, z] = companion.fixture.position;
  const seatRise = stageSurfaceRise(ground, x + step.x, z + step.z, companion.fixture.feet);
  if (seatRise === null || Math.abs(ground.level + seatRise - y - rise) > 0.01) return "seat";
  return move;
}

/** 방향키·평면도·월드 축은 부호 있는 같은 칸 수를 쓴다. 높이와 의자는 현재 접촉에서만 정한다. */
export function resolveStageFloorShift(context: StageFloorContext, shift: StagePlanShift) {
  if (shift.rise !== undefined || shift.seatId !== undefined) return null;
  const step = stageFloorStep(shift, 1);
  if (!step) return null;
  const { ground, origin } = context;
  const rise = ground ? stageSurfaceRise(ground, origin[0] + step.x, origin[2] + step.z, context.soles) : 0;
  return rise === null ? null : withCompanion(context, shift, rise);
}

export function stageFloorArrow(h: Host, context: StageFloorContext, depth: boolean, sign: -1 | 1) {
  const axes = readStagePlanAxes(h);
  return axes && resolveStageFloorShift(context, { ...axes, kind: "plan", across: depth ? 0 : sign, depth: depth ? sign : 0 });
}

export function stageFloorPointer(frame: StageFloorFrame, surface: HTMLElement, x: number, y: number) {
  const { camera, rect, origin } = frame;
  const target = resolveStageFloorSurfaceTarget(
    camera, origin, (x - rect.left) / rect.width, (y - rect.top) / rect.height, frame.ground, frame.soles,
  );
  if (!target) return null;
  const shift = target.shift && withCompanion(frame, target.shift, target.rise);
  if (typeof shift === "string") return shift;
  if (target.shift && !shift) return null;
  const overlay = surface.getBoundingClientRect();
  return { left: rect.left + target.u * rect.width - overlay.left, top: rect.top + target.v * rect.height - overlay.top, shift };
}
