import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  runStudioLiquifyRefinementCommit,
  runStudioLiquifyStrokeCommit,
  type StudioLiquifyCommitDeps,
} from "./studio-host-liquify-session-helpers";
import {
  readStudioLiquifyAdjustAmount,
  setStudioLiquifyAdjustTarget,
} from "../liquify/studio-liquify-adjust-store";
import { holdLiquifyPressure } from "../liquify/studio-liquify-pressure";

import type { StudioLiquifyRefinementSession } from "../liquify/studio-liquify-session-state";
import type { LiquifyDisplacementField } from "../studio-liquify";
import type { StudioLiquifySessionStore } from "./studio-host-liquify-session-store";

const strokeBake = vi.fn();
const refineBake = vi.fn();
let encoded = 0;

vi.mock("../studio-legacy-editor-runtime-helpers", () => ({ createStudioPixelEditCanvas: vi.fn() }));
vi.mock("../project/page-editor-runtime-loaders", () => ({
  loadStudioLiquifyBrowserRuntime: async () => ({
    bakeLiquifyStrokeToCanvasWithField: strokeBake,
    bakeLiquifySessionRefineToCanvas: refineBake,
  }),
  loadStudioPixelEditBrushRuntime: async () => ({
    loadStudioRetouchSourceImage: async () => ({}),
    studioRetouchSourceDimensions: () => ({ width: 100, height: 80 }),
    encodeStudioRetouchCanvasPng: async () => `encoded-${(encoded += 1)}`,
  }),
}));

const field = (value: number): LiquifyDisplacementField => ({
  originX: 0, originY: 0, width: 1, height: 1, dx: new Float32Array([value]), dy: new Float32Array([0]),
});

interface Harness {
  readonly deps: StudioLiquifyCommitDeps;
  readonly element: { id: string; type: "image"; src: string; width: number };
  readonly sessions: () => readonly StudioLiquifyRefinementSession[];
  readonly patchEl: ReturnType<typeof vi.fn>;
}

function harness(patchSucceeds = true): Harness {
  const element = { id: "img", type: "image" as const, src: "original", width: 200 };
  let current: readonly StudioLiquifyRefinementSession[] = [];
  const store: StudioLiquifySessionStore = {
    get sessions() { return current; },
    sessionsRef: {
      get current() { return current; },
      set current(next) { current = next; },
    },
    publish: (next) => { current = next; },
  };
  const patchEl = vi.fn((_id: string, patch: { src?: string }) => {
    if (!patchSucceeds) return false;
    if (patch.src) element.src = patch.src;
    return true;
  });
  const deps = {
    signal: new AbortController().signal,
    elementsRef: { current: [element] },
    surfaceReviewLocked: false,
    isLocked: () => false,
    captureMutationTicket: () => ({}),
    canApplyMutation: () => true,
    isContentMutationLocked: () => false,
    patchEl,
    expectStudioRasterImagePresentation: () => undefined,
    reportFailure: () => undefined,
    radius: 80,
    strength: 50,
    sessionStore: store,
    pageId: () => "p1",
  } as unknown as StudioLiquifyCommitDeps;
  return { deps, element, sessions: () => current, patchEl };
}

const points = [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }];

beforeEach(() => {
  strokeBake.mockReset();
  refineBake.mockReset();
  encoded = 0;
});

afterEach(() => setStudioLiquifyAdjustTarget(1));

