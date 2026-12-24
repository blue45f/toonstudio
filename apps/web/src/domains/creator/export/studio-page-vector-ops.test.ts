import { CenterlineRefitError } from "@toonstudio/studio-brush-platform";
import { describe, expect, it, vi } from "vitest";

import {
  createStudioPageVectorOps,
  refitSettledStudioStrokeCenterline,
  studioPathBooleanSyncPolygonPointTotal,
  STUDIO_PATH_BOOLEAN_SYNC_MAX_TOTAL_POINTS,
} from "../studio-page-vector-ops";

import { studioInkPressureRadius } from "../brush/studio-ink-pressure-model";

import type { AnimationTimelineDoc } from "../timeline/anim-tracks";
import type { DrawEl, El } from "../studio-element-model";
import type {
  StudioPageVectorOps,
  StudioPageVectorOpsContext,
} from "../studio-page-vector-ops";
import type { CenterlineFitEngine } from "@toonstudio/studio-brush-platform";

// 경로 정리는 워커에서 돈다. 시험에서는 같은 계산을 하는 제자리 엔진을 준다.
vi.mock("../brush/studio-paper-vector-refinement-worker-client", async () => {
  const { StudioPaperVectorRefinementProvider } = await import("../brush/studio-paper-vector-refinement-provider");
  return {
    getStudioPaperVectorRefinementWorkerClient: ({ engineEpoch }: { engineEpoch: number }) => {
      const provider = new StudioPaperVectorRefinementProvider({ engineEpoch });
      return { refine: (request: unknown) => provider.refine(request), advanceEngineEpoch: () => 0, dispose: () => undefined };
    },
  };
});

/**
 * Settled-stroke centerline refit seam (studio-page-vector-ops):
 * default-OFF no-op contract (byte-identical element, engine never invoked),
 * eligibility gates, delegation to the package enhancer, and fail-closed
 * propagation of the package's centerline-only guard.
 */

function drawStroke(overrides: Partial<DrawEl> = {}): DrawEl {
  return {
    id: "stroke-1",
    type: "draw",
    points: [0, 0, 4, 1, 8, 0, 12, 2, 16, 1],
    stroke: "#111111",
    strokeWidth: 4,
    ...overrides,
  };
}

/** Faithful fake fitter: echoes the polyline back as an open M/L path. */
function identityFitEngine(): CenterlineFitEngine {
  return {
    fitPolyline(points) {
      return {
        verbs: points.map(([x, y], index) =>
          index === 0
            ? ({ v: "M", x, y } as const)
            : ({ v: "L", x, y } as const),
        ),
      };
    },
  };
}

describe("refitSettledStudioStrokeCenterline — default OFF", () => {
  it("is a pure no-op with the option absent: element byte-identical", () => {
    const element = drawStroke();
    const before = JSON.stringify(element);
    const pointsRef = element.points;
    const outcome = refitSettledStudioStrokeCenterline(element);
    expect(outcome).toEqual({ kind: "disabled" });
    expect(JSON.stringify(element)).toBe(before);
    expect(element.points).toBe(pointsRef);
  });

  it("never touches the engine when enabled is false", () => {
    const fitPolyline = vi.fn();
    const outcome = refitSettledStudioStrokeCenterline(drawStroke(), {
      enabled: false,
      fitEngine: { fitPolyline },
    });
    expect(outcome).toEqual({ kind: "disabled" });
    expect(fitPolyline).not.toHaveBeenCalled();
  });
});

