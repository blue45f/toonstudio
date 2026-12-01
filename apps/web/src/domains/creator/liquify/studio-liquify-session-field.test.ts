import { describe, expect, it } from "vitest";

import { applyLiquifyDisplacement, buildLiquifyDisplacementField } from "../studio-liquify";
import { assertStudioLiquifyRequest, studioLiquifyRequestExpectsField } from "../studio-liquify-worker-protocol";
import {
  STUDIO_LIQUIFY_REFINE_I18N_EN,
  STUDIO_LIQUIFY_REFINE_I18N_KO,
} from "./studio-liquify-refine-i18n";
import {
  composeStudioLiquifyDisplacementFields,
  planStudioLiquifySessionRun,
  refineStudioLiquifySessionField,
  studioLiquifyFieldHasDisplacement,
} from "./studio-liquify-session-field";
import {
  STUDIO_LIQUIFY_SESSION_HISTORY_CELL_BUDGET,
  STUDIO_LIQUIFY_SESSION_HISTORY_LIMIT,
  pushStudioLiquifySession,
} from "./studio-liquify-session-history";
import {
  findStudioLiquifySession,
  studioLiquifySessionCanRefine,
} from "../studio-cuttoon-edit/studio-host-liquify-session-store";

import type { LiquifyDisplacementField } from "../studio-liquify";
import type { StudioLiquifyRefinementSession } from "./studio-liquify-session-state";
import type { StudioImageDataLike } from "../studio-filters";

const SIZE = 320;
/** 기본 패널 반경 80px 의 밀기 획(캔버스 = 자연 px). */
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

function peak(field: LiquifyDisplacementField): number {
  let max = 0;
  for (let index = 0; index < field.dx.length; index += 1) {
    max = Math.max(max, Math.hypot(field.dx[index] ?? 0, field.dy[index] ?? 0));
  }
  return max;
}

/** 이웃 셀 변위 차의 제곱합 — 필드가 얼마나 울퉁불퉁한지. */
function roughness(field: LiquifyDisplacementField): number {
  let sum = 0;
  for (let row = 0; row < field.height; row += 1) {
    for (let column = 1; column < field.width; column += 1) {
      const a = row * field.width + column;
      sum += ((field.dx[a] ?? 0) - (field.dx[a - 1] ?? 0)) ** 2 + ((field.dy[a] ?? 0) - (field.dy[a - 1] ?? 0)) ** 2;
    }
  }
  return sum;
}

function stripes(): StudioImageDataLike {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const index = (y * SIZE + x) * 4;
      const value = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0 ? 30 : 220;
      data.set([value, value, value, 255], index);
    }
  }
  return { data, width: SIZE, height: SIZE };
}

function bake(field: LiquifyDisplacementField): StudioImageDataLike {
  const src = stripes();
  const dst = { data: new Uint8ClampedArray(src.data), width: SIZE, height: SIZE };
  applyLiquifyDisplacement(src, dst, field);
  return dst;
}

function changedChannels(a: StudioImageDataLike, b: StudioImageDataLike, threshold: number): number {
  let count = 0;
  for (let index = 0; index < a.data.length; index += 1) {
    if (Math.abs((a.data[index] ?? 0) - (b.data[index] ?? 0)) >= threshold) count += 1;
  }
  return count;
}

describe("liquify session smooth", () => {
  it("visibly flattens a default-size warp in one press at 50%", () => {
    const field = pushStroke();
    const smoothed = refineStudioLiquifySessionField(field, { mode: "smooth", amount: 0.5, radiusPx: 80 }, SIZE, SIZE);
    expect(smoothed).not.toBeNull();
    // 3×3 평균은 한 번에 피크를 몇 % 도 못 줄였다. 브러시 크기 커널은 눈에 띄게 편다.
    expect(peak(smoothed!)).toBeLessThan(peak(field) * 0.85);
    expect(roughness(smoothed!)).toBeLessThan(roughness(field) * 0.6);
    const before = bake(field);
    const after = bake(smoothed!);
    expect(changedChannels(before, after, 8)).toBeGreaterThan(2_000);
  });

  it("spreads past the original field rectangle within the canvas", () => {
    const field = pushStroke();
    const smoothed = refineStudioLiquifySessionField(field, { mode: "smooth", amount: 1, radiusPx: 80 }, SIZE, SIZE)!;
    expect(smoothed.originX).toBeLessThanOrEqual(field.originX);
    expect(smoothed.originX + smoothed.width).toBeGreaterThanOrEqual(field.originX + field.width);
    expect(smoothed.originX).toBeGreaterThanOrEqual(0);
    expect(smoothed.originX + smoothed.width).toBeLessThanOrEqual(SIZE);
  });

  it("never grows the peak and converges toward a flat field over repeated presses", () => {
    let field = pushStroke();
    const start = peak(field);
    for (let press = 0; press < 6; press += 1) {
      const next = refineStudioLiquifySessionField(field, { mode: "smooth", amount: 1, radiusPx: 80 }, SIZE, SIZE)!;
      expect(peak(next)).toBeLessThanOrEqual(peak(field) + 1e-4);
      field = next;
    }
    expect(peak(field)).toBeLessThan(start * 0.5);
  });
});

