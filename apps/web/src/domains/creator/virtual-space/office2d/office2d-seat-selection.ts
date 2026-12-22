/**
 * 2D 스튜디오 다중 접속 좌석 배정·충돌 회피·착석 방향 정렬 순수 헬퍼.
 *
 * - 이미 다른 참여자가 점유한 좌석/책상을 클릭하면 같은 구역(또는 최단 거리)의 빈 좌석으로 자동 안내한다.
 * - 원격 피어가 좌석에 착석할 때 `actor.facing = actor.seat.facing`을 즉시 동기화하고 중복 점유를 차단한다.
 */
import type { StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import type { StudioWorldInteractionDefinition } from "../studio-virtual-space-world-manifest";
import type { Office2dActor } from "./office2d-actors";
import type { Office2dScene, Office2dSceneObject, Office2dSeatVisual } from "./office2d-scene";

export interface Office2dSeatResolution {
  readonly seat: Office2dSeatVisual | null;
  readonly redirectedFrom: Office2dSeatVisual | null;
}

export type Office2dTapOutcome =
  | {
      readonly kind: "approach";
      readonly target: StudioVirtualSpacePoint;
      readonly pending: { readonly kind: "interaction"; readonly id: string } | null;
      readonly redirectedBanner: { readonly ko: string; readonly en: string; readonly point: StudioVirtualSpacePoint } | null;
    }
  | {
      readonly kind: "toggle-object";
      readonly object: Office2dSceneObject;
    };

function seatDistance(a: StudioVirtualSpacePoint, b: StudioVirtualSpacePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function seatRoomPrefix(seatId: string): string {
  const parts = seatId.split("-");
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : seatId;
}

/**
 * 희망 좌석이 이미 타인에게 점유돼 있으면 같은 방 우선·최단 거리 기준의 빈 좌석을 찾아 돌려준다.
 */
export function resolveAvailableOffice2dSeat(
  scene: Pick<Office2dScene, "seats">,
  desiredSeatId: string,
  occupiedSeatIds: ReadonlySet<string>,
): Office2dSeatResolution {
  const desired = scene.seats.find((candidate) => candidate.id === desiredSeatId) ?? null;
  if (!desired) return { seat: null, redirectedFrom: null };
  if (!occupiedSeatIds.has(desired.id)) return { seat: desired, redirectedFrom: null };

  const targetPrefix = seatRoomPrefix(desired.id);
  let bestSeat: Office2dSeatVisual | null = null;
  let bestScore = Infinity;

  for (const candidate of scene.seats) {
    if (occupiedSeatIds.has(candidate.id)) continue;
    const sameRoomPenalty = seatRoomPrefix(candidate.id) === targetPrefix ? 0 : 1200;
    const score = sameRoomPenalty + seatDistance(candidate.anchor, desired.anchor);
    if (score < bestScore) {
      bestScore = score;
      bestSeat = candidate;
    }
  }
  return { seat: bestSeat, redirectedFrom: desired };
}

/**
 * 현재 스튜디오에 살아있는 피어들이 점유 중인 좌석 ID 집합을 수집한다.
 */
export function collectOccupiedOffice2dSeatIds(
  peers: Iterable<readonly [string, Pick<Office2dActor, "seat" | "leavingAt">]>,
  excludeSessionId?: string,
): Set<string> {
  const occupied = new Set<string>();
  for (const [sessionId, actor] of peers) {
    if (excludeSessionId && sessionId === excludeSessionId) continue;
    if (actor.leavingAt !== null || !actor.seat) continue;
    occupied.add(actor.seat.id);
  }
  return occupied;
}

/**
 * 원격 피어의 좌석 배정 시 이미 다른 피어가 차지한 좌석은 건너뛰고, 좌석이 확정되면 방향을 좌석 방향으로 스냅한다.
 */
export function assignRemotePeerSeat(
  actor: Pick<Office2dActor, "x" | "y" | "moving" | "seat" | "facing">,
  leasedSeat: Office2dSeatVisual | null,
  claimedSeatIds: Set<string>,
  findNearbySeat: (point: StudioVirtualSpacePoint, maxDistance: number) => Office2dSeatVisual | null,
): Office2dSeatVisual | null {
  if (actor.moving) {
    actor.seat = null;
    return null;
  }
  let candidate = leasedSeat;
  if (!candidate) {
    const proximate = findNearbySeat({ x: actor.x, y: actor.y }, 10);
    if (proximate && !claimedSeatIds.has(proximate.id)) candidate = proximate;
  }
  if (candidate && !claimedSeatIds.has(candidate.id)) {
    actor.seat = candidate;
    actor.facing = candidate.facing;
    claimedSeatIds.add(candidate.id);
    return candidate;
  }
  actor.seat = null;
  return null;
}

/**
 * 월드 좌표 탭 시 오브젝트·좌석 점유 여부를 확인해 이동 목표 또는 즉각 토글 동작을 계산한다.
 */
export function resolveOffice2dTapTarget(
  scene: Pick<Office2dScene, "objects" | "seats">,
  interactions: readonly StudioWorldInteractionDefinition[],
  peers: Iterable<readonly [string, Pick<Office2dActor, "seat" | "leavingAt">]>,
  world: StudioVirtualSpacePoint,
): Office2dTapOutcome {
  const occupied = collectOccupiedOffice2dSeatIds(peers);
  const object = scene.objects.find((candidate) => {
    if (!candidate.footprint) return false;
    const box = candidate.footprint;
    return world.x >= box.x - 6 && world.x <= box.x + box.width + 6 && world.y >= box.y - 70 && world.y <= box.y + box.height + 10;
  });
  if (object?.interactionId) {
    const interaction = interactions.find((item) => item.id === object.interactionId);
    if (interaction) {
      const seatId = `${interaction.id}-seat`;
      if (scene.seats.some((candidate) => candidate.id === seatId)) {
        const resolved = resolveAvailableOffice2dSeat(scene, seatId, occupied);
        if (resolved.redirectedFrom && resolved.seat) {
          const nextId = resolved.seat.id.endsWith("-seat") ? resolved.seat.id.slice(0, -5) : interaction.id;
          return {
            kind: "approach",
            target: resolved.seat.anchor,
            pending: { kind: "interaction", id: nextId },
            redirectedBanner: { ko: "사용 중인 자리 -> 빈 좌석 안내", en: "Seat taken -> Empty desk", point: resolved.seat.anchor },
          };
        }
        if (resolved.seat) {
          return { kind: "approach", target: resolved.seat.anchor, pending: { kind: "interaction", id: interaction.id }, redirectedBanner: null };
        }
      }
      const isWalkOnZone = object.sprite === "yoga-mat" || object.sprite === "gymnastics-pad";
      return {
        kind: "approach",
        target: isWalkOnZone ? { x: interaction.point.x, y: interaction.point.y } : { x: interaction.point.x, y: interaction.point.y + 24 },
        pending: { kind: "interaction", id: interaction.id },
        redirectedBanner: null,
      };
    }
  } else if (object?.sprite === "floor-lamp") {
    return { kind: "toggle-object", object };
  }
  const clickedSeat = scene.seats.find((seat) => seatDistance(world, seat.anchor) <= 24);
  if (clickedSeat) {
    const resolved = resolveAvailableOffice2dSeat(scene, clickedSeat.id, occupied);
    const targetSeat = resolved.seat ?? clickedSeat;
    const deskId = targetSeat.id.endsWith("-seat") ? targetSeat.id.slice(0, -5) : null;
    const interaction = deskId ? interactions.find((item) => item.id === deskId) : undefined;
    return {
      kind: "approach",
      target: targetSeat.anchor,
      pending: interaction ? { kind: "interaction", id: interaction.id } : null,
      redirectedBanner: resolved.redirectedFrom && resolved.seat
        ? { ko: "사용 중인 의자 -> 가까운 빈 좌석", en: "Seat occupied -> Nearest empty seat", point: resolved.seat.anchor }
        : null,
    };
  }
  return { kind: "approach", target: world, pending: null, redirectedBanner: null };
}

export type Office2dHoverKind =
  | "peer"
  | "npc"
  | "interaction"
  | "toggle-object"
  | "seat"
  | "prop"
  | "portal";

export interface Office2dHoverTarget {
  readonly kind: Office2dHoverKind;
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly liftY: number;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly actionKo: string;
  readonly actionEn: string;
}

/**
 * 마우스·펜 포인터 호버 시 월드 오브젝트·좌석·포털 중 상호작용 가능한 대상을 찾는다.
 */
export function resolveOffice2dSceneHoverTarget(
  scene: Pick<Office2dScene, "objects" | "seats" | "portals">,
  interactions: readonly StudioWorldInteractionDefinition[],
  occupiedSeatIds: ReadonlySet<string>,
  world: StudioVirtualSpacePoint,
): Office2dHoverTarget | null {
  const object = scene.objects.find((candidate) => {
    if (!candidate.footprint) return false;
    const box = candidate.footprint;
    return world.x >= box.x - 6 && world.x <= box.x + box.width + 6 && world.y >= box.y - 70 && world.y <= box.y + box.height + 10;
  });
  if (object?.interactionId) {
    const interaction = interactions.find((item) => item.id === object.interactionId);
    if (interaction) {
      const fw = object.footprint?.width ?? object.width;
      const fh = object.footprint?.height ?? 24;
      return {
        kind: "interaction",
        id: interaction.id,
        x: object.x,
        y: object.y - 4,
        radiusX: Math.max(24, fw * 0.54),
        radiusY: Math.max(10, fh * 0.55),
        liftY: Math.max(54, object.width * 0.72),
        labelKo: interaction.labelKo,
        labelEn: interaction.labelEn,
        actionKo: "클릭해 이동 · 사용",
        actionEn: "Click to use",
      };
    }
  } else if (object?.sprite === "floor-lamp") {
    return {
      kind: "toggle-object",
      id: object.id,
      x: object.x,
      y: object.y - 2,
      radiusX: 20,
      radiusY: 8,
      liftY: 66,
      labelKo: "스탠드 조명",
      labelEn: "Floor lamp",
      actionKo: "클릭해 켜기 · 끄기",
      actionEn: "Toggle lamp",
    };
  }

  const hoveredSeat = scene.seats.find((seat) => seatDistance(world, seat.anchor) <= 24);
  if (hoveredSeat) {
    const taken = occupiedSeatIds.has(hoveredSeat.id);
    return {
      kind: "seat",
      id: hoveredSeat.id,
      x: hoveredSeat.anchor.x,
      y: hoveredSeat.anchor.y + 2,
      radiusX: 20,
      radiusY: 8,
      liftY: 44,
      labelKo: taken ? "사용 중인 좌석" : "작업 좌석",
      labelEn: taken ? "Occupied seat" : "Desk seat",
      actionKo: taken ? "가까운 빈 좌석 안내" : "클릭해 착석",
      actionEn: taken ? "Find empty seat" : "Click to sit",
    };
  }

  const hoveredPortal = scene.portals.find((portal) => seatDistance(world, portal.point) <= 48);
  if (hoveredPortal) {
    return {
      kind: "portal",
      id: hoveredPortal.id,
      x: hoveredPortal.point.x,
      y: hoveredPortal.point.y,
      radiusX: 52,
      radiusY: 16,
      liftY: 28,
      labelKo: "공간 이동 포털",
      labelEn: "Portal",
      actionKo: "클릭해 이동",
      actionEn: "Click to enter",
    };
  }

  return null;
}

