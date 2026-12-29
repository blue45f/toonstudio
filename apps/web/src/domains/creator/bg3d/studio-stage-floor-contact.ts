import { Euler, Quaternion, type Object3D } from "three";

import type { StageCameraHost } from "./studio-bg3d-camera-composition";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { stageSoleLift } from "./studio-bg3d-pose-grounding";
import { measureStageBackrestSeat, stageBackrestSeatId, stageBackrestSupportsBody } from "./studio-stage-backrest-seat";
import { blockedStageSeatMove, stageCafeSeatStatus, shiftStageSeat } from "./studio-stage-cafe-seating";
import type { StageDialogueActor, StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StageNudgeAxis } from "./studio-bg3d-selection-nudge";
import { stageFloorStep, type StagePlanShift } from "./studio-stage-floor-axis";
import { readStageInstanceBounds } from "./studio-stage-instanced-framing";
import { readStageVerticalExtent, stageContactFootprint } from "./studio-stage-model-contact";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { createStageSeatMoveCheck } from "./studio-stage-seat-obstacles";
import { findStageContactSkin, measureStageSeatSupport, measureStageWebtoonSoleY, type StageSeatSupport } from "./studio-stage-seat-support";
import { measureStageCafeFixture, stageCafeFixtureKind, stageSeatIsLevel, type StageCafeFixture } from "./studio-stage-seat-fixtures";
import { isStageSupportModel, stageSupportRooms } from "./studio-stage-support-surface";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export type FurnitureHost = Pick<StageCameraHost, "customModels" | "primitiveObjectsRef" | "modelLibrary"
  | "genericModelClassifications" | "attachmentByStorageModelIdRef" | "readyCloneIds" | "failedCloneIds">
  & { readonly effectivelyVisibleLayerIds?: ReadonlySet<string> };
type Fixture = StageCafeFixture & { readonly id: string; readonly fixed: boolean; readonly batchId?: string };

function fixtureSurface(h: FurnitureHost, model: StudioStageModel) {
  const node = h.primitiveObjectsRef?.current.get(model.id);
  if (node) return { root: node, batchId: undefined };
  // 임시 측정용 그룹은 매번 새로 만들므로 동행 판정에는 실제 화면의 묶음 ID만 남긴다.
  const instance = readStageInstanceBounds(h.primitiveObjectsRef, model);
  return { root: instance?.contactSurface(), batchId: instance?.batchId };
}

type Companion = {
  readonly key: string;
  readonly id: string;
  readonly seat: StageSeatSupport;
  readonly fixture: Fixture;
  readonly others: readonly Fixture[];
  readonly blocksMove: ReturnType<typeof createStageSeatMoveCheck>;
} | "blocked" | null;

/** 원점이 모델마다 달라 보관함 해시와 실제 화면에 놓인 가구의 경계를 함께 확인한다. */
export function readStageCafeFurniture(h: FurnitureHost, models = h.customModels, mode: "place" | "move" | "backrest" = "place") {
  const identify = createStageModelResolver(h);
  const items: Fixture[] = [];
  for (const model of models ?? []) {
    if (model.visible === false) continue;
    const identity = identify(model);
    // 새 가구를 놓을 때는 별도 장애물 검사에서 등판까지 잰다. 이동할 때만 몸과 좌판을 연결한다.
    const backrest = mode !== "place" && stageBackrestSeatId(identity.contentHash);
    if (backrest) {
      const { root, batchId } = fixtureSurface(h, model);
      if (!root || h.readyCloneIds?.has(model.id) === false || h.failedCloneIds?.has(model.id)
        || !stageModelTransformCurrent(model, root)) return null;
      const chair = measureStageBackrestSeat(root, backrest);
      if (!chair) return null;
      items.push({ ...chair, id: model.id, batchId, fixed: Boolean(model.parentId || model.linkedSourceId || model.locked || identity.locked) });
      continue;
    }
    if (mode === "backrest") continue;
    const kind = stageCafeFixtureKind(identity.contentHash);
    if (!kind) continue;
    // 이동할 때는 보이는 찻상과의 충돌만 확인한다. 로딩 중에도 좌판 연결은 유지한다.
    const optional = mode === "move" && kind === "linden-tea";
    if (optional && (h.effectivelyVisibleLayerIds?.has(model.id) === false
      || h.readyCloneIds?.has(model.id) === false || h.failedCloneIds?.has(model.id))) continue;
    const { root, batchId } = fixtureSurface(h, model);
    if (kind === "caster-wheel-bench" && (!root || !stageModelTransformCurrent(model, root))) return null;
    const fixture = root && measureStageCafeFixture(kind, root);
    if (!fixture && optional) continue;
    if (!fixture) return null;
    items.push({ ...fixture, id: model.id, batchId, fixed: Boolean(model.parentId || model.locked || identity.locked) });
  }
  return items;
}

