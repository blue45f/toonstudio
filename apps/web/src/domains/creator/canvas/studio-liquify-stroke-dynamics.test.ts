/**
 * 리퀴파이 흐트러짐(Procreate Distortion)·관성(Momentum) 시험.
 *
 * 공개 설명(흐트러짐: 효과에 혼돈을 더해 더 꼬이고 들쭉날쭉하게, 관성: 손을 뗀 뒤에도 효과가 이어져 획을 지나친
 * 듯이)을 기능으로 보고: 0 이면 dab 계획·변위 필드가 그대로인지, 관성 dab 이 나가던 방향으로 줄어드는 세기로
 * 이어지는지(한 점 찍기는 제자리, 밀기 계열 한 점은 없음), dab×셀 한도와 굽기 영역이 관성 거리를 세는지,
 * 흐트러짐이 밀기 크기는 두고 방향만 ±90° 안에서 돌리는지, 오므리기에 비틀림(접선 성분)을 더하는지, 같은 획은
 * 같고 시작점이 다르면 무늬가 다른지, 해상도를 바꿔도 같은 무늬인지, Worker 요청 검증이 두 값을 거르는지 본다.
 */
import { describe, expect, it } from "vitest";

import {
  LIQUIFY_DISTORTION_MAX_TURN,
  LIQUIFY_DISTORTION_MAX_TWIST,
  liquifyDistortionNoise,
  liquifyExitDirection,
} from "../liquify/studio-liquify-stroke-dynamics";
import {
  LIQUIFY_MAX_DAB_CELL_VISITS,
  buildLiquifyDisplacementField,
  planLiquifyBrushDabs,
  type LiquifyPixelPoint,
} from "../studio-liquify";
import { planLiquifyStrokeRasterRegion } from "../studio-liquify-browser";
import { LIQUIFY_MOMENTUM_MAX_RADII, liquifyMomentumReachPx } from "../studio-liquify-contract";
import { assertStudioLiquifyRequest } from "../studio-liquify-worker-protocol";

const LINE: readonly LiquifyPixelPoint[] = [{ x: 20, y: 50 }, { x: 50, y: 50 }, { x: 80, y: 50 }];

