import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import type { AnimationTimelineDoc } from "../timeline/anim-tracks";
import type { DrawEl, El } from "../studio-element-model";
import type {
  StudioPageVectorOps,
  StudioPageVectorOpsContext,
} from "../studio-page-vector-ops";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";

type VectorOpsModule = Pick<typeof import("../studio-page-vector-ops"), "createStudioPageVectorOps">;
type DeferredVectorOpsModule = typeof import("./studio-page-vector-ops-deferred");

const importVectorOps = vi.fn<() => Promise<VectorOpsModule>>();

interface PendingImport {
  readonly promise: Promise<VectorOpsModule>;
  readonly resolve: (module: VectorOpsModule) => void;
}

function pendingImport(): PendingImport {
  const settle = { resolve: (_module: VectorOpsModule): void => undefined };
  const promise = new Promise<VectorOpsModule>((resolve) => {
    settle.resolve = resolve;
  });
  return { promise, resolve: (module) => settle.resolve(module) };
}

function drawStroke(id: string, overrides: Partial<DrawEl> = {}): DrawEl {
  return {
    id,
    type: "draw",
    points: [0, 0, 4, 1, 8, 0, 12, 2],
    stroke: "#111111",
    strokeWidth: 4,
    ...overrides,
  };
}

/** 명령 본문 대역. 래퍼가 어떤 ctx 로 어떤 명령을 넘겼는지만 기록한다. */
function vectorOpsBody() {
  const ops = {
    applyPaperVectorRefinement: vi.fn<StudioPageVectorOps["applyPaperVectorRefinement"]>(
      async () => undefined,
    ),
    applyPathBooleanCombine: vi.fn<StudioPageVectorOps["applyPathBooleanCombine"]>(
      async () => undefined,
    ),
    applyPathBooleanCombineSync: vi.fn<StudioPageVectorOps["applyPathBooleanCombineSync"]>(
      async () => undefined,
    ),
  };
  const createStudioPageVectorOps = vi.fn(
    (_ctx: StudioPageVectorOpsContext): StudioPageVectorOps => ops,
  );
  const module: VectorOpsModule = { createStudioPageVectorOps };
  return { module, ops, createStudioPageVectorOps };
}

interface VectorOpsHarness {
  readonly ctx: StudioPageVectorOpsContext;
  readonly selection: { current: string[] };
  readonly ticket: { current: StudioEditorMutationTicket };
  readonly currentPageIdRef: { current: string };
  readonly masterEditModeRef: { current: boolean };
  readonly activeElementsRef: { current: El[] };
  readonly paperVectorRefinementRunIdRef: { current: number };
  readonly pathBooleanRunIdRef: { current: number };
  readonly pathBooleanActiveRef: { current: boolean };
  readonly setError: Mock<(message: string | null) => void>;
  readonly setPaperVectorRefinementBusy: Mock<(busy: boolean) => void>;
  readonly setPathBooleanBusy: Mock<(busy: boolean) => void>;
}