describe("liquify session commit helpers", () => {
  it("opens a session from the stroke's source and continues it with the Worker's composed field", async () => {
    const h = harness();
    strokeBake.mockResolvedValueOnce({ canvas: {}, field: field(3), fieldComposed: false, fieldHasDisplacement: true });
    await runStudioLiquifyStrokeCommit(h.deps, "img", points, "push");
    expect(h.sessions()[0]).toMatchObject({ baseSrc: "original", resultSrc: "encoded-1", hasDisplacement: true });
    expect(strokeBake.mock.calls[0]?.[0]).toBeNull();

    strokeBake.mockResolvedValueOnce({ canvas: {}, field: field(5), fieldComposed: true, fieldHasDisplacement: true });
    await runStudioLiquifyStrokeCommit(h.deps, "img", points, "push");
    // 두 번째 획은 첫 세션 누적 필드를 Worker 에 넘기고, 원본은 그대로 첫 획 직전 이미지다.
    expect(strokeBake.mock.calls[1]?.[0]).toBe(h.sessions()[1]?.field);
    expect(h.sessions()[0]).toMatchObject({ baseSrc: "original", resultSrc: "encoded-2" });
  });

  it("펜 필압은 획을 뗄 때 굳힌 규칙대로 점과 옵션에 실려 간다. 굳힌 것이 없으면 필압을 보내지 않는다", async () => {
    const h = harness();
    strokeBake.mockResolvedValue({ canvas: {}, field: field(3), fieldComposed: false, fieldHasDisplacement: true });
    const pressed = [{ x: 0.1, y: 0.5, pressure: 0 }, { x: 0.9, y: 0.5, pressure: 1 }];
    await runStudioLiquifyStrokeCommit({ ...h.deps, pressure: holdLiquifyPressure() }, "img", pressed, "push");
    expect(strokeBake.mock.calls[0]![4]).toEqual([{ x: 10, y: 40, pressure: 0.3 }, { x: 90, y: 40, pressure: 1 }]);
    expect(strokeBake.mock.calls[0]![8]).toMatchObject({ pressureAffectsStrength: true });
    await runStudioLiquifyStrokeCommit(h.deps, "img", pressed, "push");
    expect(strokeBake.mock.calls[1]![4]).toEqual([{ x: 10, y: 40 }, { x: 90, y: 40 }]);
    expect(strokeBake.mock.calls[1]![8]).not.toHaveProperty("pressureAffectsStrength");
  });

  it("restores the session source without baking when reconstruct removes all displacement", async () => {
    const h = harness();
    strokeBake.mockResolvedValueOnce({ canvas: {}, field: field(3), fieldComposed: false, fieldHasDisplacement: true });
    await runStudioLiquifyStrokeCommit(h.deps, "img", points, "push");
    refineBake.mockResolvedValueOnce({ canvas: null, field: field(0), fieldHasDisplacement: false });
    await runStudioLiquifyRefinementCommit(h.deps, "img", "reconstruct");
    expect(refineBake.mock.calls[0]?.[4]).toEqual({ mode: "reconstruct", amount: 0.5, radiusPx: 40 });
    expect(h.element.src).toBe("original");
    expect(h.sessions()[0]).toMatchObject({ resultSrc: "original", hasDisplacement: false });
  });

  it("keeps the earlier state reachable after undoing a refine press", async () => {
    const h = harness();
    strokeBake.mockResolvedValueOnce({ canvas: {}, field: field(3), fieldComposed: false, fieldHasDisplacement: true });
    await runStudioLiquifyStrokeCommit(h.deps, "img", points, "push");
    refineBake.mockResolvedValueOnce({ canvas: {}, field: field(2), fieldHasDisplacement: true });
    await runStudioLiquifyRefinementCommit(h.deps, "img", "smooth");
    expect(h.element.src).toBe("encoded-2");
    h.element.src = "encoded-1"; // 실행 취소
    refineBake.mockResolvedValueOnce({ canvas: null, field: field(0), fieldHasDisplacement: false });
    await runStudioLiquifyRefinementCommit(h.deps, "img", "reconstruct");
    expect(refineBake.mock.calls[1]?.[3]).toEqual(field(3));
    expect(h.element.src).toBe("original");
  });

  it("publishes nothing when patchEl does not apply the stroke", async () => {
    const h = harness(false);
    strokeBake.mockResolvedValueOnce({ canvas: {}, field: field(3), fieldComposed: false, fieldHasDisplacement: true });
    await runStudioLiquifyStrokeCommit(h.deps, "img", points, "push");
    expect(h.patchEl).toHaveBeenCalledOnce();
    expect(h.sessions()).toEqual([]);
    await runStudioLiquifyRefinementCommit(h.deps, "img", "smooth");
    expect(refineBake).not.toHaveBeenCalled();
  });

  it("adjusts the effect amount against one reference so it can drop to 0% and come back", async () => {
    const h = harness();
    strokeBake.mockResolvedValueOnce({ canvas: {}, field: field(3), fieldComposed: false, fieldHasDisplacement: true });
    await runStudioLiquifyStrokeCommit(h.deps, "img", points, "push");
    const reference = h.sessions()[0]!.field;

    setStudioLiquifyAdjustTarget(0.4);
    refineBake.mockResolvedValueOnce({ canvas: {}, field: field(1.2), fieldHasDisplacement: true });
    await runStudioLiquifyRefinementCommit(h.deps, "img", "adjust");
    expect(refineBake.mock.calls[0]?.[3]).toBe(reference);
    expect(refineBake.mock.calls[0]?.[4]).toEqual({ mode: "adjust", amount: 0.4, radiusPx: 40 });
    expect(h.element.src).toBe("encoded-2");
    expect(readStudioLiquifyAdjustAmount("encoded-2")).toBe(0.4);

    // 0% 는 원본으로 돌아가도 기준을 쥔 채라 다시 올릴 수 있다.
    setStudioLiquifyAdjustTarget(0);
    refineBake.mockResolvedValueOnce({ canvas: null, field: field(0), fieldHasDisplacement: false });
    await runStudioLiquifyRefinementCommit(h.deps, "img", "adjust");
    expect(refineBake.mock.calls[1]?.[3]).toBe(reference);
    expect(h.element.src).toBe("original");
    expect(h.sessions()[0]).toMatchObject({ resultSrc: "original", hasDisplacement: false, adjust: { reference, amount: 0 } });
    expect(readStudioLiquifyAdjustAmount("original")).toBe(0);

    // 0% 에서 복원은 할 일이 없고, 같은 비율을 다시 놓아도 굽지 않는다.
    await runStudioLiquifyRefinementCommit(h.deps, "img", "reconstruct");
    await runStudioLiquifyRefinementCommit(h.deps, "img", "adjust");
    expect(refineBake).toHaveBeenCalledTimes(2);

    setStudioLiquifyAdjustTarget(1);
    refineBake.mockResolvedValueOnce({ canvas: {}, field: field(3), fieldHasDisplacement: true });
    await runStudioLiquifyRefinementCommit(h.deps, "img", "adjust");
    expect(refineBake.mock.calls[2]?.[3]).toBe(reference);
    expect(refineBake.mock.calls[2]?.[4]).toMatchObject({ mode: "adjust", amount: 1 });
    expect(h.element.src).toBe("encoded-3");
    expect(readStudioLiquifyAdjustAmount("encoded-3")).toBe(1);
  });

  it("treats the result of a new stroke or a reconstruct press as the new 100% for the effect amount", async () => {
    const h = harness();
    strokeBake.mockResolvedValueOnce({ canvas: {}, field: field(3), fieldComposed: false, fieldHasDisplacement: true });
    await runStudioLiquifyStrokeCommit(h.deps, "img", points, "push");
    setStudioLiquifyAdjustTarget(0.5);
    refineBake.mockResolvedValueOnce({ canvas: {}, field: field(1.5), fieldHasDisplacement: true });
    await runStudioLiquifyRefinementCommit(h.deps, "img", "adjust");

    // 복원은 패널 강도로 지금 필드를 줄이고 효과 양 기준을 지운다.
    refineBake.mockResolvedValueOnce({ canvas: {}, field: field(0.75), fieldHasDisplacement: true });
    await runStudioLiquifyRefinementCommit(h.deps, "img", "reconstruct");
    expect(refineBake.mock.calls[1]?.[3]).toEqual(field(1.5));
    expect(refineBake.mock.calls[1]?.[4]).toMatchObject({ mode: "reconstruct", amount: 0.5 });
    expect(h.sessions()[0]?.adjust).toBeUndefined();

    strokeBake.mockResolvedValueOnce({ canvas: {}, field: field(4), fieldComposed: true, fieldHasDisplacement: true });
    await runStudioLiquifyStrokeCommit(h.deps, "img", points, "push");
    expect(h.sessions()[0]?.adjust).toBeUndefined();
    refineBake.mockResolvedValueOnce({ canvas: {}, field: field(2), fieldHasDisplacement: true });
    await runStudioLiquifyRefinementCommit(h.deps, "img", "adjust");
    expect(refineBake.mock.calls[2]?.[3]).toEqual(field(4));
    expect(refineBake.mock.calls[2]?.[4]).toMatchObject({ mode: "adjust", amount: 0.5 });
  });
});
