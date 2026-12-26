import type { StageSeatSupport } from "./studio-stage-seat-support";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import type { StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

type Point = StageSeatSupport["center"];
type Piece = "linden-stool" | "linden-tea";
export type StageCafeFixture = { readonly kind: Piece; readonly position: Point; readonly heightMeters: number };
type SeatRequest = {
  readonly seats: readonly StageSeatSupport[];
  readonly table: boolean;
  readonly existing: readonly StageCafeFixture[];
  readonly profile: StudioBg3dDeviceProfile;
};

function distance(a: Point, b: Point) {
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
}

const radius = { "linden-stool": 0.52, "linden-tea": 0.445 };

function overlapsHeight(item: StageCafeFixture, target: Point, height: number) {
  return Math.min(item.position[1] + item.heightMeters, target[1] + height)
    > Math.max(item.position[1], target[1]) + 0.01;
}

/** 같은 원점이라도 높이가 바뀐 가구를 새 가구로 덮거나, 맞는 의자로 잘못 알리지 않는다. */
function siteStatus(existing: SeatRequest["existing"], kind: Piece, target: Point, height: number) {
  let matched = false;
  for (const item of existing) {
    if (kind !== item.kind) continue;
    const gap = distance(item.position, target);
    const apart = Math.abs(item.position[1] - target[1]);
    if (gap < 0.045 && apart < 0.02 && Math.abs(item.heightMeters - height) < 0.02) {
      matched = true;
      continue;
    }
    if (overlapsHeight(item, target, height) && gap < radius[kind] * (height + item.heightMeters)) return "occupied";
  }
  return matched ? "present" : "free";
}

function seatPosition({ center: [x, y, z], floorY, rotationY }: StageSeatSupport) {
  // 신발 밑창은 수 mm의 모델 오차를 허용하되 좌판 높이는 실제 접점에 맞춘다.
  const floor = Math.abs(floorY) < 0.008 ? 0 : floorY;
  return { position: [x, floor, z] as const, heightMeters: y - floor, rotationYRadians: rotationY };
}

/** 인물만 교체할 때도 가구를 처음 놓을 때와 같은 접촉 범위를 쓴다. */
export function stageCafeSeatStatus(seat: StageSeatSupport, stool: StageCafeFixture) {
  const { position, heightMeters } = seatPosition(seat);
  return siteStatus([stool], "linden-stool", position, heightMeters);
}

/** 원형 좌판과 찻상이 같은 층에서 겹치면 더 안쪽으로 옮길 수 없다. 이미 겹친 의자는 빼낼 수 있다. */
export function blockedStageSeatMove(from: StageSeatSupport, to: StageSeatSupport, item: StageCafeFixture) {
  if (item.kind === "linden-stool") return stageCafeSeatStatus(to, item) !== "free";
  const target = seatPosition(to);
  if (!overlapsHeight(item, target.position, target.heightMeters)) return false;
  const gap = distance(item.position, target.position);
  if (gap >= radius["linden-stool"] * target.heightMeters + radius[item.kind] * item.heightMeters) return false;
  const origin = seatPosition(from);
  return !overlapsHeight(item, origin.position, origin.heightMeters) || gap <= distance(item.position, origin.position) + 1e-6;
}

function facing(a: StageSeatSupport, b: StageSeatSupport) {
  const dx = b.center[0] - a.center[0], dz = b.center[2] - a.center[2];
  return dx * Math.sin(a.rotationY) + dz * Math.cos(a.rotationY) >= Math.hypot(dx, dz) * 0.7;
}

/** 이미 놓은 의자를 옮기지 않는다. 좌판의 접점과 찻잔이 마주 보는 축은 장면의 월드 좌표로 계산한다. */
export function planStageCafeSeating({ seats, existing, profile, table }: SeatRequest) {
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
  // 원형 방석의 반지름은 전체 의자 높이의 약 52%다.
  if (b && between < (shortest + tallest) * 0.52 + 0.02) return { reason: "overlap" } as const;

  const result: StageSpawnSpec[] = [];
  const status = chairs.map(chair => siteStatus(existing, "linden-stool", chair.position, chair.heightMeters));
  if (status.includes("occupied")) return { reason: "occupied" } as const;
  const [first, ...rest] = chairs.filter((_, i) => status[i] === "free");
  if (first) {
    const entry = webtoonStageModel("linden-stool", profile);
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
    const desk = siteStatus(existing, "linden-tea", position, height);
    if (desk === "occupied") return { reason: "occupied" } as const;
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