function vectorOpsHarness(): VectorOpsHarness {
  const source = drawStroke("stroke-1");
  const elements: El[] = [source, drawStroke("stroke-2")];
  const animTimeline: AnimationTimelineDoc = { fps: 24, frameCount: 1, tracks: {} };
  const selection = { current: ["stroke-1"] };
  const ticket = {
    current: { authScopeKey: "user-1", workId: "work-1", accessGeneration: 1, documentGeneration: 1 },
  };
  const currentPageIdRef = { current: "page-1" };
  const masterEditModeRef = { current: false };
  const activeElementsRef = { current: elements };
  const paperVectorRefinementRunIdRef = { current: 0 };
  const pathBooleanRunIdRef = { current: 0 };
  const pathBooleanActiveRef = { current: false };
  const setError = vi.fn<(message: string | null) => void>();
  const setPaperVectorRefinementBusy = vi.fn<(busy: boolean) => void>();
  const setPathBooleanBusy = vi.fn<(busy: boolean) => void>();
  const ctx: StudioPageVectorOpsContext = {
    paperVectorRefinementUnavailableReason: null,
    selected: source,
    elementById: new Map(elements.map((element): [string, El] => [element.id, element])),
    nodeSmoothStrength: 0.5,
    pageEditLocked: false,
    masterEditMode: false,
    activePage: { id: "page-1" },
    animTimeline,
    drawingRef: { current: null },
    drawingPointerTransportRef: { current: null },
    pendingStrokeCommitsRef: { current: null },
    flushPendingStrokeCommitsRef: { current: () => true },
    pathBooleanRunIdRef,
    pathBooleanActiveRef,
    pathBooleanAbortRef: { current: null },
    pathBooleanClientRef: { current: null },
    paperVectorRefinementRunIdRef,
    paperVectorRefinementActiveRef: { current: false },
    paperVectorRefinementAbortRef: { current: null },
    paperVectorRefinementRequestSequenceRef: { current: 0 },
    paperVectorRefinementEngineEpochRef: { current: 0 },
    paperVectorRefinementClientRef: { current: null },
    currentPageIdRef,
    masterEditModeRef,
    activeElementsRef,
    activeGroupsRef: { current: [] },
    activeSurfaceReviewLockedRef: { current: false },
    selectedIdRef: { current: "stroke-1" },
    marqueeIdsRef: { current: [] },
    activeGroupIdRef: { current: null },
    captureStudioMutationTicket: () => ({ ...ticket.current }),
    canApplyStudioMutation: () => true,
    currentCanvasSelectionIds: () => [...selection.current],
    commit: vi.fn(() => true),
    applyGroupSelectionState: vi.fn(),
    setError,
    setPaperVectorRefinementBusy,
    setPathBooleanBusy,
    setSelectedId: vi.fn(),
    setMarqueeIds: vi.fn(),
    announceDrawingShortcut: vi.fn(),
  };
  return {
    ctx,
    selection,
    ticket,
    currentPageIdRef,
    masterEditModeRef,
    activeElementsRef,
    paperVectorRefinementRunIdRef,
    pathBooleanRunIdRef,
    pathBooleanActiveRef,
    setError,
    setPaperVectorRefinementBusy,
    setPathBooleanBusy,
  };
}

let createDeferredStudioPageVectorOps: DeferredVectorOpsModule["createDeferredStudioPageVectorOps"];
let engineStartFailedText: string;