describe("refitSettledStudioStrokeCenterline — enabled", () => {
  it("refits the freehand centerline with exact endpoints", () => {
    const element = drawStroke();
    const engine = identityFitEngine();
    const spy = vi.spyOn(engine, "fitPolyline");
    const outcome = refitSettledStudioStrokeCenterline(element, {
      enabled: true,
      fitEngine: engine,
      accuracy: 0.35,
    });
    expect(outcome.kind).toBe("refit");
    if (outcome.kind !== "refit") return;
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      [
        [0, 0],
        [4, 1],
        [8, 0],
        [12, 2],
        [16, 1],
      ],
      { closed: false, accuracy: 0.35 },
    );
    expect(outcome.refit.path.verbs[0]).toEqual({ v: "M", x: 0, y: 0 });
    const lastVerb =
      outcome.refit.path.verbs[outcome.refit.path.verbs.length - 1]!;
    expect(lastVerb).toEqual({ v: "L", x: 16, y: 1 });
    expect(outcome.refit.measuredDeviationPx).toBeLessThanOrEqual(1e-9);
    // The seam proposes; it never mutates the document element.
    expect(element.points).toEqual([0, 0, 4, 1, 8, 0, 12, 2, 16, 1]);
  });

  it.each([
    ["shape-stroke", drawStroke({ kind: "rect" })],
    ["eraser-stroke", drawStroke({ mode: "eraser" })],
    ["insufficient-points", drawStroke({ points: [0, 0] })],
    ["insufficient-points", drawStroke({ points: [0, 0, 1, 1, 2] })],
  ])("returns ineligible (%s) without calling the engine", (reason, element) => {
    const fitPolyline = vi.fn();
    const outcome = refitSettledStudioStrokeCenterline(element, {
      enabled: true,
      fitEngine: { fitPolyline },
    });
    expect(outcome).toEqual({ kind: "ineligible", reason });
    expect(fitPolyline).not.toHaveBeenCalled();
  });

  it("fails closed on outline-ring input via the package centerline guard", () => {
    const fitPolyline = vi.fn();
    const ringElement = drawStroke({
      // A closed ring is the outline-polygon signature the fitter must never
      // receive (measured kurbo non-termination on sliver outlines).
      points: [0, 0, 12, 0, 12, 8, 0, 8, 0, 0],
    });
    try {
      refitSettledStudioStrokeCenterline(ringElement, {
        enabled: true,
        fitEngine: { fitPolyline },
      });
      expect.unreachable("outline ring must be rejected");
    } catch (error) {
      expect(error).toBeInstanceOf(CenterlineRefitError);
      expect((error as CenterlineRefitError).reason).toBe("outline-input");
    }
    expect(fitPolyline).not.toHaveBeenCalled();
  });
});

/**
 * 빠른 결합(다각형) 명시 선택 경로 (studio-page-vector-ops):
 * 패널에서 명시 선택했을 때만 호출되는 동기 엔진이 기존 결과 모델(조각 DrawEl)로
 * 커밋되는지, 구멍·분리 영역이 남는지, 그리고 기본 CanvasKit Worker 경로를
 * 건드리지 않는지(클라이언트 미생성·미폐기)를 검증한다.
 */

function rectEl(id: string, x1: number, y1: number, x2: number, y2: number): DrawEl {
  return {
    id,
    type: "draw",
    kind: "rect",
    shapeParams: { cornerRadius: 0, starPoints: 5, starInnerRatio: 0.5, polygonSides: 6 },
    points: [x1, y1, x2, y2],
    stroke: "#111111",
    strokeWidth: 2,
    fill: "#ff0000",
  };
}

function flatRingArea(points: readonly number[]): number {
  let sum = 0;
  const count = points.length / 2;
  for (let i = 0; i < count; i += 1) {
    const j = (i + 1) % count;
    sum += points[i * 2]! * points[j * 2 + 1]! - points[j * 2]! * points[i * 2 + 1]!;
  }
  return Math.abs(sum) / 2;
}

/**
 * 그리기 포인터 전송 계층 대역. 호스트는 항상 전송 계층을 초기화해 두고(미초기화 접근은
 * requireStudioDrawingPointerTransport 가 던진다) 결합 명령은 활성 포인터 세션 유무만 본다.
 */
function pointerTransportDouble(sessionActive: boolean) {
  return { getSession: () => (sessionActive ? { pointerId: 7 } : null) };
}

