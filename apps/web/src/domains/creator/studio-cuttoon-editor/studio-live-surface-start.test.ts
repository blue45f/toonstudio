// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { decideStudioLiveInkBackend } from "../live/studio-live-ink-backend";
import { toStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { isDirectLiveDraftEl } from "../brush/studio-draw-rendering";
import { selectStudioLiveStrokeMedia } from "../live/studio-live-stroke-media-selection";
import { defaultStudioAppSettings } from "../studio-app-settings";
import type { DrawEl } from "../studio-element-model";
import { isStudioPixelPencilRenderMode, STUDIO_PIXEL_PENCIL_RENDER_MODE } from "../workspace/pixel-pencil";
import { bindStudioDrawLiveSurfaces } from "./studio-live-surface-start";

type StudioLiveSurfaceHost = Parameters<typeof bindStudioDrawLiveSurfaces>[0];

function makePenStroke(overrides: Partial<DrawEl> = {}): DrawEl {
  return {
    id: "stroke-1",
    type: "draw",
    kind: "freehand",
    mode: "pen",
    brush: "pen",
    points: [10, 10, 20, 20],
    stroke: "#111111",
    strokeWidth: 4,
    opacity: 1,
    ...overrides,
  } as unknown as DrawEl;
}

function makePointerEvent(): PointerEvent {
  return {
    pointerId: 1,
    pointerType: "pen",
    clientX: 10,
    clientY: 10,
    pressure: 0.5,
    timeStamp: 100,
    getCoalescedEvents: () => [],
    getPredictedEvents: () => [],
  } as unknown as PointerEvent;
}

function createHost(overrides: {
  effScale?: number;
  demoted?: boolean;
  gpuAvailable?: boolean;
  postCorrection?: number;
  pendingGpuStrokes?: unknown[];
  mediaSelector?: typeof selectStudioLiveStrokeMedia;
  predicates?: Record<string, unknown>;
} = {}) {
  const gpuLiveInkSessionDemotedRef = { current: overrides.demoted ?? false };
  const webGpuCanvasHandleRef = {
    current: {
      isBackendAvailable: vi.fn(() => overrides.gpuAvailable ?? true),
      syncPinnedStrokes: vi.fn(() => ({ status: "accepted" as const, requestId: "req-1" })),
      appendPinnedStrokeOperations: vi.fn(),
      replacePinnedJournalBaseline: vi.fn(() => ({ status: "accepted" as const, requestId: "req-1" })),
      resetPinnedStrokes: vi.fn(() => ({ status: "accepted" as const, requestId: "req-1" })),
      setPinnedVisible: vi.fn(),
      setPinnedPresentationVisible: vi.fn(),
    },
  };
  const selectSpy = vi.fn(overrides.mediaSelector ?? selectStudioLiveStrokeMedia);
  const host: Record<string, unknown> = {
    STUDIO_POINTER_PREDICTION_ENABLED: false,
    STUDIO_VISIBLE_LIVE_INK_PREFERENCE: "webgpu",
    STUDIO_VISIBLE_LIVE_INK_SELECTION_ENABLED: true,
    activePage: { id: "page-1", elements: [] },
    announceDrawingShortcut: vi.fn(),
    appendStudioLivingInkAuthoritativeSuffix: vi.fn(),
    applyLiveStrokeBackendPresentationEffects: vi.fn(),
    armTransientPenInkSurfaces: vi.fn(),
    beginGpuLiveSourceJournal: vi.fn(() => true),
    beginGpuPinnedReceiptEpoch: vi.fn(),
    beginLiveResourceEdit: vi.fn(() => true),
    beginLiveStrokeBackendAudit: vi.fn(() => true),
    buildGpuLiveStrokePlan: vi.fn(() => ({ stroke: { id: "stroke-1" } })),
    canUseStudioPointerPredictionForSession: vi.fn(() => false),
    cancelGpuPinnedRequestWatchdog: vi.fn(),
    cancelLiveStrokeBackendAudit: vi.fn(),
    checkpointPendingStroke: vi.fn(),
    collaborationAccessRef: { current: { documentGeneration: 1 } },
    commitPendingStrokeBatchForAdmission: vi.fn(),
    currentPageId: "page-1",
    currentPageIdRef: { current: "page-1" },
    decideStudioLiveInkBackend: vi.fn(decideStudioLiveInkBackend),
    beginStudioHokusaiLiveStroke: vi.fn(),
    beginStudioLivingInkStroke: vi.fn(),
    discardStudioHokusaiLiveStroke: vi.fn(),
    discardStudioLivingInkStroke: vi.fn(),
    draftPreviewStoreRef: { current: { clear: vi.fn(), setActive: vi.fn() } },
    drawingGesturePreviewPublisherRef: { current: { begin: vi.fn(), cancel: vi.fn() } },
    drawingInputSettingsRef: { current: { appSettings: defaultStudioAppSettings() } },
    drawingPointerTransportRef: { current: { getSession: () => null } },
    drawingRef: { current: null },
    effScale: overrides.effScale ?? 1,
    endLiveResourceEdit: vi.fn(),
    finishQueuedStudioDrawingPointer: vi.fn(),
    flushDirectLiveDraft: vi.fn(),
    flushDirectLiveDraftNow: vi.fn(),
    flushPendingStrokeCommitsRef: { current: vi.fn() },
    gpuLingerRafRef: { current: null },
    gpuLiveAcceptedRequestIdRef: { current: null },
    gpuLiveInkPinnedRef: { current: false },
    gpuLiveInkSessionDemotedRef,
    gpuLiveOperationOrderKeyRef: { current: 1 },
    gpuLiveSourceJournalFirstStrokeIndexRef: { current: 0 },
    gpuLiveSourceJournalRef: { current: [] },
    gpuLiveStrokePlannerRef: { current: null },
    hokusaiLiveFinalizingRef: { current: false },
    hokusaiLiveProviderRef: { current: null },
    inkMeshLivePreviewRuntimeRef: { current: null },
    isDirectLiveDraftEl: vi.fn(() => true),
    isStudioPixelPencilRenderMode: vi.fn(() => false),
    liveBrushPressureSamplesFor: vi.fn(() => []),
    liveDraftDirectRef: { current: false },
    liveDraftLayerRef: { current: null },
    liveDraftPendingRef: { current: null },
    liveDraftRafRef: { current: null },
    liveDraftVisualRef: { current: null },
    liveDynamicBrushDraftDirectRef: { current: false },
    liveDynamicBrushOverlayRendererRef: { current: { hasSettledStrokes: false, hasPendingBegin: false, activeStrokeCount: 0, syncConfig: vi.fn(), reset: vi.fn(), resetActive: vi.fn() } },
    liveInkOverlayClearGenRef: { current: 0 },
    liveInkOverlayRendererRef: {
      current: {
        hasSettledStrokes: false,
        begin: vi.fn(() => true),
        beginDeferred: vi.fn(() => true),
        drawSegment: vi.fn(),
        appendSettledSpan: vi.fn(),
        appendFrom: vi.fn(),
        end: vi.fn(),
        releaseSettledPrefix: vi.fn(() => 0),
        suppressSettledPrefix: vi.fn(() => 0),
        clearSettled: vi.fn(() => 0),
        dropSettled: vi.fn(),
        resetActive: vi.fn(() => true),
        clear: vi.fn(),
        getImageData: vi.fn(),
      },
    },
    liveInkStyleFor: vi.fn(() => ({})),
    liveRetainedMediaDraftDirectRef: { current: false },
    liveRetainedMediaOverlayRendererRef: { current: { hasSettledStrokes: false, resetActive: vi.fn() } },
    liveStampDraftDirectRef: { current: false },
    liveStampOverlayRendererRef: { current: { hasSettledStrokes: false, resetActive: vi.fn() } },
    liveWetInkDraftDirectRef: { current: false },
    liveWetInkOverlayRendererRef: { current: { hasSettledStrokes: false, isNativeSurfaceReady: false, resetActive: vi.fn() } },
    livingInkAdmissionReadinessRef: { current: { state: "unavailable" } },
    livingInkCoordinatorRef: { current: null },
    livingInkFinalizingRef: { current: false },
    livingInkMode: false,
    livingInkOverlaySurfaceRef: { current: null },
    livingInkPhysicalModeEnabled: false,
    livingInkStrokeRef: { current: null },
    livingInkWaterNoopStrokeIdsRef: { current: new Set() },
    nextGpuLiveOperationOrderKey: vi.fn(() => 1),
    pendingGpuDrawAuthoritiesRef: { current: new Set() },
    pendingGpuStrokesRef: { current: overrides.pendingGpuStrokes ?? [] },
    pendingStrokeAdmission: vi.fn(() => ({ active: false, defer: vi.fn(), clear: vi.fn() })),
    pendingStrokeAdmissionRef: { current: null },
    pendingStrokeAdmissionScopeRef: { current: {} },
    pendingStrokeCommitsRef: { current: null },
    postCorrection: overrides.postCorrection ?? 0,
    releaseDrawingPointerSession: vi.fn(),
    releasePendingStrokeCheckpoint: vi.fn(),
    resolveStudioStampBrushStyle: vi.fn(() => null),
    resolveStudioStrokeSurfaceRoute: vi.fn(({ gpuAdmitted, liveInkAdmitted }: { gpuAdmitted?: boolean; liveInkAdmitted?: boolean }) => ({
      kind: gpuAdmitted ? "gpu" : liveInkAdmitted ? "live-ink" : "konva",
      routeKey: "route-1",
    })),
    salvageRejectedStroke: vi.fn(),
    scheduleLiveDrawPressure: vi.fn(),
    selectStudioLiveStrokeMedia: selectSpy,
    setError: vi.fn(),
    setLiveDraftShapeKind: vi.fn(),
    setUnloadGuardArmed: vi.fn(),
    stageRef: { current: { batchDraw: vi.fn() } },
    stopQuickShapeTracking: vi.fn(),
    strokeAdmissionCommitFlushRef: { current: false },
    studioCrdtDocumentRef: { current: null },
    studioLiveBrushPressure: vi.fn(() => 0.5),
    studioLiveInkFastOverlaySupportsStyle: vi.fn(() => true),
    studioLivingInkSupportsElement: vi.fn(() => false),
    studioPostCorrectionRunsDuringPointerContact: vi.fn(() => false),
    studioStrokeSurfaceEpochRef: { current: 1 },
    studioStrokeSurfaceRouteRef: { current: null },
    webGpuBackendRef: { current: "webgpu" },
    webGpuCanvasHandleRef,
    ...overrides.predicates,
  };
  return {
    begin: bindStudioDrawLiveSurfaces(host as unknown as StudioLiveSurfaceHost),
    host,
    selectSpy,
    gpuLiveInkSessionDemotedRef,
  };
}

describe("studio-live-surface-start WebGPU 4x Retina 및 세션 강등 사전 게이팅", () => {
  const originalDpr = window.devicePixelRatio;

  afterEach(() => {
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      writable: true,
      value: originalDpr,
    });
    vi.restoreAllMocks();
  });

  it("effectiveScale * dpr <= 4 이고 강등되지 않은 상태에서는 stroke 시작 전 hardwareReady=true 를 전달한다", () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, writable: true, value: 2 });
    const { begin, selectSpy } = createHost({ effScale: 2, demoted: false, gpuAvailable: true });
    begin(makePenStroke(), makePointerEvent(), { x: 10, y: 10 });
    expect(selectSpy).toHaveBeenCalledOnce();
    expect(selectSpy.mock.calls[0]?.[1]?.hardwareReady).toBe(true);
  });

  it("줌*DPR이 4를 초과하면 stroke 시작 전에 hardwareReady=false 로 게이팅해 canvas2d로 시작한다", () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, writable: true, value: 2 });
    const { begin, selectSpy } = createHost({ effScale: 2.5, demoted: false, gpuAvailable: true });
    begin(makePenStroke(), makePointerEvent(), { x: 10, y: 10 });
    expect(selectSpy).toHaveBeenCalledOnce();
    expect(selectSpy.mock.calls[0]?.[1]?.hardwareReady).toBe(false);
    expect(selectSpy.mock.results[0]?.value).toEqual({ kind: "canvas2d" });
  });

  it("세션에서 GPU 라이브 잉크가 한 번 강등되면 다음 획 시작부터 즉시 hardwareReady=false 로 시작한다", () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, writable: true, value: 1 });
    const { begin, selectSpy } = createHost({ effScale: 1, demoted: true, gpuAvailable: true });
    begin(makePenStroke(), makePointerEvent(), { x: 10, y: 10 });
    expect(selectSpy).toHaveBeenCalledOnce();
    expect(selectSpy.mock.calls[0]?.[1]?.hardwareReady).toBe(false);
    expect(selectSpy.mock.results[0]?.value).toEqual({ kind: "canvas2d" });
  });

  it("후보정(postCorrection > 0) 활성 시 자동 모드에서는 깜빡임 없는 동기 Canvas2D 오버레이를 획 시작 전에 선택한다", () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, writable: true, value: 2 });
    const { begin, selectSpy } = createHost({ effScale: 1, postCorrection: 2, gpuAvailable: true });
    begin(makePenStroke(), makePointerEvent(), { x: 10, y: 10 });
    expect(selectSpy).toHaveBeenCalledOnce();
    expect(selectSpy.mock.calls[0]?.[1]?.hardwareReady).toBe(false);
    expect(selectSpy.mock.results[0]?.value).toEqual({ kind: "canvas2d" });
  });

  it("대기 중인 GPU 획이 남아 있는 연속 획 시작 시 자동 모드에서는 동기 Canvas2D 오버레이를 선택한다", () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, writable: true, value: 1 });
    const { begin, selectSpy } = createHost({
      effScale: 1,
      pendingGpuStrokes: [{ id: "prev-gpu-stroke" }],
      gpuAvailable: true,
    });
    begin(makePenStroke(), makePointerEvent(), { x: 10, y: 10 });
    expect(selectSpy).toHaveBeenCalledOnce();
    expect(selectSpy.mock.calls[0]?.[1]?.hardwareReady).toBe(false);
    expect(selectSpy.mock.results[0]?.value).toEqual({ kind: "canvas2d" });
  });
});