type FloorHost = FurnitureHost & Pick<StudioUnifiedStageHostLike, "sharedCharacterGroundings">;

/** 이동 직후 문서가 한 프레임 앞설 때 화면의 옛 좌판을 새 원점에 더하지 않는다. */
export function stageModelTransformCurrent(model: StudioStageModel, group: Object3D) {
  const position = model.position ?? [0, 0, 0];
  return group.visible && position.every((value, i) => Math.abs(value - group.position.getComponent(i)) <= 0.001)
    && (!model.scale || model.scale.every((value, i) => Math.abs(value - group.scale.getComponent(i)) <= 0.0001))
    && (!model.rotation || group.quaternion.angleTo(new Quaternion().setFromEuler(new Euler(...model.rotation))) <= 0.0001);
}

/** 원고 인물은 stageSubjectObject가 원고와 배치 해시를 대조한 루트만 전달한다. */
export function stageActorTransformCurrent(
  actor: StageDialogueActor, body: Object3D | null | undefined, h: Pick<StageCameraHost, "captureRef" | "primitiveObjectsRef">,
) {
  if (actor.linked) return !h.captureRef || Boolean(body);
  return Boolean(actor.model && (body ? stageModelTransformCurrent(actor.model, body) : !h.primitiveObjectsRef));
}

/** 손 소품을 함께 선택하지 않아도 부모를 옮기면 소품의 월드 위치가 달라진다. */
export function hasLockedStageGrip(models: readonly StudioStageModel[] | undefined, actor: string | ReadonlySet<string>) {
  return Boolean(models?.some(model => model.locked && model.handGrip && model.parentId
    && (typeof actor === "string" ? model.parentId === actor : actor.has(model.parentId))));
}

export function stageBodySeat(body: Object3D) {
  return measureStageSeatSupport(stageContactFootprint(body)?.root ?? body);
}

/** 좌판 중심을 기준으로 몸의 원점이 돌아간 위치. 좌우 두 인물을 다시 맞출 때도 같은 축을 쓴다. */
export function stageSeatOrigin(
  position: readonly [number, number, number], center: readonly [number, number, number], radians: number,
): [number, number, number] {
  const [cx, , cz] = center;
  const x = position[0] - cx, z = position[2] - cz;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  return [cx + x * cos + z * sin, position[1], cz + z * cos - x * sin];
}

/** 등받이에 앉은 채 몸만 돌리면 무릎이 등판을 통과한다. 원형 좌판에서는 종전처럼 회전한다. */
export function stageBackrestBlocksTurn(h: FurnitureHost, seat: StageSeatSupport, models = h.customModels) {
  const chairs = readStageCafeFurniture(h, models, "backrest");
  return !chairs || chairs.some(chair => stageCafeSeatStatus(seat, chair) !== "free");
}

export function stageSeatedTurnPosition(
  body: Object3D | null | undefined, position: readonly [number, number, number], radians: number,
  target?: { host: FurnitureHost; model?: StudioStageModel; models?: FurnitureHost["customModels"] },
): [number, number, number] | undefined | null {
  if (!body) return undefined;
  const kind = target?.model && stageCafeFixtureKind(createStageModelResolver(target.host)(target.model).contentHash);
  if (target && kind === "caster-wheel-bench") {
    const chair = measureStageCafeFixture(kind, body);
    if (!chair?.feet) return null;
    // 회전축은 방석 중앙이다. 회전 뒤 다리 하나만 단차를 넘는 경우도 옆으로 옮길 때처럼 막는다.
    const cos = Math.cos(radians), sin = Math.sin(radians);
    const feet = chair.feet.map(({ x, z }) => ({ x: x * cos + z * sin, z: z * cos - x * sin }));
    if (!stageSeatIsLevel({ ...chair, feet }, stageSupportRooms(target.host))) return null;
    return stageSeatOrigin(position, chair.position, radians);
  }
  const seat = stageBodySeat(body);
  if (seat && target && stageBackrestBlocksTurn(target.host, seat, target.models)) return null;
  return seat ? stageSeatOrigin(position, seat.center, radians) : undefined;
}

