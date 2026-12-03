/**
 * 리퀴파이 효과 양(Procreate Adjust 의 Amount) 시험.
 *
 * 공개 설명("Drag it to the left to reduce the strength of the effect you've applied")을 기능으로 보고:
 * 효과 양은 받은 기준 필드를 그 비율로 두는지(0 이면 변위 없음, 1 이면 그대로, 입력은 그대로), 0 % 에서는
 * 굽지 않고 원본으로 돌아가는지, Worker 요청 검증이 새 모드를 받는지, 세션 이력의 메모리 한도가 효과 양
 * 기준 필드까지 세되 여러 상태가 함께 쥔 필드는 한 번만 세는지, 변위가 0 인 효과 양 상태에서도 다시
 * 올릴 수 있게 보정을 여는지 본다.
 */
import { describe, expect, it } from "vitest";

import { buildLiquifyDisplacementField } from "../studio-liquify";
import { assertStudioLiquifyRequest } from "../studio-liquify-worker-protocol";
import {
  planStudioLiquifySessionRun,
  refineStudioLiquifySessionField,
  studioLiquifyFieldHasDisplacement,
} from "./studio-liquify-session-field";
import {
  STUDIO_LIQUIFY_SESSION_HISTORY_CELL_BUDGET,
  pushStudioLiquifySession,
} from "./studio-liquify-session-history";
import { STUDIO_LIQUIFY_SESSION_REFINE_MODES } from "./studio-liquify-session-state";
import { studioLiquifySessionCanRefine } from "../studio-cuttoon-edit/studio-host-liquify-session-store";

import type { LiquifyDisplacementField } from "../studio-liquify";
import type { StudioLiquifyRefinementSession } from "./studio-liquify-session-state";

const SIZE = 320;

function pushStroke(y = 160): LiquifyDisplacementField {
  const field = buildLiquifyDisplacementField(
    [{ x: 100, y }, { x: 160, y }, { x: 220, y }],
    80,
    0.5,
    SIZE,
    SIZE,
    { mode: "push" },
  );
  if (!field) throw new Error("stroke field expected");
  return field;
}

function adjust(field: LiquifyDisplacementField, amount: number): LiquifyDisplacementField | null {
  return refineStudioLiquifySessionField(field, { mode: "adjust", amount, radiusPx: 80 }, SIZE, SIZE);
}

