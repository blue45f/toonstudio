import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { planStageCafeSeating } from "./studio-stage-cafe-seating";
import { resolveStageCameraSubjects, type StudioStageModel } from "./studio-stage-dialogue-pair";
import {
  readStageCafeFurniture, stageActorTransformCurrent, stageBodySeat, stageModelTransformCurrent, stageSeatedCompanion,
} from "./studio-stage-floor-contact";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { readStageSeatPlan, type StageSeatSupport } from "./studio-stage-seat-support";
import type { UnifiedSceneGraphNode } from "./studio-unified-scene-graph-controller";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

type Nodes = Readonly<Record<string, UnifiedSceneGraphNode>>;
type Fixture = NonNullable<ReturnType<typeof readStageCafeFurniture>>[number];
type Contact = { readonly actorId: string; readonly seat: StageSeatSupport; readonly chair: Fixture };

export interface SceneSeparation {
  /** 분리 계산에만 사용하는 경계. 실제 트리와 조명에는 원래 인물·소품의 좌표를 쓴다. */
  readonly bounds: Nodes;
  readonly issue?: { readonly ko: string; readonly en: string };
}

const changed = {
  ko: "인물이나 가구의 위치를 확인할 수 없어요. 장면을 다 불러온 뒤 다시 시도해 주세요.",
  en: "Wait for the characters and furniture to finish loading, then try again.",
};
const incomplete = {
  ko: "앉은 인물과 의자가 맞지 않아요. 좌판 높이와 위치를 맞추고 의자 잠금을 확인해 주세요.",
  en: "Check the seat position, height and chair lock before separating objects.",
};

function fixtureBounds(node: UnifiedSceneGraphNode, item: Fixture, radius: number): UnifiedSceneGraphNode {
  return { ...node, position: item.position, halfExtents: [radius, item.heightMeters / 2, radius] };
}

/** 좌판과 인물은 한 자리로 센다. 의자에 다른 물체가 겹치면 그 물체만 바깥으로 밀어낸다. */
function reserve(bounds: Record<string, UnifiedSceneGraphNode>, members: readonly UnifiedSceneGraphNode[]) {
  const [first, ...rest] = members;
  const edge = (axis: 0 | 1 | 2) => {
    const low = Math.min(...members.map(node => node.position[axis] - (axis === 1 ? 0 : node.halfExtents[axis])));
    const high = Math.max(...members.map(node => node.position[axis] + node.halfExtents[axis] * (axis === 1 ? 2 : 1)));
    return { center: axis === 1 ? low : (low + high) / 2, half: (high - low) / 2 };
  };
  const x = edge(0), y = edge(1), z = edge(2);
  bounds[first.id] = { ...first, locked: true, position: [x.center, y.center, z.center], halfExtents: [x.half, y.half, z.half] };
  for (const node of rest) bounds[node.id] = { ...node, locked: true, visible: false };
}

function seatsAtTable(contacts: readonly Contact[], table: Fixture) {
  const pairs: Contact[][] = [];
  for (const [index, a] of contacts.entries()) {
    for (let i = index + 1; i < contacts.length; i++) {
      const b = contacts[i];
      // 좌판과 탁자를 처음 놓았을 때와 같은 거리·시선·층·높이 규칙이 맞는 조합만 묶는다.
      const match = planStageCafeSeating({
        seats: [a.seat, b.seat], table: true, profile: "desktop", existing: [a.chair, b.chair, table],
      });
      if (match.reason === "already") pairs.push([a, b]);
    }
  }
  return pairs;
}

