import { describe, expect, it } from "vitest";

import { planStageCafeSeating, type StageCafeFixture } from "./studio-stage-cafe-seating";

import type { StageSeatSupport } from "./studio-stage-seat-support";

const left: StageSeatSupport = { center: [-0.62, 0.43, 0], width: 0.4, depth: 0.4, floorY: -0.001, rotationY: Math.PI / 2 };
const right: StageSeatSupport = { ...left, center: [0.62, 0.465, 0], rotationY: -Math.PI / 2, floorY: 0.002 };
const pair = [left, right];
const stool: StageCafeFixture = { kind: "linden-stool", heightMeters: 0.43, position: [-0.6, 0, 0] };
const table: StageCafeFixture = { kind: "linden-tea", heightMeters: 0.8, position: [0, 0, 0] };

const plan = (seats: readonly StageSeatSupport[], withTable = true, existing: readonly StageCafeFixture[] = []) =>
  planStageCafeSeating({ seats, existing, profile: "mobile", table: withTable });

describe("앉은 인물에 가구 맞추기", () => {
  it("의자 파일은 한 번만 받되 두 사람의 접점과 방향을 따로 맞춘다", () => {
    const result = plan(pair);
    expect(result.models).toHaveLength(2);
    const [chairs, tea] = result.models!;
    expect(chairs).toMatchObject({
      entry: { id: "webtoon-linden-stool", furnitureHeightMeters: 0.43 },
      positionOffset: [-0.62, 0, 0], rotationYRadians: Math.PI / 2,
      additionalPlacements: [{ position: [0.62, 0, 0], heightMeters: 0.465, rotationYRadians: -Math.PI / 2 }],
    });
    expect(tea).toMatchObject({ entry: { id: "webtoon-linden-tea" }, positionOffset: [0, 0, 0], rotationYRadians: 0 });
    expect(tea?.entry.furnitureHeightMeters).toBeCloseTo(0.465 * 1.74);
    for (const spec of result.models!) {
      expect(spec.entry.assetUrl).toMatch(/-mobile\.glb$/u);
      expect(spec.initialCamera).toBeUndefined();
    }
  });

  it("서로 마주 보는 축을 따라 단상 위에서도 찻잔 두 개를 맞춘다", () => {
    const { models } = planStageCafeSeating({
      seats: [
        { ...left, center: [2, 0.72, -0.19], floorY: 0.3, rotationY: 0 },
        { ...right, center: [2, 0.71, 1.19], floorY: 0.3, rotationY: Math.PI },
      ], existing: [], profile: "desktop", table: true,
    });
    expect(models![0]!.entry.furnitureHeightMeters).toBeCloseTo(0.42);
    expect(models![0]!.entry.assetUrl).toMatch(/-desktop\.glb$/u);
    expect(models![1]).toMatchObject({ positionOffset: [2, 0.3, 0.5], rotationYRadians: -Math.PI / 2 });
  });

  it("한 사람만 앉았을 때는 의자만 놓고 다른 층의 가구는 그대로 둔다", () => {
    const { models } = plan([left], false, [{ ...stool, position: [-0.62, 1.35, 0] }]);
    expect(models).toHaveLength(1);
    expect(models![0]!.additionalPlacements).toBeUndefined();
    expect(plan([left]).reason).toBe("pair");
  });

  it("이미 있는 가구는 옮기지 않고 비어 있는 자리만 채운다", () => {
    const other: StageCafeFixture = { ...stool, heightMeters: 0.465, position: [0.62, 0, 0] };
    const second = plan(pair, true, [stool, table]).models!;
    expect(second).toHaveLength(1);
    expect(second[0]?.positionOffset).toEqual([0.62, 0, 0]);
    expect(second[0]?.additionalPlacements).toBeUndefined();
    expect(plan(pair, true, [stool, other]).models?.map(spec => spec.entry.id)).toEqual(["webtoon-linden-tea"]);
    expect(plan(pair, true, [stool, other, table])).toEqual({ reason: "already" });
  });

  it("가구 높이나 위치가 어긋났으면 중복 배치와 나머지 추가를 모두 막는다", () => {
    expect(plan(pair, true, [{ ...stool, heightMeters: 0.3 }])).toEqual({ reason: "occupied" });
    expect(plan(pair, true, [{ ...stool, position: [-0.49, 0, 0] }])).toEqual({ reason: "occupied" });
    expect(plan(pair, true, [{ ...table, position: [0.1, 0, -0.12] }])).toEqual({ reason: "occupied" });
    expect(plan(pair, true, [stool, { ...stool, heightMeters: 0.2 }])).toEqual({ reason: "occupied" });
  });

  it("불가능한 높이·간격·방향이면 가구 일부도 넣지 않는다", () => {
    expect(plan([])).toEqual({ reason: "pose" });
    expect(plan([...pair, left])).toEqual({ reason: "pose" });
    expect(plan([left, left])).toEqual({ reason: "overlap" });
    expect(plan([left, { ...right, floorY: 0.1 }])).toEqual({ reason: "height" });
    expect(plan([{ ...left, rotationY: NaN }], false)).toEqual({ reason: "height" });
    expect(plan([{ ...left, center: [0, Infinity, 0] }], false)).toEqual({ reason: "height" });
    expect(plan([{ ...left, center: [0, 0.1, 0] }], false)).toEqual({ reason: "height" });
    expect(plan([left, { ...right, center: [0.62, 0.72, 0] }])).toEqual({ reason: "height" });
    expect(plan([left, { ...right, rotationY: Math.PI / 2 }])).toEqual({ reason: "facing" });
    expect(plan([left, { ...right, center: [0, 0.43, 0] }])).toEqual({ reason: "spacing" });
    expect(plan([left, { ...right, center: [2.8, 0.43, 0] }])).toEqual({ reason: "spacing" });
  });

  it("단상 높이나 방향이 달라도 찻상을 빼면 각 의자를 독립적으로 놓는다", () => {
    const { models } = plan([left, { ...right, center: [0.62, 0.72, 0], floorY: 0.31, rotationY: 0 }], false);
    expect(models).toHaveLength(1);
    expect(models![0]!.additionalPlacements?.[0]?.heightMeters).toBeCloseTo(0.41);
    expect(models![0]!.additionalPlacements?.[0]?.position).toEqual([0.62, 0.31, 0]);
  });
});
