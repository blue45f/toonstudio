import { isFiniteVec3, isWithinWorldBounds } from "./studio-bg3d-inference-math";
import { canArrangeStudioStageCharacters } from "./studio-stage-actor-spawner";
import { resolveStageCast, type StageDialogueActor, type StageDialogueSelection, type StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StageFormationPatch } from "./studio-stage-formation";
import { nearestStageLateralOffset } from "./studio-stage-scene-offset";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

const MIN_DISTANCE = 0.72;
const CLEARANCE = 0.08;

function actorTarget(actor: StageDialogueActor) {
  const { model, linked, position, yaw } = actor;
  if (!isFiniteVec3(position) || !isWithinWorldBounds(position) || !Number.isFinite(yaw)) return null;
  if (linked) return { nodeId: linked.elementId, sourceType: "sharedCharacter" } as const;
  // 로딩 중의 임시 원점은 실제 배치 좌표가 아니다.
  if (!model?.position || (model.rotation && !isFiniteVec3(model.rotation))
    || (model.scale && (!isFiniteVec3(model.scale) || model.scale.some(value => value <= 0)))) return null;
  return { nodeId: model.id, sourceType: "customModel" } as const;
}

interface SceneNode {
  readonly id: string;
  readonly parentId?: string | null;
  readonly linkedSourceId?: string;
}

function affectsHierarchy(node: SceneNode, ids: ReadonlySet<string>) {
  return (node.parentId != null && (ids.has(node.id) || ids.has(node.parentId)))
    || (node.linkedSourceId != null && (ids.has(node.id) || ids.has(node.linkedSourceId)));
}

/** 현재 대화에 참여하는 두 사람만 수평으로 띄운다. 이동할 수 없는 배역을 다른 인물로 대체하지 않는다. */
export function planStageCastSeparation(
  host: StudioUnifiedStageHostLike,
  selection: StageDialogueSelection,
  models: readonly StudioStageModel[],
  attachedActorIds: readonly string[] = [],
) {
  const cast = resolveStageCast(host, selection, models);
  const [first, second] = cast.pair;
  if (!first || !second || !canArrangeStudioStageCharacters(host, cast)) return { reason: "unavailable" } as const;
  const a = actorTarget(first), b = actorTarget(second);
  if (!a || !b || a.nodeId === b.nodeId) return { reason: "unavailable" } as const;

  const ids = new Set([a.nodeId, b.nodeId]);
  const live = host.physicsRuntimeSourceRef?.current;
  const primitives = live?.primitives ?? host.primitives ?? [];
  const nodes = live?.document?.nodes ?? [];
  const related = (node: SceneNode) => affectsHierarchy(node, ids);
  if (attachedActorIds.some(id => ids.has(id))
    || models.some(related) || primitives.some(related) || nodes.some(related)) return { reason: "attached" } as const;
  if (nodes.some(node => ids.has(node.id) && (node.kind !== "model" || node.locked || node.visible === false))
    || primitives.some(node => ids.has(node.id))) return { reason: "unavailable" } as const;

  const [ax, ay, az] = first.position, [bx, by, bz] = second.position;
  const distance = Math.hypot(bx - ax, bz - az);
  if (distance >= MIN_DISTANCE) return { reason: "apart" } as const;
  const x = distance ? (bx - ax) / distance : 1;
  const z = distance ? (bz - az) / distance : 0;
  const push = (MIN_DISTANCE + CLEARANCE - distance) / 2;
  const ends = [[ax - x * push, ay, az - z * push], [bx + x * push, by, bz + z * push]] as const;

  // 두 사람을 잇는 선에 수직으로 옮길 때 다른 인물과 겹치는 구간을 피해 가장 가까운 빈자리를 찾는다.
  const occupied: [number, number][] = [];
  for (const actor of cast.actors) {
    if (actor === first || actor === second || actor.model?.parentId != null || !actorTarget(actor)) continue;
    for (const [px, , pz] of ends) {
      const dx = actor.position[0] - px, dz = actor.position[2] - pz;
      const along = dx * x + dz * z;
      if (Math.abs(along) >= MIN_DISTANCE) continue;
      const offset = dz * x - dx * z;
      const margin = Math.sqrt(MIN_DISTANCE ** 2 - along ** 2);
      occupied.push([offset - margin, offset + margin]);
    }
  }
  const offset = nearestStageLateralOffset(occupied);
  const shifted = ([px, py, pz]: StageDialogueActor["position"]) => [px - z * offset, py, pz + x * offset] as const;
  const patches: StageFormationPatch[] = [
    { ...a, position: shifted(ends[0]) },
    { ...b, position: shifted(ends[1]) },
  ];
  if (patches.some(({ position }) => !isWithinWorldBounds(position))) return { reason: "unavailable" } as const;
  return { patches } as const;
}
