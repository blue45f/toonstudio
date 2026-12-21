import type { Object3D } from "three";

import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import type { StageCameraHost } from "./studio-bg3d-camera-composition";
import { stageCafeSeatStatus, type StageCafeFixture } from "./studio-stage-cafe-seating";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";
import type { StageNudgeAxis } from "./studio-bg3d-selection-nudge";
import { stageFloorStep, type StagePlanShift } from "./studio-stage-floor-axis";
import { readStageVerticalExtent, stageContactFootprint } from "./studio-stage-model-contact";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { findStageWebtoonSkin, measureStageSeatSupport, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

type FurnitureHost = Pick<StageCameraHost, "customModels" | "primitiveObjectsRef" | "modelLibrary"
  | "genericModelClassifications" | "attachmentByStorageModelIdRef" | "readyCloneIds" | "failedCloneIds">;
type Fixture = StageCafeFixture & { readonly id: string; readonly fixed: boolean };

type Companion = {
  readonly id: string;
  readonly seat: NonNullable<ReturnType<typeof measureStageSeatSupport>>;
  readonly others: readonly Fixture[];
} | "blocked" | null;

export const stageCafePieces = ["linden-stool", "linden-tea"] as const;
const known = new Map<string, StageCafeFixture["kind"]>();
for (const piece of stageCafePieces) {
  for (const profile of ["desktop", "mobile"] as const) {
    known.set("sha256:" + webtoonStageModel(piece, profile).sha256, piece);
  }
}

/** 원점이 모델마다 달라 보관함 해시와 실제 화면에 놓인 가구의 경계를 함께 확인한다. */
export function readStageCafeFurniture(h: FurnitureHost, models = h.customModels) {
  const identify = createStageModelResolver(h);
  const items: Fixture[] = [];
  for (const model of models ?? []) {
    if (model.visible === false) continue;
    const identity = identify(model);
    const kind = known.get(identity.contentHash ?? "");
    if (!kind) continue;
    const root = h.primitiveObjectsRef?.current.get(model.id);
    const bounds = root && readStudioBg3dObjectWorldBounds(root, { visibleOnly: true });
    if (!bounds) return null;
    const { min, max } = bounds;
    items.push({ id: model.id, kind, fixed: Boolean(model.parentId || model.locked || identity.locked),
      heightMeters: max[1] - min[1], position: [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2] });
  }
  return items;
}

type FloorHost = FurnitureHost & Pick<StudioUnifiedStageHostLike, "sharedCharacterGroundings">;

/** 인물 등록 직후의 경계는 휴식 자세다. 원고 포즈를 적용한 뒤의 밑창은 매번 다를 수 있다. */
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
  if (!group) return actor.position[1];
  const root = stageContactFootprint(group)?.root;
  const skin = root && findStageWebtoonSkin(root);
  if (skin) {
    group.parent?.updateWorldMatrix(true, false);
    group.updateMatrixWorld(true);
    return measureStageWebtoonSoleY(skin);
  }
  return readStageVerticalExtent(group)?.base.y ?? actor.position[1];
}

/** 앉아 있는 몸에 정확히 맞는 등록 의자 한 개만 동행한다. 잠금 또는 모호한 접촉은 안내한다. */
export function stageSeatedCompanion(h: FurnitureHost, group: Object3D, models = h.customModels): Companion {
  const seat = measureStageSeatSupport(stageContactFootprint(group)?.root ?? group);
  if (!seat) return null;
  const items = readStageCafeFurniture(h, models);
  if (!items) return "blocked";
  let own: Fixture | null = null;
  for (const item of items) {
    if (item.kind !== "linden-stool") continue;
    const status = stageCafeSeatStatus(seat, item);
    if (status === "free") continue;
    if (own || item.fixed || status !== "present"
      || Math.abs(seat.center[1] - item.position[1] - item.heightMeters) >= 0.02) return "blocked";
    own = item;
  }
  return own ? { id: own.id, seat, others: items.filter(item => item.id !== own.id && item.kind === "linden-stool") } : null;
}

export function seatedShift(companion: Companion, shift: StagePlanShift): StagePlanShift | null {
  if (!companion) return shift;
  const step = stageFloorStep(shift, 1);
  if (companion === "blocked" || !step) return null;
  const { seat, id, others } = companion;
  const [x, y, z] = seat.center;
  const rise = step.y ?? 0;
  const moved = { ...seat, center: [x + step.x, y + rise, z + step.z] as const, floorY: seat.floorY + rise };
  return others.some(fixture => stageCafeSeatStatus(moved, fixture) !== "free") ? null : { ...shift, seatId: id };
}

/** 선택이나 의자를 강제로 바꾸지 않는다. 놓는 순간에도 같은 의자가 실제 골반을 받칠 때만 같이 옮긴다. */
export function stageFloorMovingIds(
  h: FurnitureHost, models: NonNullable<FurnitureHost["customModels"]>, ids: ReadonlySet<string>,
  axis: StageNudgeAxis, direction: -1 | 1,
): ReadonlySet<string> {
  if (typeof axis === "string" || !("kind" in axis) || axis.seatId === undefined) return ids;
  const actor = ids.size === 1 && models.find(model => ids.has(model.id));
  const group = actor && !actor.parentId && h.primitiveObjectsRef?.current.get(actor.id);
  if (!group || direction !== 1) return new Set();
  const companion = stageSeatedCompanion(h, group, models);
  if (!companion || companion === "blocked" || companion.id !== axis.seatId || !seatedShift(companion, axis)) return new Set();
  return new Set([...ids, companion.id]);
}