describe("리퀴파이 관성", () => {
  it("관성·흐트러짐이 0 이거나 없으면 dab 계획과 변위 필드가 이전과 같다", () => {
    for (const mode of ["push", "pinch", "twirl-clockwise", "edge"] as const) {
      const base = planLiquifyBrushDabs(LINE, 10, 0.8, { mode });
      expect(planLiquifyBrushDabs(LINE, 10, 0.8, { mode, momentum: 0, distortion: 0 })).toEqual(base);
      expect(base.dabs.every((dab) => dab.twist === undefined)).toBe(true);
      const field = buildLiquifyDisplacementField(LINE, 10, 0.8, 120, 100, { mode })!;
      const same = buildLiquifyDisplacementField(LINE, 10, 0.8, 120, 100, { mode, momentum: 0, distortion: 0 })!;
      expect(Array.from(same.dx)).toEqual(Array.from(field.dx));
      expect(Array.from(same.dy)).toEqual(Array.from(field.dy));
    }
  });

  it("밀기는 손을 뗀 뒤 나가던 방향으로 반경 3배 × 관성 거리까지 같은 간격 dab 을 세기를 줄이며 잇는다", () => {
    const base = planLiquifyBrushDabs(LINE, 10, 1, { mode: "push" });
    const plan = planLiquifyBrushDabs(LINE, 10, 1, { mode: "push", momentum: 1 });
    const extra = plan.dabs.slice(base.dabs.length);
    // 간격 = 반경 × 0.35 = 3.5px, 거리 30px → 9개(간격 30/9).
    expect(extra).toHaveLength(9);
    expect(plan.dabs.slice(0, base.dabs.length)).toEqual(base.dabs);
    const last = base.dabs.at(-1)!;
    extra.forEach((dab, index) => {
      const k = index + 1;
      expect(dab.x).toBeCloseTo(80 + (30 / 9) * k, 9);
      expect(dab.y).toBe(50);
      expect(dab.previousX).toBeCloseTo(dab.x - 30 / 9, 9);
      expect(dab.strength).toBeCloseTo(last.strength * (1 - k / 10), 12);
      expect(dab.moveX).toBeCloseTo((30 / 9) * dab.strength, 12);
      expect(dab.moveY).toBe(0);
      expect(dab.radius).toBe(last.radius);
    });
    expect(planLiquifyBrushDabs(LINE, 10, 1, { mode: "push", momentum: 0.5 }).dabs.length - base.dabs.length)
      .toBe(Math.ceil(15 / 3.5));
    expect(LIQUIFY_MOMENTUM_MAX_RADII).toBe(3);
    expect(liquifyMomentumReachPx(10, 1)).toBe(30);
    expect(liquifyMomentumReachPx(10, 2)).toBe(30);
    expect(liquifyMomentumReachPx(10, undefined)).toBe(0);
    expect(liquifyMomentumReachPx(10, Number.NaN)).toBe(0);
  });

  it("나가는 방향은 끝에서 반경만큼 거슬러 잰 방향이라 끝에서 꺾인 획은 꺾인 쪽으로 이어진다", () => {
    const bent: LiquifyPixelPoint[] = [{ x: 20, y: 80 }, { x: 60, y: 80 }, { x: 60, y: 40 }];
    expect(liquifyExitDirection(bent, 10)).toEqual([0, -1]);
    expect(liquifyExitDirection([{ x: 3, y: 4 }], 10)).toBeNull();
    const base = planLiquifyBrushDabs(bent, 10, 1, { mode: "pinch" });
    const extra = planLiquifyBrushDabs(bent, 10, 1, { mode: "pinch", momentum: 1 }).dabs.slice(base.dabs.length);
    expect(extra.length).toBeGreaterThan(0);
    expect(extra.every((dab) => Math.abs(dab.x - 60) < 1e-9 && dab.y < 40 && dab.moveX === 0)).toBe(true);
  });

  it("한 점 찍기는 부풀리기 같은 방식이면 제자리에서 이어 가고 밀기 계열은 그대로 없다", () => {
    const tap = [{ x: 40, y: 40 }];
    const plan = planLiquifyBrushDabs(tap, 10, 0.6, { mode: "bloat", momentum: 1 });
    expect(plan.dabs).toHaveLength(1 + 9);
    expect(plan.dabs.every((dab) => dab.x === 40 && dab.y === 40)).toBe(true);
    for (let index = 1; index < plan.dabs.length; index += 1) {
      expect(plan.dabs[index]!.strength).toBeLessThan(plan.dabs[index - 1]!.strength);
    }
    expect(planLiquifyBrushDabs(tap, 10, 0.6, { mode: "push", momentum: 1 }).dabs).toEqual([]);
  });

  it("관성 dab 도 dab×셀 한도를 세고, 변위 필드와 굽기 영역은 관성 거리까지 넓어진다", () => {
    const long = [{ x: 0, y: 0 }, { x: 6_650, y: 0 }];
    expect(planLiquifyBrushDabs(long, 1_000, 1, { mode: "push" }).complete).toBe(true);
    const capped = planLiquifyBrushDabs(long, 1_000, 1, { mode: "push", momentum: 1 });
    expect(capped.complete).toBe(false);
    expect(capped.dabs).toEqual([]);
    expect(capped.estimatedCellVisits).toBeGreaterThan(LIQUIFY_MAX_DAB_CELL_VISITS);

    const plain = buildLiquifyDisplacementField(LINE, 10, 1, 200, 100, { mode: "push" })!;
    const carried = buildLiquifyDisplacementField(LINE, 10, 1, 200, 100, { mode: "push", momentum: 1 })!;
    expect(plain.originX + plain.width).toBeLessThanOrEqual(92);
    expect(carried.originX + carried.width).toBeGreaterThanOrEqual(120);
    let beyond = 0;
    for (let y = 0; y < carried.height; y += 1) {
      for (let x = 0; x < carried.width; x += 1) {
        if (carried.originX + x > 95 && carried.dx[y * carried.width + x]! > 0.01) beyond += 1;
      }
    }
    expect(beyond).toBeGreaterThan(0);

    const middle = [{ x: 180, y: 150 }, { x: 240, y: 150 }];
    const region = planLiquifyStrokeRasterRegion(middle, 10, 400, 300);
    const wide = planLiquifyStrokeRasterRegion(middle, 10, 400, 300, 1);
    expect(wide.x).toBe(region.x - 30);
    expect(wide.y).toBe(region.y - 30);
    expect(wide.x + wide.width).toBe(region.x + region.width + 30);
    expect(wide.y + wide.height).toBe(region.y + region.height + 30);
    expect(planLiquifyStrokeRasterRegion(middle, 10, 400, 300, 0)).toEqual(region);
  });
});