/** 촬영 전 경계에는 이전 자세가 남을 수 있다. 접지용 스킨이 있으면 현재 밑창만 다시 잰다. */
export function stageModelSoleY(group: Object3D, jumping: boolean) {
  const root = stageContactFootprint(group)?.root ?? (jumping ? group : undefined);
  const skin = root && findStageContactSkin(root);
  if (skin) {
    group.parent?.updateWorldMatrix(true, false);
    group.updateMatrixWorld(true);
    return measureStageWebtoonSoleY(skin);
  }
  return jumping ? measureStudioBg3dModelBounds(root ?? group).min.y : readStageVerticalExtent(group)?.base.y;
}

/** 이동할 지면과 동행 소품의 기준은 점프한 발 아래의 바닥이다. */
export function stageFootHeight(h: FloorHost, actor: StageDialogueActor, group?: Object3D) {
  if (actor.linked) {
    const source = actor.linked;
    const result = h.sharedCharacterGroundings?.[source.runtimeKey];
    if (result?.ok) {
      const { identity, currentPlacementY, selectedAnchor, soleClearanceMeters } = result.receipt;
      if (identity.elementId === source.elementId && identity.placementHash === source.placementHash
        && identity.modelRuntimeKey === source.modelRuntimeKey && actor.position[1] === currentPlacementY) {
        return selectedAnchor.point[1] - soleClearanceMeters;
      }
    }
  }
  const lift = actor.model ? stageSoleLift({ pose: actor.model.pose, scale: actor.model.scale ?? [1, 1, 1] }) : 0;
  const sole = group && stageModelSoleY(group, lift > 0);
  return (sole ?? actor.position[1]) - lift;
}

/** 앉아 있는 몸에 정확히 맞는 등록 의자 한 개만 동행한다. 잠금 또는 모호한 접촉은 안내한다. */
export function stageSeatedCompanion(
  h: FurnitureHost, group: Object3D, models = h.customModels, seat = stageBodySeat(group),
  furniture?: ReturnType<typeof readStageCafeFurniture>,
): Companion {
  if (!seat) return null;
  const items = furniture === undefined ? readStageCafeFurniture(h, models, "move") : furniture;
  if (!items) return "blocked";
  let own: Fixture | null = null;
  for (const item of items) {
    if (item.kind === "linden-tea") continue;
    const status = stageCafeSeatStatus(seat, item);
    if (status === "free") continue;
    if (own || item.fixed || h.effectivelyVisibleLayerIds?.has(item.id) === false || status !== "present"
      || ("base" in item && !stageBackrestSupportsBody(group, seat, item))
      || Math.abs(seat.center[1] - item.position[1] - item.heightMeters) >= 0.02) return "blocked";
    own = item;
  }
  if (!own) return null;
  const { id } = own;
  const model = models?.find(item => item.id === id);
  // 같은 의자라도 끄는 동안 원고나 실물 좌판이 움직였으면 처음 위치에서 계산한 이동을 버린다.
  const key = JSON.stringify([id, model?.modelId, model?.position, model?.rotation, model?.scale,
    h.primitiveObjectsRef?.current.get(id)?.uuid, own]);
  const blocksMove = createStageSeatMoveCheck(h, models ?? [], stageModelTransformCurrent, group, own);
  return { id, key, seat, fixture: own, others: items.filter(item => item.id !== id), blocksMove };
}