function measuredSeparation(
  host: StudioUnifiedStageHostLike, models: readonly StudioStageModel[], nodes: Nodes,
): SceneSeparation {
  const bounds: Record<string, UnifiedSceneGraphNode> = Object.create(null);
  const { actors } = resolveStageCameraSubjects(host, undefined, undefined, models);
  const seated = [];
  let pending = false;
  for (const actor of actors) {
    const actorId = actor.model?.id ?? actor.linked?.elementId;
    if (!actorId || nodes[actorId]?.visible === false) continue;
    const body = stageSubjectObject(host, actor);
    if (!body || !stageActorTransformCurrent(actor, body, host)) {
      pending = true;
      continue;
    }
    // 보통의 서 있는 배역은 다리 방향만 보고 정점 스키닝과 가구 측정을 건너뛴다.
    if (!readStageSeatPlan(stageContactFootprint(body)?.root ?? body)) continue;
    if (!nodes[actorId] || actor.model && (!actor.model.position || actor.model.parentId || actor.model.linkedSourceId
      || actor.model.rotation?.[0] || actor.model.rotation?.[2])) return { bounds, issue: changed };
    const seat = stageBodySeat(body);
    if (!seat) return { bounds, issue: incomplete };
    seated.push({ actorId, body, seat });
  }
  if (!seated.length && !pending) return { bounds };
  const furniture = readStageCafeFurniture(host, models);
  if (!furniture || (pending && furniture.some(item => item.kind !== "linden-tea"))) return { bounds, issue: changed };
  if (!seated.length) return { bounds };
  const byId = new Map(models.map(model => [model.id, model]));
  for (const item of furniture) {
    if (nodes[item.id]?.visible === false) continue;
    const model = byId.get(item.id), body = host.primitiveObjectsRef?.current.get(item.id);
    if (!nodes[item.id] || !model?.position || !body || model.parentId || model.linkedSourceId ||
      !stageModelTransformCurrent(model, body) || !Number.isFinite(item.heightMeters) || item.heightMeters <= 0 ||
      !item.position.every(Number.isFinite)) return { bounds, issue: changed };
  }
  const contacts: Contact[] = [];
  for (const { actorId, body, seat } of seated) {
    const companion = stageSeatedCompanion(host, body, models, seat, furniture);
    if (!companion || companion === "blocked") return { bounds, issue: incomplete };
    const chair = furniture.find(item => item.id === companion.id);
    if (!chair || !nodes[chair.id] || contacts.some(c => c.chair.id === chair.id)) return { bounds, issue: incomplete };
    contacts.push({ actorId, chair, seat });
  }
  const occupied = new Set<string>();
  const place = ({ actorId, chair, seat }: Contact) => [
    nodes[actorId], fixtureBounds(nodes[chair.id], chair, Math.max(seat.width / 2, seat.depth / 2, chair.radius ?? 0)),
  ];
  for (const table of furniture) {
    if (table.kind !== "linden-tea" || nodes[table.id]?.visible === false) continue;
    const pairs = seatsAtTable(contacts, table);
    if (!pairs.length) {
      // 기존 찻상과 다른 구도일 때는 가구를 옮기거나 임의의 대화 쌍으로 묶지 않는다.
      bounds[table.id] = { ...nodes[table.id], locked: true };
      continue;
    }
    const [pair] = pairs;
    if (!nodes[table.id] || pairs.length !== 1 || pair.some(contact => occupied.has(contact.actorId))) {
      return { bounds: {}, issue: incomplete };
    }
    for (const contact of pair) occupied.add(contact.actorId);
    reserve(bounds, [...pair.flatMap(place), fixtureBounds(nodes[table.id], table, table.heightMeters * 0.445)]);
  }
  for (const contact of contacts) {
    if (!occupied.has(contact.actorId)) reserve(bounds, place(contact));
  }
  return { bounds };
}

export function readSceneSeparation(host: StudioUnifiedStageHostLike, models: readonly StudioStageModel[], nodes: Nodes): SceneSeparation {
  try {
    return measuredSeparation(host, models, nodes);
  } catch {
    // 불완전한 리그나 교체 중인 메시 때문에 편집기 전체가 멈추지 않도록 분리만 중단한다.
    return { bounds: {}, issue: changed };
  }
}