function makeVectorOps(
  elements: El[],
  selectedIds: string[],
  options: { readonly pointerSessionActive?: boolean; readonly selected?: El; readonly nodeSmoothStrength?: number } = {},
) {
  const commit = vi.fn((_next: El[], _extra?: unknown, _pageId?: string) => true);
  const setError = vi.fn();
  const setPathBooleanBusy = vi.fn();
  const announceDrawingShortcut = vi.fn();
  const applyGroupSelectionState = vi.fn();
  const pathBooleanClientRef: { current: unknown } = { current: null };
  const animTimeline: AnimationTimelineDoc = { fps: 24, frameCount: 1, tracks: {} };
  const ctx = {
    paperVectorRefinementUnavailableReason: null,
    selected: options.selected ?? null,
    elementById: new Map(elements.map((el) => [el.id, el])),
    nodeSmoothStrength: options.nodeSmoothStrength ?? 0.5,
    pageEditLocked: false,
    masterEditMode: false,
    activePage: { id: "page-1" },
    animTimeline,
    drawingRef: { current: null },
    drawingPointerTransportRef: {
      current: pointerTransportDouble(options.pointerSessionActive === true),
    },
    pendingStrokeCommitsRef: { current: null },
    flushPendingStrokeCommitsRef: { current: () => true },
    pathBooleanRunIdRef: { current: 0 },
    pathBooleanActiveRef: { current: false },
    pathBooleanAbortRef: { current: null },
    pathBooleanClientRef,
    paperVectorRefinementRunIdRef: { current: 0 },
    paperVectorRefinementActiveRef: { current: false },
    paperVectorRefinementAbortRef: { current: null },
    paperVectorRefinementRequestSequenceRef: { current: 0 },
    paperVectorRefinementEngineEpochRef: { current: 0 },
    paperVectorRefinementClientRef: { current: null },
    currentPageIdRef: { current: "page-1" },
    masterEditModeRef: { current: false },
    activeElementsRef: { current: elements },
    activeGroupsRef: { current: [] },
    activeSurfaceReviewLockedRef: { current: false },
    selectedIdRef: { current: selectedIds[0] ?? null },
    marqueeIdsRef: { current: [...selectedIds] },
    activeGroupIdRef: { current: null },
    captureStudioMutationTicket: () => ({}),
    canApplyStudioMutation: () => true,
    currentCanvasSelectionIds: () => [...selectedIds],
    commit,
    applyGroupSelectionState,
    setError,
    setPaperVectorRefinementBusy: vi.fn(),
    setPathBooleanBusy,
    setSelectedId: vi.fn(),
    setMarqueeIds: vi.fn(),
    announceDrawingShortcut,
  } as unknown as StudioPageVectorOpsContext;
  const ops: StudioPageVectorOps = createStudioPageVectorOps(ctx);
  return { ops, commit, setError, setPathBooleanBusy, announceDrawingShortcut, pathBooleanClientRef };
}

describe("속성 패널의 «부드럽게»", () => {
  /** 3px마다 점이 있는 직각 모서리. 마우스나 펜으로 그으면 이만큼 촘촘하다. */
  const corner = drawStroke({
    points: Array.from({ length: 81 }, (_, index) => (index <= 40 ? [index * 3, 0] : [120, (index - 40) * 3])).flat(),
  });
  async function distanceFromCorner(nodeSmoothStrength: number): Promise<number> {
    const harness = makeVectorOps([corner], [corner.id], { selected: corner, nodeSmoothStrength });
    await harness.ops.applyPaperVectorRefinement("smooth");
    expect(harness.setError).not.toHaveBeenCalledWith(expect.any(String));
    const [smoothed] = harness.commit.mock.calls[0]![0] as DrawEl[];
    let nearest = Infinity;
    for (let at = 0; at < smoothed!.points.length; at += 2) {
      nearest = Math.min(nearest, Math.hypot(smoothed!.points[at]! - 120, smoothed!.points[at + 1]!));
    }
    return nearest;
  }

  it("촘촘하게 그은 획의 꺾인 곳을 눈에 보이게 둥글리고, 강도를 올리면 더 둥글린다", async () => {
    const gentle = await distanceFromCorner(0.4);
    expect(gentle).toBeGreaterThan(1.5);
    expect(await distanceFromCorner(1)).toBeGreaterThan(gentle * 1.5);
  });
});

