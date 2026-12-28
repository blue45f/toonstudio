import { describe, expect, it } from "vitest";

import { planStageCafeSeating } from "./studio-stage-cafe-seating";
import type { StageCafeFixture } from "./studio-stage-seat-fixtures";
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

describe("낮은 작업 의자", () => {
  const workshop = { ...stool, kind: "caster-wheel-bench" } as const;
  const place = (seats: readonly StageSeatSupport[], existing: readonly StageCafeFixture[] = []) =>
    planStageCafeSeating({ seats, existing, table: false, stool: "caster-wheel-bench", profile: "mobile" });

  it("한 파일의 두 복제본에 서로 다른 방석 높이와 회전 방향을 적용한다", () => {
    const second = { ...right, center: [0.62, 0.765, 0] as const, floorY: 0.3 };
    const result = place([left, second]);
    expect(result.models).toHaveLength(1);
    const spec = result.models![0];
    expect(spec.entry).toMatchObject({
      id: "caster-wheel-bench", rightsLicenseTier: "CC BY 4.0", attribution: expect.stringContaining("CC BY 4.0"),
    });
    expect(spec.entry.furnitureHeightMeters).toBeCloseTo(0.43 * 0.445 / 0.4427, 7);
    expect(spec.positionOffset?.[0]).toBeCloseTo(-0.62 - 0.02118855 * 0.43 / 0.4427, 7);
    expect(spec.positionOffset?.[1]).toBe(0);
    expect(spec.rotationYRadians).toBe(left.rotationY);
    const extra = spec.additionalPlacements?.[0];
    expect(extra?.heightMeters).toBeCloseTo(0.465 * 0.445 / 0.4427, 7);
    expect(extra?.position[0]).toBeCloseTo(0.62 + 0.02118855 * 0.465 / 0.4427, 7);
    expect(extra?.position[1]).toBe(0.3);
    expect(extra?.rotationYRadians).toBe(right.rotationY);
    expect(Object.keys(extra ?? {}).sort()).toEqual(["heightMeters", "position", "rotationYRadians"]);
  });

  it("이미 놓인 의자는 종류와 무관하게 유지하고 찻상과 다른 이용 조건의 파일은 따로 가져온다", () => {
    const other: StageCafeFixture = { ...stool, position: [0.62, 0, 0], heightMeters: 0.465 };
    expect(place([left], [stool]).reason).toBe("already");
    expect(plan([left], false, [workshop]).reason).toBe("already");
    expect(place(pair, [stool]).models).toMatchObject([{ entry: { id: "caster-wheel-bench" }, rotationYRadians: right.rotationY }]);
    expect(place(pair, [stool]).models?.[0].additionalPlacements).toBeUndefined();
    expect(plan(pair, true, [workshop]).models?.map(spec => spec.entry.id)).toEqual(["webtoon-linden-stool", "webtoon-linden-tea"]);
    expect(plan(pair, true, [workshop, other]).models?.map(spec => spec.entry.id)).toEqual(["webtoon-linden-tea"]);
    expect(plan(pair, true, [workshop, other, table]).reason).toBe("already");
    expect(place(pair, [workshop, stool]).reason).toBe("occupied");
    expect(plan(pair, true, [{ ...workshop, heightMeters: 0.3 }]).reason).toBe("occupied");
  });

  it("세 다리가 넓게 벌어진 범위와 기존 청자빛 의자의 반지름을 따로 계산한다", () => {
    const near = { ...right, center: [-0.18, 0.465, 0] as const };
    expect(place([left, near]).models).toHaveLength(1);
    expect(plan([left, near], false).reason).toBe("overlap");
    expect(place([left, near], [stool]).reason).toBe("overlap");
    expect(place([left, { ...near, center: [-0.21, 0.465, 0] }]).reason).toBe("overlap");
  });
});