describe("리퀴파이 효과 양 필드", () => {
  it("기준 필드를 비율로 두고 0 이면 변위가 없으며 1 이면 그대로다", () => {
    expect(STUDIO_LIQUIFY_SESSION_REFINE_MODES).toContain("adjust");
    const reference = pushStroke();
    const copy = reference.dx.slice();
    const half = adjust(reference, 0.5)!;
    let compared = 0;
    for (let index = 0; index < reference.dx.length; index += 1) {
      const value = reference.dx[index]!;
      if (Math.abs(value) < 1) continue;
      expect(half.dx[index]).toBeCloseTo(value * 0.5, 5);
      compared += 1;
    }
    expect(compared).toBeGreaterThan(100);
    expect(studioLiquifyFieldHasDisplacement(adjust(reference, 0)!)).toBe(false);
    const full = adjust(reference, 1)!;
    expect(full).not.toBe(reference);
    expect(Array.from(full.dx)).toEqual(Array.from(reference.dx));
    expect(Array.from(full.dy)).toEqual(Array.from(reference.dy));
    expect(reference.dx).toEqual(copy);
  });

  it("범위 밖 비율은 0..1 로 자르고 숫자가 아니거나 캔버스가 비정상이면 고치지 않는다", () => {
    const reference = pushStroke();
    expect(Array.from(adjust(reference, 1.6)!.dx)).toEqual(Array.from(reference.dx));
    expect(studioLiquifyFieldHasDisplacement(adjust(reference, -0.4)!)).toBe(false);
    expect(adjust(reference, Number.NaN)).toBeNull();
    expect(refineStudioLiquifySessionField(reference, { mode: "adjust", amount: 0.5, radiusPx: 80 }, 0, SIZE))
      .toBeNull();
  });

  it("0 % 는 굽지 않고 원본으로 돌아갈 빈 세션 필드를 돌려주고, 그 사이 값은 그 필드로 굽는다", () => {
    const run = (amount: number) => planStudioLiquifySessionRun({
      field: pushStroke(),
      isStroke: false,
      returnField: false,
      refine: { mode: "adjust", amount, radiusPx: 80 },
      canvasWidth: SIZE,
      canvasHeight: SIZE,
    });
    const zero = run(0);
    expect(zero.applyField).toBeNull();
    expect(zero.hasDisplacement).toBe(false);
    expect(zero.sessionField).toBeDefined();
    const partial = run(0.4);
    expect(partial.hasDisplacement).toBe(true);
    expect(partial.applyField).toBe(partial.sessionField);
  });

  it("Worker 요청 검증은 효과 양 모드를 받고 비율이 숫자가 아니면 거른다", () => {
    const pixels = () => ({
      src: { data: new Uint8ClampedArray(16), width: 2, height: 2 },
      dst: { data: new Uint8ClampedArray(16), width: 2, height: 2 },
    });
    const field = (): LiquifyDisplacementField => ({
      originX: 0, originY: 0, width: 1, height: 1, dx: new Float32Array(1), dy: new Float32Array(1),
    });
    expect(() => assertStudioLiquifyRequest({
      ...pixels(), field: field(), refine: { mode: "adjust", amount: 0, radiusPx: 8 },
    })).not.toThrow();
    expect(() => assertStudioLiquifyRequest({
      ...pixels(), field: field(), refine: { mode: "adjust", amount: Number.NaN, radiusPx: 8 },
    })).toThrow();
  });
});

describe("리퀴파이 효과 양 세션", () => {
  const huge = (): LiquifyDisplacementField => ({
    // 셀 수만 보는 판정이라 버퍼는 작게 두고 크기만 한도 가까이로 잡는다.
    ...pushStroke(), width: STUDIO_LIQUIFY_SESSION_HISTORY_CELL_BUDGET / 2 + 1, height: 1,
  });
  const adjusted = (resultSrc: string, reference: LiquifyDisplacementField, amount = 0.5): StudioLiquifyRefinementSession => ({
    pageId: "p1",
    elementId: "img",
    baseSrc: "base",
    resultSrc,
    width: SIZE,
    height: SIZE,
    field: pushStroke(),
    hasDisplacement: amount > 0,
    adjust: { reference, amount },
  });

  it("이력 메모리 한도는 효과 양 기준 필드까지 세되 여러 상태가 함께 쥔 기준은 한 번만 센다", () => {
    const shared = huge();
    let sessions = pushStudioLiquifySession([], adjusted("a", shared));
    sessions = pushStudioLiquifySession(sessions, adjusted("b", shared, 0.3));
    sessions = pushStudioLiquifySession(sessions, adjusted("c", shared, 0.8));
    expect(sessions.map((entry) => entry.resultSrc)).toEqual(["c", "b", "a"]);

    let separate = pushStudioLiquifySession([], adjusted("x", huge()));
    separate = pushStudioLiquifySession(separate, adjusted("y", huge()));
    separate = pushStudioLiquifySession(separate, adjusted("z", huge()));
    expect(separate.map((entry) => entry.resultSrc)).toEqual(["z", "y"]);
  });

  it("변위가 0 인 효과 양 상태도 다시 올릴 수 있게 보정을 열고, 기준이 없는 빈 상태는 닫는다", () => {
    const image = { id: "img", type: "image", src: "base" };
    const zero = adjusted("base", pushStroke(), 0);
    expect(studioLiquifySessionCanRefine([zero], "p1", image)).toBe(true);
    const plain: StudioLiquifyRefinementSession = { ...zero, adjust: undefined };
    expect(studioLiquifySessionCanRefine([plain], "p1", image)).toBe(false);
  });
});