describe("속성 패널의 «단순화»", () => {
  const along = <T,>(count: number, at: (share: number, index: number) => T): T[] => Array.from({ length: count }, (_, index) => at(index / (count - 1), index));
  const wave = (count: number, extra: Partial<DrawEl> = {}) =>
    drawStroke({ points: along(count, (share) => [share * 300, 60 * Math.sin(share * Math.PI * 3)]).flat(), ...extra });
  /** 8px마다 점이 있고 조금씩 흔들린, 빠르게 그은 지그재그. */
  const zigzag = (extra: Partial<DrawEl> = {}) =>
    drawStroke({ points: along(79, (_share, index) => [index * 2 + Math.sin(index * 7) * 0.3, 40 - Math.abs((index % 20) - 10) * 8 + Math.cos(index * 5) * 0.3]).flat(), ...extra });
  const radiusAt = (stroke: DrawEl, index: number) => studioInkPressureRadius(stroke.strokeWidth, stroke.pressures?.[index] ?? 1, stroke.pressureModel);

  /** 원래 획의 점마다 정리한 획에서 가장 가까운 자리를 찾아, 가장 크게 벗어난 거리와 반지름의 차이를 잰다. */
  function drift(before: DrawEl, after: DrawEl): { away: number; radius: number } {
    let away = 0, radius = 0;
    for (let index = 0; index < before.points.length / 2; index += 1) {
      let nearest = { distance: Infinity, radius: 0 };
      for (let to = 1; to < after.points.length / 2; to += 1) {
        const [ax, ay, bx, by] = after.points.slice((to - 1) * 2, to * 2 + 2) as [number, number, number, number];
        const x = before.points[index * 2]!, y = before.points[index * 2 + 1]!, square = (bx - ax) ** 2 + (by - ay) ** 2;
        const share = square > 0 ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / square)) : 0;
        const distance = Math.hypot(x - ax - (bx - ax) * share, y - ay - (by - ay) * share);
        if (distance < nearest.distance) nearest = { distance, radius: radiusAt(after, to - 1) + (radiusAt(after, to) - radiusAt(after, to - 1)) * share };
      }
      away = Math.max(away, nearest.distance);
      radius = Math.max(radius, Math.abs(nearest.radius - radiusAt(before, index)));
    }
    return { away, radius };
  }
  async function simplify(stroke: DrawEl) {
    const harness = makeVectorOps([stroke], [stroke.id], { selected: stroke });
    await harness.ops.applyPaperVectorRefinement("simplify");
    expect(harness.setError).not.toHaveBeenCalledWith(expect.any(String));
    return harness;
  }

  it("촘촘한 획의 점은 줄이고, 줄인 획을 다시 눌러도 점을 늘리지 않는다", async () => {
    const dense = wave(300);
    const [lighter] = (await simplify(dense)).commit.mock.calls[0]![0] as DrawEl[];
    expect(lighter!.points.length).toBeLessThan(dense.points.length / 2);
    for (const [next] of (await simplify(lighter!)).commit.mock.calls) expect((next[0] as DrawEl).points.length).toBeLessThan(lighter!.points.length);
  });

  it.each([["8px마다 점이 있는 굽은 획", wave(40), 26], ["빠르게 그은 지그재그", zigzag(), 20]] as const)("%s도 모양을 지키면서 줄인다", async (_name, stroke, most) => {
    const { commit, announceDrawingShortcut } = await simplify(stroke);
    const [lighter] = commit.mock.calls[0]![0] as DrawEl[];
    expect(lighter!.points.length / 2).toBeLessThanOrEqual(most);
    expect(drift(stroke, lighter!).away).toBeLessThan(1.2);
    expect(announceDrawingShortcut).toHaveBeenCalledWith("경로의 불필요한 점을 정리했어요.");
  });

  it.each([
    ["곧은 획", drawStroke({ strokeWidth: 12, points: along(100, (share) => [share * 300, 0]).flat(), pressures: along(100, (share) => 0.2 + 0.8 * Math.sin(share * Math.PI)) })],
    ["양 끝을 가늘게 뺀 굽은 획", wave(300, { strokeWidth: 12, pressures: along(300, (share) => Math.min(1, share * 25, (1 - share) * 25)) })],
    ["지그재그", zigzag({ strokeWidth: 12, pressures: along(79, (share) => 0.3 + 0.7 * share) })],
  ])("%s의 굵은 곳과 가는 곳을 지킨다", async (_name, stroke) => {
    const [lighter] = (await simplify(stroke)).commit.mock.calls[0]![0] as DrawEl[];
    expect(lighter!.points.length).toBeLessThan(stroke.points.length / 2);
    expect(lighter!.pressures).toHaveLength(lighter!.points.length / 2);
    expect(drift(stroke, lighter!).radius).toBeLessThan(1);
  });

  it("획에 있던 점을 골라 남길 때는 점마다 적힌 값도 그 점의 것을 남긴다", async () => {
    const stroke = zigzag({ pressures: along(79, () => 0.5), tiltXs: along(79, (_share, index) => index), azimuthAngles: along(79, (_share, index) => index / 100), speeds: along(79, (_share, index) => index * 2) });
    const [lighter] = (await simplify(stroke)).commit.mock.calls[0]![0] as DrawEl[];
    const kept = lighter!.tiltXs!;
    expect(lighter!.points).toEqual(kept.flatMap((index) => stroke.points.slice(index * 2, index * 2 + 2)));
    expect(lighter!.azimuthAngles).toEqual(kept.map((index) => index / 100));
    expect(lighter!.speeds).toEqual(kept.map((index) => index * 2));
    expect([kept[0], kept.at(-1)]).toEqual([0, 78]);
  });

  it.each([
    ["점이 셋뿐인 획", wave(3)], ["모든 점이 굽은 곳에 있는 획", wave(9)],
    ["점마다 굵기가 바뀌는 곧은 획", drawStroke({ strokeWidth: 12, points: along(12, (share) => [share * 120, 0]).flat(), pressures: along(12, (_share, index) => (index % 2 === 0 ? 0.2 : 0.9)) })],
  ])("%s은 그대로 두고 줄일 점이 없다고 알린다", async (_name, stroke) => {
    const { commit, announceDrawingShortcut } = await simplify(stroke);
    expect(commit).not.toHaveBeenCalled();
    expect(announceDrawingShortcut).toHaveBeenCalledWith("이 획에는 더 줄일 점이 없어요.");
  });
});