describe("liquify session reconstruct", () => {
  it("scales displacement by the strength and reaches the original exactly at 100%", () => {
    const field = pushStroke();
    const half = refineStudioLiquifySessionField(field, { mode: "reconstruct", amount: 0.5, radiusPx: 80 }, SIZE, SIZE)!;
    expect(peak(half)).toBeCloseTo(peak(field) * 0.5, 1);
    const full = refineStudioLiquifySessionField(field, { mode: "reconstruct", amount: 1, radiusPx: 80 }, SIZE, SIZE)!;
    expect(studioLiquifyFieldHasDisplacement(full)).toBe(false);
  });

  it("does nothing at zero strength and leaves the input field untouched", () => {
    const field = pushStroke();
    const copy = field.dx.slice();
    expect(refineStudioLiquifySessionField(field, { mode: "reconstruct", amount: 0, radiusPx: 80 }, SIZE, SIZE))
      .toBeNull();
    refineStudioLiquifySessionField(field, { mode: "smooth", amount: 1, radiusPx: 80 }, SIZE, SIZE);
    expect(field.dx).toEqual(copy);
  });
});

describe("liquify session composition", () => {
  it("reproduces two sequential bakes far better than adding the fields", () => {
    const first = pushStroke(150);
    const second = pushStroke(170);
    const sequential = (() => {
      const once = bake(first);
      const dst = { data: new Uint8ClampedArray(once.data), width: SIZE, height: SIZE };
      applyLiquifyDisplacement(once, dst, second);
      return dst;
    })();
    const composed = composeStudioLiquifyDisplacementFields(first, second, SIZE, SIZE)!;
    const summed: LiquifyDisplacementField = { ...composed, dx: composed.dx.slice(), dy: composed.dy.slice() };
    summed.dx.fill(0);
    summed.dy.fill(0);
    for (const part of [first, second]) {
      for (let row = 0; row < part.height; row += 1) {
        for (let column = 0; column < part.width; column += 1) {
          const from = row * part.width + column;
          const to = (part.originY - summed.originY + row) * summed.width + (part.originX - summed.originX + column);
          summed.dx[to] = (summed.dx[to] ?? 0) + (part.dx[from] ?? 0);
          summed.dy[to] = (summed.dy[to] ?? 0) + (part.dy[from] ?? 0);
        }
      }
    }
    // 단일 재표본과 두 번 재표본의 차이(경계 몇 px)만 남는다. 단순 합은 줄무늬가 크게 어긋난다.
    const composedError = changedChannels(bake(composed), sequential, 48);
    expect(composedError).toBeLessThan(changedChannels(bake(summed), sequential, 48) / 4);
    expect(composedError).toBeLessThan(SIZE * SIZE * 4 * 0.005);
  });
});

describe("liquify session run plan (Worker and direct share it)", () => {
  it("bakes a stroke with its own field and returns the composed session field", () => {
    const accumulate = pushStroke(150);
    const stroke = pushStroke(170);
    const plan = planStudioLiquifySessionRun({
      field: stroke, isStroke: true, returnField: true, accumulate, canvasWidth: SIZE, canvasHeight: SIZE,
    });
    expect(plan.applyField).toBe(stroke);
    expect(plan.composed).toBe(true);
    expect(plan.hasDisplacement).toBe(true);
    expect(plan.sessionField).not.toBe(stroke);
  });

  it("keeps the legacy stroke and field responses when no session option is set", () => {
    const stroke = pushStroke();
    expect(planStudioLiquifySessionRun({
      field: stroke, isStroke: true, returnField: false, canvasWidth: SIZE, canvasHeight: SIZE,
    })).toEqual({ applyField: stroke });
    expect(planStudioLiquifySessionRun({
      field: stroke, isStroke: false, returnField: false, canvasWidth: SIZE, canvasHeight: SIZE,
    })).toEqual({ applyField: stroke });
  });

  it("skips baking when reconstruct removes every displacement", () => {
    const plan = planStudioLiquifySessionRun({
      field: pushStroke(),
      isStroke: false,
      returnField: false,
      refine: { mode: "reconstruct", amount: 1, radiusPx: 80 },
      canvasWidth: SIZE,
      canvasHeight: SIZE,
    });
    expect(plan.applyField).toBeNull();
    expect(plan.hasDisplacement).toBe(false);
    expect(plan.sessionField).toBeDefined();
  });
});

