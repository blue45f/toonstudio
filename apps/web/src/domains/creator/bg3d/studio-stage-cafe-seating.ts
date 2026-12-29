import type { StageSeatSupport } from "./studio-stage-seat-support";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import type { StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";
import {
  plannedWorkshopFeet, stageFixtureRadius, stageSeatIsLevel, workshopSeatPlacement, type StageCafeFixture,
} from "./studio-stage-seat-fixtures";
import type { SupportRoom } from "./studio-stage-support-surface";
import { WORKSHOP_SEAT } from "./studio-stage-workshop";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

type Point = StageSeatSupport["center"];
type SeatRequest = {
  readonly seats: readonly StageSeatSupport[];
  readonly existing: readonly StageCafeFixture[];
  readonly profile: StudioBg3dDeviceProfile;
  readonly rooms?: readonly SupportRoom[];
  readonly blocksPlacement?: (target: StageCafeFixture) => boolean;
} & (
  // 찻상을 함께 가져올 때는 같은 이용 조건의 의자만 새로 추가한다. 기존 의자는 종류에 관계없이 유지한다.
  | { readonly table: boolean; readonly stool?: "linden-stool" }
  | { readonly table: false; readonly stool: "caster-wheel-bench" }
);

function distance(a: Point, b: Point) {
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
}

// 등받이 의자의 충돌 범위는 접점보다 뒤로 물러난 다리 중심과 등판 꼭대기까지다.
function base(item: StageCafeFixture) {
  return "base" in item ? item.base : item.position;
}

function top(item: StageCafeFixture) {
  return item.position[1] + ("totalHeightMeters" in item ? item.totalHeightMeters : item.heightMeters);
}

function overlapsHeight(a: StageCafeFixture, b: StageCafeFixture) {
  return Math.min(top(a), top(b)) > Math.max(a.position[1], b.position[1]) + 0.01;
}

/** 높이가 맞지 않거나 한 자리에 의자 둘이 겹치면 배치를 중단한다. */
function siteStatus(existing: SeatRequest["existing"], target: StageCafeFixture) {
  let matched: StageCafeFixture | undefined;
  for (const item of existing) {
    if ((target.kind === "linden-tea") !== (item.kind === "linden-tea")) continue;
    const gap = distance(item.position, target.position);
    const apart = Math.abs(item.position[1] - target.position[1]);
    if (gap < 0.045 && apart < 0.02 && Math.abs(item.heightMeters - target.heightMeters) < 0.02) {
      if (matched) return "occupied";
      matched = item;
      continue;
    }
    if (overlapsHeight(item, target) && distance(base(item), base(target)) < stageFixtureRadius(target) + stageFixtureRadius(item)) return "occupied";
  }
  return matched ?? "free";
}

function seatPosition({ center: [x, y, z], floorY, rotationY }: StageSeatSupport) {
  // 신발 밑창은 수 mm의 모델 오차를 허용하되 좌판 높이는 실제 접점에 맞춘다.
  const floor = Math.abs(floorY) < 0.008 ? 0 : floorY;
  return { position: [x, floor, z] as const, heightMeters: y - floor, rotationYRadians: rotationY };
}

/** 인물만 교체할 때도 가구를 처음 놓을 때와 같은 접촉 범위를 쓴다. */
export function stageCafeSeatStatus(seat: StageSeatSupport, stool: StageCafeFixture) {
  if (stool.kind === "linden-tea") return "free";
  if ("base" in stool) {
    // 원형 스툴과 달리 방향이나 접점이 어긋나면 몸을 돌리거나 옮길 때 등판을 뚫는다.
    const height = stool.position[1] + stool.heightMeters;
    if (distance(stool.position, seat.center) <= 0.002 && Math.abs(height - seat.center[1]) <= 0.002
      && Math.abs(stool.position[1] - seat.floorY) <= 0.002
      && Math.abs(Math.sin((stool.rotationYRadians - seat.rotationY) / 2)) <= 0.001) return "present";
    const target = { kind: "linden-stool" as const, ...seatPosition(seat) };
    return siteStatus([stool], target) === "free" ? "free" : "occupied";
  }
  const status = siteStatus([stool], { kind: stool.kind, ...seatPosition(seat) });
  return typeof status === "string" ? status : "present";
}

export function shiftStageSeat(fixture: StageCafeFixture, dx: number, dy: number, dz: number): StageCafeFixture {
  const move = ([x, y, z]: Point): Point => [x + dx, y + dy, z + dz];
  const position = move(fixture.position);
  return "base" in fixture ? { ...fixture, position, base: move(fixture.base) } : { ...fixture, position };
}

/** 의자와 찻상이 같은 층에서 겹치면 더 안쪽으로 옮길 수 없다. 이미 겹친 의자는 빼낼 수 있다. */
export function blockedStageSeatMove(from: StageCafeFixture, to: StageCafeFixture, item: StageCafeFixture) {
  if (item.kind !== "linden-tea") return siteStatus([item], to) !== "free";
  if (!overlapsHeight(item, to)) return false;
  const gap = distance(item.position, base(to));
  if (gap >= stageFixtureRadius(to) + stageFixtureRadius(item)) return false;
  return !overlapsHeight(item, from) || gap <= distance(item.position, base(from)) + 1e-6;
}

function facing(a: StageSeatSupport, b: StageSeatSupport) {
  const dx = b.center[0] - a.center[0], dz = b.center[2] - a.center[2];
  return dx * Math.sin(a.rotationY) + dz * Math.cos(a.rotationY) >= Math.hypot(dx, dz) * 0.7;
}

/** 이미 놓은 의자를 옮기지 않는다. 좌판의 접점과 찻잔이 마주 보는 축은 장면의 월드 좌표로 계산한다. */
export function planStageCafeSeating({ seats, existing, profile, table, stool = "linden-stool", rooms = [], blocksPlacement }: SeatRequest) {
  if (!seats.length || seats.length > 2) return { reason: "pose" } as const;
  const [a, b] = seats;
  if (!a || table && !b) return { reason: "pair" } as const;
  const chairs = seats.map(seatPosition);
  if (chairs.some(({ position, heightMeters, rotationYRadians }) =>
    ![...position, heightMeters, rotationYRadians].every(Number.isFinite)
    || heightMeters < 0.14 || heightMeters > 0.8)) return { reason: "height" } as const;
  const tallest = Math.max(...chairs.map(c => c.heightMeters));
  const shortest = Math.min(...chairs.map(c => c.heightMeters));
  const between = b ? distance(a.center, b.center) : 0;
  const targets = chairs.map(chair => ({ ...chair, kind: stool }));
  const status = targets.map(target => siteStatus(existing, target));
  const radii = status.map((item, i) => stageFixtureRadius(typeof item === "string" ? targets[i] : item));
  if (b && between < radii[0] + radii[1] + 0.02) return { reason: "overlap" } as const;

  const result: StageSpawnSpec[] = [];
  if (status.some((item, i) => item === "occupied" || (item === "free" && blocksPlacement?.(targets[i])))) {
    return { reason: "occupied" } as const;
  }
  const missing = chairs.filter((_, i) => status[i] === "free");
  const workshop = stool === "caster-wheel-bench";
  if (workshop && missing.some(chair => !stageSeatIsLevel({
    ...chair, kind: stool, feet: plannedWorkshopFeet(chair.heightMeters, chair.rotationYRadians),
  }, rooms))) return { reason: "floor" } as const;
  const [first, ...rest] = workshop ? missing.map(workshopSeatPlacement) : missing;
  if (first) {
    const entry = workshop ? WORKSHOP_SEAT.entry : webtoonStageModel("linden-stool", profile);
    result.push({
      entry: { ...entry, furnitureHeightMeters: first.heightMeters },
      positionOffset: first.position, rotationYRadians: first.rotationYRadians,
      ...(rest.length ? { additionalPlacements: rest } : {}),
    });
  }
  if (table && b) {
    if (!facing(a, b) || !facing(b, a)) return { reason: "facing" } as const;
    if (Math.abs(a.floorY - b.floorY) > 0.04 || tallest - shortest > 0.18) return { reason: "height" } as const;
    // 상판 아래는 모델 전체 높이의 약 85%다. 허벅지 위 여유를 두고 두 찻잔이 인물 앞을 향하도록 한다.
    const height = tallest * 1.74;
    if (between < height * 1.18 || between > height * 2.45) return { reason: "spacing" } as const;
    const position: Point = [
      (a.center[0] + b.center[0]) / 2,
      Math.min(...chairs.map(chair => chair.position[1])),
      (a.center[2] + b.center[2]) / 2,
    ];
    const target: StageCafeFixture = { kind: "linden-tea", position, heightMeters: height };
    const desk = siteStatus(existing, target);
    if (desk === "occupied" || (desk === "free" && blocksPlacement?.(target))) return { reason: "occupied" } as const;
    if (desk === "free") {
      const entry = webtoonStageModel("linden-tea", profile);
      result.push({
        entry: { ...entry, furnitureHeightMeters: height }, positionOffset: position,
        rotationYRadians: Math.atan2(a.center[2] - b.center[2], b.center[0] - a.center[0]),
      });
    }
  }
  return result.length ? { models: result } as const : { reason: "already" } as const;
}