describe("studioPathBooleanSyncPolygonPointTotal — 정점 상한 판정", () => {
  it("두 스펙의 폴리곤 정점 합계를 반환한다", () => {
    const spec = { kind: "rect", points: [0, 0, 10, 10] } as const;
    const single = studioPathBooleanSyncPolygonPointTotal(spec, spec);
    expect(single).not.toBeNull();
    expect(single!).toBeGreaterThanOrEqual(8);
    expect(STUDIO_PATH_BOOLEAN_SYNC_MAX_TOTAL_POINTS).toBe(2000);
  });

  it("폴리곤화에 실패하는 스펙이면 null 을 반환한다(사유는 어댑터가 만든다)", () => {
    const good = { kind: "rect", points: [0, 0, 10, 10] } as const;
    const bad = { kind: "rect", points: [0, 0] } as const;
    expect(studioPathBooleanSyncPolygonPointTotal(good, bad)).toBeNull();
  });
});

describe("applyPathBooleanCombineSync — 명시 선택 동기 결합", () => {
  it("union: 겹친 사각형 2개가 면적 17500 인 조각 1개로 단일 커밋된다", async () => {
    const base = rectEl("a", 0, 0, 100, 100);
    const top = rectEl("b", 50, 50, 150, 150);
    const h = makeVectorOps([base, top] as unknown as El[], ["a", "b"]);
    await h.ops.applyPathBooleanCombineSync("union");
    expect(h.commit).toHaveBeenCalledTimes(1);
    const next = h.commit.mock.calls[0]![0] as DrawEl[];
    expect(next).toHaveLength(1);
    expect(flatRingArea(next[0]!.points)).toBeCloseTo(17500, 3);
    expect(h.setError).toHaveBeenLastCalledWith(null);
    expect(h.announceDrawingShortcut).toHaveBeenCalledWith(
      expect.stringContaining("빠른 결합(다각형)")
    );
    expect(h.setPathBooleanBusy.mock.calls).toEqual([[true], [false]]);
    // 기본 Worker 경로는 건드리지 않는다 — 클라이언트를 만들지 않았다.
    expect(h.pathBooleanClientRef.current).toBeNull();
  });

  it("subtract: 안쪽 도형을 빼면 구멍이 키홀 링으로 남아 순면적 7500 이 된다", async () => {
    const base = rectEl("a", 0, 0, 100, 100);
    const top = rectEl("b", 25, 25, 75, 75);
    const h = makeVectorOps([base, top] as unknown as El[], ["a", "b"]);
    await h.ops.applyPathBooleanCombineSync("subtract");
    expect(h.commit).toHaveBeenCalledTimes(1);
    const next = h.commit.mock.calls[0]![0] as DrawEl[];
    expect(next).toHaveLength(1);
    expect(flatRingArea(next[0]!.points)).toBeCloseTo(7500, 3);
  });

  it("union: 분리된 도형은 조각 2개로 커밋된다(분리 영역 보존)", async () => {
    const base = rectEl("a", 0, 0, 10, 10);
    const top = rectEl("b", 20, 20, 30, 30);
    const h = makeVectorOps([base, top] as unknown as El[], ["a", "b"]);
    await h.ops.applyPathBooleanCombineSync("union");
    expect(h.commit).toHaveBeenCalledTimes(1);
    const next = h.commit.mock.calls[0]![0] as DrawEl[];
    expect(next).toHaveLength(2);
  });

  it("intersect: 겹치지 않으면 사유만 알리고 커밋하지 않는다(자동 폴백 없음)", async () => {
    const base = rectEl("a", 0, 0, 10, 10);
    const top = rectEl("b", 20, 20, 30, 30);
    const h = makeVectorOps([base, top] as unknown as El[], ["a", "b"]);
    await h.ops.applyPathBooleanCombineSync("intersect");
    expect(h.commit).not.toHaveBeenCalled();
    expect(h.setError).toHaveBeenCalledWith(expect.stringContaining("겹치지 않아"));
    expect(h.pathBooleanClientRef.current).toBeNull();
  });

  it("진행 중인 포인터 세션이 있으면 획을 마친 뒤 결합하도록 안내하고 아무것도 선점하지 않는다", async () => {
    const base = rectEl("a", 0, 0, 100, 100);
    const top = rectEl("b", 50, 50, 150, 150);
    const h = makeVectorOps([base, top] as unknown as El[], ["a", "b"], {
      pointerSessionActive: true,
    });
    await h.ops.applyPathBooleanCombineSync("union");
    expect(h.commit).not.toHaveBeenCalled();
    expect(h.setPathBooleanBusy).not.toHaveBeenCalled();
    expect(h.setError).toHaveBeenCalledWith("현재 획을 마친 뒤 도형을 결합할 수 있어요.");
  });

  it("선택이 2개가 아니면 게이트 사유로 종료하고 busy 를 켜지 않는다", async () => {
    const base = rectEl("a", 0, 0, 10, 10);
    const h = makeVectorOps([base] as unknown as El[], ["a"]);
    await h.ops.applyPathBooleanCombineSync("union");
    expect(h.commit).not.toHaveBeenCalled();
    expect(h.setPathBooleanBusy).not.toHaveBeenCalled();
    expect(h.setError).toHaveBeenCalledWith(expect.stringContaining("도형 2개"));
  });
});