export function seatedShift(companion: Companion, shift: StagePlanShift): StagePlanShift | null {
  if (!companion) return shift;
  const step = stageFloorStep(shift, 1);
  if (companion === "blocked" || !step) return null;
  const { fixture, id, others } = companion;
  const moved = shiftStageSeat(fixture, step.x, step.y ?? 0, step.z);
  if (others.some(item => blockedStageSeatMove(fixture, moved, item)) || companion.blocksMove(step)) return null;
  return { ...shift, seatId: id };
}

/** 화면에 남은 방과 원고의 위치가 다르면 의자 다리의 단차를 판단하지 않는다. */
export function readStageSeatRooms(h: FurnitureHost, models: readonly StudioStageModel[]) {
  const floors = models.filter(model => model.visible !== false && h.effectivelyVisibleLayerIds?.has(model.id) !== false
    && isStageSupportModel(h, model));
  const rooms = stageSupportRooms({
    customModels: floors, primitiveObjectsRef: h.primitiveObjectsRef, attachmentByStorageModelIdRef: h.attachmentByStorageModelIdRef,
    effectivelyVisibleLayerIds: h.effectivelyVisibleLayerIds,
  });
  if (rooms.length !== floors.length || rooms.some(({ id, root }, i) => h.readyCloneIds?.has(id) === false
    || h.failedCloneIds?.has(id) || !stageModelTransformCurrent(floors[i], root))) return null;
  return rooms;
}

/** 동행을 기록하기 직전에 네 발이 실제로 같은 높이에 닿는지 확인한다. */
export function canCommitSeatedShift(
  h: FurnitureHost, models: NonNullable<FurnitureHost["customModels"]>, group: Object3D, shift: StagePlanShift,
) {
  const companion = stageSeatedCompanion(h, group, models);
  if (!companion || companion === "blocked" || companion.id !== shift.seatId || !seatedShift(companion, shift)) return false;
  const { fixture } = companion;
  if (!("base" in fixture)) return true;
  const step = stageFloorStep(shift, 1);
  const rooms = readStageSeatRooms(h, models);
  return Boolean(step && rooms && stageSeatIsLevel(fixture, rooms)
    && stageSeatIsLevel(shiftStageSeat(fixture, step.x, step.y ?? 0, step.z), rooms));
}

/** 손에 붙은 소품은 부모 인물의 이동을 따른다. 독립 소품이나 다른 인물을 함께 고른 선택과 구분한다. */
export function stageFloorActorSelection(
  h: FurnitureHost, models: FurnitureHost["customModels"], ids: ReadonlySet<string> | undefined,
) {
  if (!ids?.size || !models) return null;
  const selected = models.filter(model => ids.has(model.id));
  const actor = selected.find(model => !model.parentId);
  if (!actor || actor.handGrip || selected.length !== ids.size
    || selected.some(model => model !== actor && (model.parentId !== actor.id || !model.handGrip))) return null;
  const identify = createStageModelResolver(h);
  if (identify(actor).kind !== "character") return null;
  const blocked = hasLockedStageGrip(models, actor.id)
    || selected.some(model => identify(model).locked || h.effectivelyVisibleLayerIds?.has(model.id) === false);
  const gripKey = ids.size > 1 ? JSON.stringify(selected.map(model => [model.id, model.modelId, model.handGrip?.side])) : undefined;
  return { actor, blocked, gripKey };
}

/** 선택이나 의자를 강제로 바꾸지 않는다. 놓는 순간에도 같은 의자가 실제 골반을 받칠 때만 같이 옮긴다. */
export function stageFloorMovingIds(
  h: FurnitureHost, models: NonNullable<FurnitureHost["customModels"]>, ids: ReadonlySet<string>,
  axis: StageNudgeAxis, direction: -1 | 1,
): ReadonlySet<string> {
  if (typeof axis === "string" || !("kind" in axis) || axis.seatId === undefined) return ids;
  const selection = stageFloorActorSelection(h, models, ids);
  if (!selection || selection.blocked || direction !== 1) return new Set();
  const group = h.primitiveObjectsRef?.current.get(selection.actor.id);
  if (!group || !stageModelTransformCurrent(selection.actor, group)) return new Set();
  return canCommitSeatedShift(h, models, group, axis) ? new Set([...ids, axis.seatId]) : new Set();
}
