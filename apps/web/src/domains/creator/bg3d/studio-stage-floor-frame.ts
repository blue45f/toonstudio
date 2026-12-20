import type { RefObject } from "react";
import type { Camera } from "three";

import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { resolveStageCameraSubjects } from "./studio-stage-dialogue-pair";
import { resolveStageFloorTarget } from "./studio-stage-floor-target";
import { readStageVerticalExtent } from "./studio-stage-model-contact";
import { readStagePlanObjects } from "./studio-stage-overhead-objects";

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
  const y = (group ? readStageVerticalExtent(group)?.base.y : undefined) ?? actor.position[1];
  const rect = track.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return null;
  return { camera, track, rect, scope, origin: [foot.x, y, foot.z] as const, values: cameraValues(camera) };
}

export type StageFloorFrame = NonNullable<ReturnType<typeof readStageFloorFrame>>;

/** 렌더러가 아주 작은 오차로 행렬을 다시 써도 같은 구도다. 실제로 이동했거나 화면이 바뀌면 놓기를 취소한다. */
export function sameStageFloorFrame(start: StageFloorFrame, end: StageFloorFrame | null) {
  return Boolean(end && start.camera === end.camera && start.track === end.track && start.scope === end.scope
    && start.rect.left === end.rect.left && start.rect.top === end.rect.top
    && start.rect.width === end.rect.width && start.rect.height === end.rect.height
    && start.origin.every((p, i) => Math.abs(p - end.origin[i]) < 0.001)
    && start.values.every((v, i) => Math.abs(v - end.values[i]) < 1e-7));
}

export function stageFloorPointer(frame: StageFloorFrame, surface: HTMLElement, x: number, y: number) {
  const { camera, rect, origin } = frame;
  const target = resolveStageFloorTarget(camera, origin, (x - rect.left) / rect.width, (y - rect.top) / rect.height);
  if (!target) return null;
  const overlay = surface.getBoundingClientRect();
  return { left: rect.left + target.u * rect.width - overlay.left, top: rect.top + target.v * rect.height - overlay.top, shift: target.shift };
}