describe("liquify session protocol", () => {
  const pixels = () => ({
    src: { data: new Uint8ClampedArray(16), width: 2, height: 2 },
    dst: { data: new Uint8ClampedArray(16), width: 2, height: 2 },
  });
  const field = (): LiquifyDisplacementField => ({
    originX: 0, originY: 0, width: 1, height: 1, dx: new Float32Array(1), dy: new Float32Array(1),
  });
  const stroke = { points: [{ x: 0, y: 0 }], radiusPx: 4, strength: 0.5 };

  it("accepts session options only in their valid shapes", () => {
    expect(() => assertStudioLiquifyRequest({ ...pixels(), stroke, returnField: true, accumulate: field() }))
      .not.toThrow();
    expect(() => assertStudioLiquifyRequest({ ...pixels(), stroke, accumulate: field() })).toThrow();
    expect(() => assertStudioLiquifyRequest({
      ...pixels(), field: field(), refine: { mode: "smooth", amount: 0.5, radiusPx: 8 },
    })).not.toThrow();
    expect(() => assertStudioLiquifyRequest({
      ...pixels(), field: field(), refine: { mode: "blur", amount: 0.5, radiusPx: 8 },
    })).toThrow();
  });

  it("expects a returned field only for session requests", () => {
    expect(studioLiquifyRequestExpectsField({ ...pixels(), stroke })).toBe(false);
    expect(studioLiquifyRequestExpectsField({ ...pixels(), stroke, returnField: true })).toBe(true);
    expect(studioLiquifyRequestExpectsField({ ...pixels(), field: field() })).toBe(false);
    expect(studioLiquifyRequestExpectsField({
      ...pixels(), field: field(), refine: { mode: "reconstruct", amount: 1, radiusPx: 4 },
    })).toBe(true);
  });
});

describe("liquify session history", () => {
  const session = (resultSrc: string, elementId = "img"): StudioLiquifyRefinementSession => ({
    pageId: "p1",
    elementId,
    baseSrc: "base",
    resultSrc,
    width: SIZE,
    height: SIZE,
    field: pushStroke(),
    hasDisplacement: true,
  });
  const image = (src: string, id = "img") => ({ id, type: "image", src });

  it("finds the state an undo returns to, so a mis-pressed smooth does not lose reconstruct", () => {
    let sessions = pushStudioLiquifySession([], session("after-stroke"));
    sessions = pushStudioLiquifySession(sessions, session("after-smooth"));
    expect(studioLiquifySessionCanRefine(sessions, "p1", image("after-smooth"))).toBe(true);
    // 실행 취소로 요소 src 가 획 직후 결과로 돌아가면 그 세션 상태를 다시 쓴다.
    expect(findStudioLiquifySession(sessions, "p1", image("after-stroke"))?.resultSrc).toBe("after-stroke");
    expect(studioLiquifySessionCanRefine(sessions, "p1", image("other-edit"))).toBe(false);
    expect(studioLiquifySessionCanRefine(sessions, "p1", image("after-stroke", "other-element"))).toBe(false);
    expect(studioLiquifySessionCanRefine(sessions, "p2", image("after-smooth"))).toBe(false);
  });

  it("dedupes the same result and keeps a bounded history", () => {
    let sessions: readonly StudioLiquifyRefinementSession[] = [];
    for (let index = 0; index < STUDIO_LIQUIFY_SESSION_HISTORY_LIMIT + 3; index += 1) {
      sessions = pushStudioLiquifySession(sessions, session(`r${index}`));
    }
    sessions = pushStudioLiquifySession(sessions, session(`r${STUDIO_LIQUIFY_SESSION_HISTORY_LIMIT + 2}`));
    expect(sessions).toHaveLength(STUDIO_LIQUIFY_SESSION_HISTORY_LIMIT);
    expect(new Set(sessions.map((entry) => entry.resultSrc)).size).toBe(sessions.length);
  });

  it("keeps only the newest state when earlier fields would exceed the memory budget", () => {
    const huge = (resultSrc: string): StudioLiquifyRefinementSession => ({
      ...session(resultSrc),
      // 셀 수만 보는 판정이라 버퍼는 작게 두고 크기만 한도 가까이로 잡는다.
      field: { ...pushStroke(), width: STUDIO_LIQUIFY_SESSION_HISTORY_CELL_BUDGET / 2 + 1, height: 1 },
    });
    let sessions = pushStudioLiquifySession([], huge("a"));
    sessions = pushStudioLiquifySession(sessions, huge("b"));
    sessions = pushStudioLiquifySession(sessions, huge("c"));
    expect(sessions.map((entry) => entry.resultSrc)).toEqual(["c", "b"]);
  });
});

describe("liquify refine i18n", () => {
  it("registers the same non-empty keys in ko and en", () => {
    expect(Object.keys(STUDIO_LIQUIFY_REFINE_I18N_EN).sort()).toEqual(Object.keys(STUDIO_LIQUIFY_REFINE_I18N_KO).sort());
    for (const text of [...Object.values(STUDIO_LIQUIFY_REFINE_I18N_KO), ...Object.values(STUDIO_LIQUIFY_REFINE_I18N_EN)]) {
      expect(text.trim()).not.toBe("");
    }
  });
});
