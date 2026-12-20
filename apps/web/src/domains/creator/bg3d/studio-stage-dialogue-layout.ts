import { isFiniteVec3, isWithinWorldBounds } from "./studio-bg3d-inference-math";
import { nearestStageLateralOffset } from "./studio-stage-scene-offset";
import type { resolveStageCast, StageDialogueActor } from "./studio-stage-dialogue-pair";
import type { StageFormationPatch } from "./studio-stage-formation";

type Point = StageDialogueActor["position"];
type View = { readonly position: Point; readonly target: Point };

export const STAGE_DIALOGUE_LAYOUTS = {
  facing: { metres: 1.3, turn: 90 },
  talking: { metres: 1.05, turn: 52 },
  together: { metres: 0.92, turn: 0 },
} as const;
export type StageDialogueLayout = keyof typeof STAGE_DIALOGUE_LAYOUTS;

export interface StageDialogueSpacing {
  readonly metres: number;
  readonly turn: number;
  readonly view?: View;
  readonly preserveCenter?: boolean;
}

function hasTurnTransform({ model, linked, position, yaw }: StageDialogueActor) {
  if (!isFiniteVec3(position) || !isWithinWorldBounds(position) || !Number.isFinite(yaw)) return false;
  if (!model) return Boolean(linked);
  // 배치 전의 임시 원점은 실제 모델 좌표가 아니다.
  if (!model.position || (model.rotation !== undefined && !isFiniteVec3(model.rotation))) return false;
  return model.scale === undefined || (isFiniteVec3(model.scale) && model.scale.every(value => value > 0));
}

/** 각 인물의 위치와 높이를 유지하며 몸의 +Z축을 상대 쪽으로 돌린다. */
export function planStageDialogueTurn({ pair }: ReturnType<typeof resolveStageCast>) {
  const [first, second] = pair;
  if (pair.length !== 2 || !first || !second || first.id === second.id) return { reason: "pair" } as const;
  // 부모에 연결된 모델의 position과 회전은 로컬 좌표다. 월드 좌표를 섞어 기록하지 않는다.
  if (pair.some(actor => actor.model?.parentId != null)) return { reason: "parent" } as const;
  if (!pair.every(hasTurnTransform)) return { reason: "transform" } as const;
  const dx = second.position[0] - first.position[0], dz = second.position[2] - first.position[2];
  if (Math.hypot(dx, dz) < 0.001) return { reason: "overlap" } as const;
  const patches: StageFormationPatch[] = [];
  for (const actor of pair) {
    const { linked, model, position } = actor;
    const target = actor === first ? second.position : first.position;
    const rotationY = Math.atan2(target[0] - position[0], target[2] - position[2]);
    if (linked) patches.push({ nodeId: linked.elementId, sourceType: "sharedCharacter", position, rotationY });
    else if (model) patches.push({ nodeId: model.id, sourceType: "customModel", position, rotationY });
    else return { reason: "pair" } as const;
  }
  return { patches } as const;
}

/** 화면의 가로축을 바닥에 투영한다. 위에서 수직으로 볼 때는 기존 두 자리의 축을 유지한다. */
function floorAxis(first: Point, second: Point, view: View | undefined) {
  if (!view) return { x: 1, z: 0 };
  let x = view.position[2] - view.target[2], z = view.target[0] - view.position[0];
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (Math.hypot(x, z) < 0.001) {
    x = second[0] - first[0];
    z = second[2] - first[2];
  }
  const length = Math.hypot(x, z);
  return length < 0.001 ? { x: 1, z: 0 } : { x: x / length, z: z / length };
}

export function planStageDialogueLayout(cast: ReturnType<typeof resolveStageCast>, spacing: StageDialogueSpacing) {
  const [first, second] = cast.pair;
  const { metres, turn, view } = spacing;
  if (!first || !second || !Number.isFinite(metres) || !Number.isFinite(turn) || turn < 0 || turn > 90) return null;
  const axis = floorAxis(first.position, second.position, view);
  if (!axis) return null;
  const half = Math.max(0.5, Math.min(4, metres)) / 2;
  const midpointX = (first.position[0] + second.position[0]) / 2;
  const centerX = view || spacing.preserveCenter || cast.actors.length > 2 ? midpointX : 0;
  const centerZ = (first.position[2] + second.position[2]) / 2;
  if (!Number.isFinite(centerX) || !Number.isFinite(centerZ)) return null;
  const lateral = ([x, , z]: Point) => (x - centerX) * axis.x + (z - centerZ) * axis.z;
  const depth = ([x, , z]: Point) => (z - centerZ) * axis.x - (x - centerX) * axis.z;
  // 두 사람 사이를 비우되 정렬 대상이 아닌 배역은 옮기지 않는다.
  const clearance = half + 0.68;
  const offset = nearestStageLateralOffset(cast.actors
    .filter(actor => !cast.pair.includes(actor) && Math.abs(depth(actor.position)) < 0.6)
    .map(({ position }) => [lateral(position) - clearance, lateral(position) + clearance]));
  const left = lateral(first.position) <= lateral(second.position) ? first : second;
  const heading = Math.atan2(-axis.z, axis.x);
  return cast.pair.map(subject => {
    const side = subject === left ? -1 : 1;
    const shift = offset + side * half;
    const angle = heading - side * turn * Math.PI / 180;
    return {
      subject, rotationY: Math.atan2(Math.sin(angle), Math.cos(angle)),
      x: Number((centerX + axis.x * shift).toFixed(3)),
      z: Number((centerZ + axis.z * shift).toFixed(3)),
    };
  });
}