beforeEach(async () => {
  // 받은 본문은 모듈 단위로 기억하므로, 사례마다 래퍼와 로더를 새로 읽어 콜드 상태에서 시작한다.
  vi.resetModules();
  importVectorOps.mockReset();
  // 실제 의도 로더로 감싸 두어, 실패한 요청을 캐시에서 지우는 재시도 규칙까지 그대로 검사한다.
  vi.doMock("./studio-page-vector-ops-loader", async () => {
    const { createStudioIntentLazyLoader } = await import("../workspace/intent-lazy-loader");
    const loader = createStudioIntentLazyLoader(() => importVectorOps());
    return {
      loadStudioPageVectorOps: loader.load,
      preloadStudioPageVectorOps: loader.preload,
    };
  });
  const [deferredModule, statusModule] = await Promise.all([
    import("./studio-page-vector-ops-deferred"),
    import("../status-i18n/studio-runtime-ops-status-i18n"),
  ]);
  createDeferredStudioPageVectorOps = deferredModule.createDeferredStudioPageVectorOps;
  engineStartFailedText = statusModule.frozenStatus6Text(
    "studio.frozenStatus6.vectorOps.engineStartFailed",
    "벡터 경로 엔진을 시작하지 못했어요. 다시 시도해 주세요.",
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createDeferredStudioPageVectorOps", () => {
  it("동시에 누른 콜드 명령도 본문을 한 번만 받고, 받은 뒤에는 클릭한 호출 안에서 바로 넘긴다", async () => {
    const harness = vectorOpsHarness();
    const body = vectorOpsBody();
    const pending = pendingImport();
    importVectorOps.mockReturnValueOnce(pending.promise);
    const ops = createDeferredStudioPageVectorOps(harness.ctx);

    const refine = ops.applyPaperVectorRefinement("simplify");
    const combine = ops.applyPathBooleanCombine("union");
    expect(importVectorOps).toHaveBeenCalledTimes(1);
    expect(harness.setPaperVectorRefinementBusy.mock.calls).toEqual([[true]]);
    expect(harness.setPathBooleanBusy.mock.calls).toEqual([[true]]);

    pending.resolve(body.module);
    await Promise.all([refine, combine]);

    expect(body.createStudioPageVectorOps).toHaveBeenCalledTimes(2);
    expect(body.createStudioPageVectorOps).toHaveBeenCalledWith(harness.ctx);
    expect(body.ops.applyPaperVectorRefinement).toHaveBeenCalledWith("simplify");
    expect(body.ops.applyPathBooleanCombine).toHaveBeenCalledWith("union");
    expect(harness.setPaperVectorRefinementBusy.mock.calls).toEqual([[true], [false]]);
    expect(harness.setPathBooleanBusy.mock.calls).toEqual([[true], [false]]);
    expect(harness.setError).not.toHaveBeenCalled();

    // 다음 렌더가 만든 래퍼도 기다리지 않는다. 진행 표시는 본문이 직접 다룬다.
    const nextRender = vectorOpsHarness();
    const warm = createDeferredStudioPageVectorOps(nextRender.ctx).applyPathBooleanCombineSync("subtract");
    expect(body.ops.applyPathBooleanCombineSync).toHaveBeenCalledWith("subtract");
    expect(body.createStudioPageVectorOps).toHaveBeenLastCalledWith(nextRender.ctx);
    await warm;
    expect(nextRender.setPathBooleanBusy).not.toHaveBeenCalled();
    expect(importVectorOps).toHaveBeenCalledTimes(1);
  });

  it.each<readonly [string, (harness: VectorOpsHarness) => void]>([
    ["선택이 바뀌면", (harness) => {
      harness.selection.current = ["stroke-2"];
    }],
    ["페이지가 바뀌면", (harness) => {
      harness.currentPageIdRef.current = "page-2";
    }],
    ["마스터 편집으로 바뀌면", (harness) => {
      harness.masterEditModeRef.current = true;
    }],
    ["원본 획이 다른 값으로 바뀌면", (harness) => {
      harness.activeElementsRef.current = harness.activeElementsRef.current.map((element) =>
        element.id === "stroke-1" ? drawStroke("stroke-1", { points: [1, 1, 5, 5, 9, 1] }) : element,
      );
    }],
    ["원고가 바뀌면", (harness) => {
      harness.ticket.current = {
        ...harness.ticket.current,
        documentGeneration: harness.ticket.current.documentGeneration + 1,
      };
    }],
    ["경로 정리가 취소되면", (harness) => {
      harness.paperVectorRefinementRunIdRef.current += 1;
    }],
  ])("본문을 받는 동안 %s 경로 정리를 조용히 버린다", async (_label, change) => {
    const harness = vectorOpsHarness();
    const body = vectorOpsBody();
    const pending = pendingImport();
    importVectorOps.mockReturnValueOnce(pending.promise);

    const refine = createDeferredStudioPageVectorOps(harness.ctx).applyPaperVectorRefinement("smooth");
    change(harness);
    pending.resolve(body.module);
    await refine;

    expect(body.createStudioPageVectorOps).not.toHaveBeenCalled();
    expect(harness.setError).not.toHaveBeenCalled();
    expect(harness.setPaperVectorRefinementBusy.mock.calls).toEqual([[true], [false]]);
    expect(harness.setPathBooleanBusy).not.toHaveBeenCalled();
  });

  it("같은 명령의 본문이 이미 시작됐으면 진행 표시를 그 실행에 맡기고 이 결합은 버린다", async () => {
    const harness = vectorOpsHarness();
    const body = vectorOpsBody();
    const pending = pendingImport();
    importVectorOps.mockReturnValueOnce(pending.promise);

    const combine = createDeferredStudioPageVectorOps(harness.ctx).applyPathBooleanCombine("intersect");
    harness.pathBooleanActiveRef.current = true;
    harness.pathBooleanRunIdRef.current += 1;
    pending.resolve(body.module);
    await combine;

    expect(harness.setPathBooleanBusy.mock.calls).toEqual([[true]]);
    expect(body.ops.applyPathBooleanCombine).not.toHaveBeenCalled();
    expect(harness.setPaperVectorRefinementBusy).not.toHaveBeenCalled();
  });

  it("본문을 받지 못하면 엔진 시작 실패를 알리고, 다음 클릭에서 다시 받아 실행한다", async () => {
    const harness = vectorOpsHarness();
    const body = vectorOpsBody();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    importVectorOps
      .mockRejectedValueOnce(new Error("chunk load failed"))
      .mockResolvedValueOnce(body.module);
    const ops = createDeferredStudioPageVectorOps(harness.ctx);

    await ops.applyPaperVectorRefinement("smooth");

    expect(harness.setError.mock.calls).toEqual([[engineStartFailedText]]);
    expect(harness.setPaperVectorRefinementBusy.mock.calls).toEqual([[true], [false]]);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(body.createStudioPageVectorOps).not.toHaveBeenCalled();

    await ops.applyPaperVectorRefinement("smooth");

    expect(importVectorOps).toHaveBeenCalledTimes(2);
    expect(body.ops.applyPaperVectorRefinement).toHaveBeenCalledWith("smooth");
    expect(harness.setError).toHaveBeenCalledTimes(1);
  });

  it("실패한 요청이라도 그사이 의도가 바뀌었으면 알리지 않는다", async () => {
    const harness = vectorOpsHarness();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    importVectorOps.mockImplementationOnce(async () => {
      harness.currentPageIdRef.current = "page-2";
      throw new Error("chunk load failed");
    });

    await createDeferredStudioPageVectorOps(harness.ctx).applyPathBooleanCombine("exclude");

    expect(harness.setError).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(harness.setPathBooleanBusy.mock.calls).toEqual([[true], [false]]);
  });

  it("다중·중복·누락 선택 및 동일 ID 첫 요소 우선 매칭에서 Map 경로가 기존 find와 동치다", async () => {
    const harness = vectorOpsHarness();
    const dupA = drawStroke("dup", { points: [0, 0, 1, 1] });
    const dupB = drawStroke("dup", { points: [9, 9, 8, 8] });
    harness.activeElementsRef.current = [dupA, drawStroke("stroke-2"), dupB];
    harness.selection.current = ["dup", "missing", "dup", "stroke-2"];
    const body = vectorOpsBody();
    const pending = pendingImport();
    importVectorOps.mockReturnValueOnce(pending.promise);

    const run = createDeferredStudioPageVectorOps(harness.ctx).applyPaperVectorRefinement("smooth");
    // 두 번째 중복 요소만 교체돼도 첫 요소 매칭 결과는 바뀌지 않아야 한다.
    harness.activeElementsRef.current = [dupA, harness.activeElementsRef.current[1]!, drawStroke("dup", { points: [5, 5, 6, 6] })];
    pending.resolve(body.module);
    await run;
    expect(body.ops.applyPaperVectorRefinement).toHaveBeenCalledTimes(1);

    // 빈 선택과 다중 선택 변경 감지도 그대로 유지된다.
    vi.resetModules();
    importVectorOps.mockReset();
    const pending2 = pendingImport();
    importVectorOps.mockReturnValueOnce(pending2.promise);
    const { createDeferredStudioPageVectorOps: createFresh } = await import("./studio-page-vector-ops-deferred");
    const harness2 = vectorOpsHarness();
    harness2.selection.current = ["stroke-1", "stroke-2"];
    const body2 = vectorOpsBody();
    const run2 = createFresh(harness2.ctx).applyPathBooleanCombine("union");
    harness2.activeElementsRef.current = [harness2.activeElementsRef.current[0]!, drawStroke("stroke-2", { points: [3, 3, 4, 4] })];
    pending2.resolve(body2.module);
    await run2;
    expect(body2.ops.applyPathBooleanCombine).not.toHaveBeenCalled();
  });
});