describe("리퀴파이 흐트러짐", () => {
  it("값 잡음은 −1..1 안에서 매끄럽게 바뀌고 결정적이다", () => {
    let previous = liquifyDistortionNoise(0, 7);
    for (let step = 1; step <= 400; step += 1) {
      const value = liquifyDistortionNoise(step * 0.01, 7);
      expect(Math.abs(value)).toBeLessThanOrEqual(1);
      expect(Math.abs(value - previous)).toBeLessThan(0.1);
      previous = value;
    }
    expect(liquifyDistortionNoise(1.234, 7)).toBe(liquifyDistortionNoise(1.234, 7));
    expect(liquifyDistortionNoise(1.234, 7)).not.toBe(liquifyDistortionNoise(1.234, 8));
  });

  it("밀기 dab 의 이동 크기는 두고 방향만 ±90° 안에서 돌리며 비틀림 각을 단다", () => {
    const stroke = [{ x: 20, y: 60 }, { x: 140, y: 60 }];
    const base = planLiquifyBrushDabs(stroke, 10, 0.8, { mode: "push" });
    const plan = planLiquifyBrushDabs(stroke, 10, 0.8, { mode: "push", distortion: 1 });
    expect(plan.dabs).toHaveLength(base.dabs.length);
    let turned = 0;
    plan.dabs.forEach((dab, index) => {
      const before = base.dabs[index]!;
      expect(dab.x).toBe(before.x);
      expect(dab.strength).toBe(before.strength);
      expect(Math.hypot(dab.moveX, dab.moveY)).toBeCloseTo(Math.hypot(before.moveX, before.moveY), 9);
      const angle = Math.atan2(dab.moveY, dab.moveX);
      expect(Math.abs(angle)).toBeLessThanOrEqual(LIQUIFY_DISTORTION_MAX_TURN + 1e-9);
      if (Math.abs(angle) > Math.PI / 36) turned += 1;
      expect(Math.abs(dab.twist!)).toBeLessThanOrEqual(LIQUIFY_DISTORTION_MAX_TWIST * dab.strength + 1e-12);
    });
    expect(turned).toBeGreaterThan(plan.dabs.length / 4);
    expect(new Set(plan.dabs.map((dab) => Math.sign(dab.twist!))).size).toBe(2);
  });

  it("오므리기에 비틀림(접선 성분)을 더하고, 같은 획은 같고 시작점이 다르면 무늬가 다르다", () => {
    // 한 점 찍기 오므리기는 dab 중심 쪽으로만 당겨 접선 성분이 없다. 이 시작점은 잡음이 큰 비틀림(약 40°)을 준다.
    const tap: readonly LiquifyPixelPoint[] = [{ x: 40, y: 50 }];
    const center = tap[0]!;
    const swirl = (field: NonNullable<ReturnType<typeof buildLiquifyDisplacementField>>) => {
      let tangential = 0;
      let radial = 0;
      for (let y = 0; y < field.height; y += 1) {
        for (let x = 0; x < field.width; x += 1) {
          const offsetX = field.originX + x - center.x;
          const offsetY = field.originY + y - center.y;
          const index = y * field.width + x;
          tangential += Math.abs(offsetX * field.dy[index]! - offsetY * field.dx[index]!);
          radial += Math.abs(offsetX * field.dx[index]! + offsetY * field.dy[index]!);
        }
      }
      return { tangential, radial };
    };
    const [dab] = planLiquifyBrushDabs(tap, 12, 1, { mode: "pinch", distortion: 1 }).dabs;
    expect(Math.abs(dab!.twist!)).toBeGreaterThan(0.5);
    const plain = swirl(buildLiquifyDisplacementField(tap, 12, 1, 120, 100, { mode: "pinch" })!);
    expect(plain.tangential).toBeLessThan(plain.radial * 1e-6);
    const twisted = buildLiquifyDisplacementField(tap, 12, 1, 120, 100, { mode: "pinch", distortion: 1 })!;
    const swirled = swirl(twisted);
    expect(swirled.tangential).toBeGreaterThan(swirled.radial * 0.5);
    const again = buildLiquifyDisplacementField(tap, 12, 1, 120, 100, { mode: "pinch", distortion: 1 })!;
    expect(Array.from(again.dx)).toEqual(Array.from(twisted.dx));

    const stroke: readonly LiquifyPixelPoint[] = [{ x: 30, y: 50 }, { x: 90, y: 50 }];
    const twists = (points: readonly LiquifyPixelPoint[]) =>
      planLiquifyBrushDabs(points, 12, 1, { mode: "pinch", distortion: 1 }).dabs.map((entry) => entry.twist);
    expect(twists([{ x: 30, y: 70 }, { x: 90, y: 70 }])).not.toEqual(twists(stroke));
  });

  it("호 길이를 반경 단위로 재므로 좌표·반경을 두 배로 키운 같은 획은 같은 비틀림·방향을 받는다", () => {
    const stroke = [{ x: 20, y: 30 }, { x: 70, y: 45 }, { x: 110, y: 20 }];
    const doubled = stroke.map((point) => ({ x: point.x * 2, y: point.y * 2 }));
    const small = planLiquifyBrushDabs(stroke, 8, 0.7, { mode: "push", distortion: 0.8 });
    const large = planLiquifyBrushDabs(doubled, 16, 0.7, { mode: "push", distortion: 0.8 });
    expect(large.dabs).toHaveLength(small.dabs.length);
    small.dabs.forEach((dab, index) => {
      const twin = large.dabs[index]!;
      expect(twin.twist).toBeCloseTo(dab.twist!, 9);
      expect(Math.atan2(twin.moveY, twin.moveX)).toBeCloseTo(Math.atan2(dab.moveY, dab.moveX), 9);
    });
  });

  it("Worker 요청 검증은 유한한 흐트러짐·관성만 받는다", () => {
    const pixels = () => ({
      src: { data: new Uint8ClampedArray(16), width: 2, height: 2 },
      dst: { data: new Uint8ClampedArray(16), width: 2, height: 2 },
    });
    const stroke = (options: Record<string, unknown>) => ({
      points: [{ x: 0, y: 0 }], radiusPx: 4, strength: 0.5, options,
    });
    expect(() => assertStudioLiquifyRequest({ ...pixels(), stroke: stroke({ distortion: 0.4, momentum: 1 }) })).not.toThrow();
    expect(() => assertStudioLiquifyRequest({ ...pixels(), stroke: stroke({ distortion: Number.NaN }) })).toThrow();
    expect(() => assertStudioLiquifyRequest({ ...pixels(), stroke: stroke({ momentum: "1" }) })).toThrow();
  });
});