describe("브러시로 지우는 획의 시작", () => {
  const predicates = { isDirectLiveDraftEl, isStudioPixelPencilRenderMode };

  it.each(["pen", "calligraphy", "watercolor", STUDIO_PIXEL_PENCIL_RENDER_MODE])("%s: 직접 그리는 길로 가지 않고 초안 저장소에 올린다", (brush) => {
    const { begin, host } = createHost({ predicates });
    const erase = toStudioBrushEraseStroke(makePenStroke({ brush }));
    expect(begin(erase, makePointerEvent(), { x: 10, y: 10 })).toBe(true);
    expect(host).toMatchObject({ liveDraftDirectRef: { current: false }, liveDraftVisualRef: { current: null } });
    expect(host.draftPreviewStoreRef).toMatchObject({ current: { setActive: expect.any(Function) } });
    expect(Reflect.get(Reflect.get(host.draftPreviewStoreRef ?? {}, "current"), "setActive")).toHaveBeenCalledWith(erase);
  });

  it("둥근 지우개는 지금처럼 바로 그린다", () => {
    const { begin, host } = createHost({ predicates });
    const round = makePenStroke({ mode: "eraser" });
    expect(begin(round, makePointerEvent(), { x: 10, y: 10 })).toBe(true);
    expect(host).toMatchObject({ liveDraftDirectRef: { current: true }, liveDraftVisualRef: { current: round } });
  });

  it("지연 표면 진입 시 structuredClone 없이 drawingInputSettingsRef 스냅샷을 격리한다", () => {
    const structuredCloneSpy = vi.spyOn(globalThis, "structuredClone");
    const defer = vi.fn();
    const inputRef = {
      current: {
        vanishingPoints: [{ x: 12, y: 24 }],
        appSettings: defaultStudioAppSettings(),
      },
    };
    const { begin, host } = createHost({
      predicates: {
        ...predicates,
        livingInkFinalizingRef: { current: true },
        drawingInputSettingsRef: inputRef,
        getFinishQueuedStudioDrawingPointer: () => vi.fn(),
        pendingStrokeAdmission: vi.fn(() => ({ active: true, defer, clear: vi.fn() })),
      },
    });
    expect(begin(makePenStroke(), makePointerEvent(), { x: 10, y: 10 })).toBe(true);
    expect(defer).toHaveBeenCalledOnce();
    expect(structuredCloneSpy).not.toHaveBeenCalled();

    const deferredEntry = defer.mock.calls[0]?.[0] as {
      admit: (stroke: DrawEl, complete: boolean) => boolean;
    };
    inputRef.current.vanishingPoints[0]!.x = 999;
    inputRef.current.appSettings.touch.oneFingerDrag = "pan";
    (host.livingInkFinalizingRef as { current: boolean }).current = false;
    (host.pendingStrokeAdmissionRef as { current: { canResume: () => boolean } | null }).current = {
      canResume: () => true,
    };

    expect(deferredEntry.admit(makePenStroke(), true)).toBe(true);
    expect((host.drawingInputSettingsRef as { current: typeof inputRef.current }).current).toMatchObject({
      vanishingPoints: [{ x: 12, y: 24 }],
      appSettings: { touch: { oneFingerDrag: defaultStudioAppSettings().touch.oneFingerDrag } },
    });
  });
});
