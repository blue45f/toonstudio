import { describe, expect, it, vi } from "vitest";

import type { StudioDrawingPointerTransportPorts } from "../brush/studio-drawing-pointer-transport";
import {
  beginStudioStrokePointerSession,
  type StudioPointerEventLike,
} from "../canvas/studio-pointer-input";
import {
  appendStudioAuthoritativeInk,
  createStudioPredictedInkTailState,
} from "../workspace/predicted-ink-tail";
import { createStudioRawPenInkPreviewState } from "../workspace/raw-pen-ink-preview";
import type { StudioCuttoonStagePointersApi } from "./studio-cuttoon-stage-pointers-api";
import { bindStudioCuttoonStagePointersPublish } from "./studio-cuttoon-stage-pointers-publish";
import type { StudioCuttoonStagePointersHost } from "./studio-cuttoon-stage-pointers-types";

function pointerEvent(
  type: string,
  overrides: Partial<PointerEvent & StudioPointerEventLike> = {},
): PointerEvent {
  return {
    type,
    pointerId: 17,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
    buttons: 1,
    clientX: 40,
    clientY: 60,
    pressure: 0.5,
    timeStamp: 10,
    target: null,
    ...overrides,
  } as PointerEvent;
}

function createHarness(input: {
  readonly pointerType: "pen" | "touch" | "mouse";
  readonly pointerId?: number;
  readonly withRawPenState?: boolean;
}) {
  const down = pointerEvent("pointerdown", {
    pointerType: input.pointerType,
    pointerId: input.pointerId ?? 17,
  });
  const session = beginStudioStrokePointerSession(down);
  if (!session) throw new Error("expected an active pointer session");

  let capturedPorts: StudioDrawingPointerTransportPorts | null = null;
  const updateBrushCursor = vi.fn();
  const updateStrokeGuide = vi.fn();
  const applyPrediction = vi.fn();
  const stage = { id: "stage" };
  const initialTail = appendStudioAuthoritativeInk(createStudioPredictedInkTailState(), {
    points: [10, 20],
    pressures: [0.5],
  }).state;
  const rawState = input.withRawPenState
    ? createStudioRawPenInkPreviewState({
      pointerId: session.pointerId,
      generation: 1,
      eligibility: {
        enabled: true,
        pointerType: "pen",
        tool: "draw",
        strokeMode: "pen",
        strokeKind: "freehand",
        directCanvas2d: true,
        opacity: 1,
        fillActive: false,
        symmetryType: "none",
        gpuActive: false,
        stampActive: false,
        stabilizerActive: false,
        postCorrectionActive: false,
        rulerActive: false,
        shiftActive: false,
      },
      authoritativeTail: initialTail,
    })
    : null;
  if (input.withRawPenState && !rawState) {
    throw new Error("expected a non-null raw pen ink preview state");
  }
  const rawPenInkPreviewStateRef = { current: rawState };
  const velocityState = { lastTimeMs: 0, lastX: 0, lastY: 0, smoothedSpeed: 0, pressure: 0.5 };
  const drawing = {
    id: "stroke-1",
    kind: "freehand",
    mode: "pen",
    brush: "ink-pen",
    points: [10, 20],
    pressureModel: "direct",
  };
  const host = {
    appSettingsRef: {
      current: {
        general: {
          brushCursorStyle: "circle",
          showStrokeGuide: true,
        },
      },
    },
    brushCursorRef: { current: {} },
    canvasW: 800,
    causalPostCorrectionStateRef: { current: null },
    colorWheelTimerRef: { current: null },
    currentRawPenInkPreviewEligibility: () => ({
      enabled: true,
      pointerType: "pen",
      tool: "draw",
      strokeMode: "pen",
      strokeKind: "freehand",
      directCanvas2d: true,
      opacity: 1,
      fillActive: false,
      symmetryType: "none",
      gpuActive: false,
      stampActive: false,
      stabilizerActive: false,
      postCorrectionActive: false,
      rulerActive: false,
      shiftActive: false,
    }),
    discardDrawingPointerSession: vi.fn(),
    drawMode: "pen",
    drawingFixedRateFilterRef: { current: null },
    drawingFixedRatePumpClockRef: { current: null },
    drawingFixedRatePumpFrameRef: { current: null },
    drawingFixedRateSampleClockRef: { current: null },
    drawingGesturePreviewPublisherRef: { current: { append: vi.fn() } },
    drawingInputSettingsRef: { current: { stabilizer: 3 } },
    drawingLastAuthoritativePointerRef: { current: down },
    drawingPointerTransportRef: {
      current: {
        getSession: () => session,
        updatePorts: (ports: StudioDrawingPointerTransportPorts) => {
          capturedPorts = ports;
        },
      },
    },
    drawingRef: { current: drawing },
    drawingVelocityPressureRef: { current: velocityState },
    inkMeshLivePreviewRuntimeRef: { current: null },
    liveDraftDirectRef: { current: true },
    liveInkPredictionRendererRef: { current: { apply: applyPrediction, clear: vi.fn() } },
    liveStampDraftDirectRef: { current: false },
    noteQuickShapePointerMoved: vi.fn(),
    predictedInkTailStateRef: { current: null },
    pressureCurve: 1,
    pressureMinSize: 0.1,
    rawPenInkPreviewStateRef,
    stabilizer: 3,
    stagePointerFrameMapperCacheRef: {
      current: {
        mapperFor: () => ({
          pointFor: (event: PointerEvent) => ({ x: event.clientX, y: event.clientY }),
        }),
      },
    },
    stageRef: { current: stage },
    strokeGuideRef: { current: {} },
    tool: "draw",
    useVelocityPressure: false,
    velocitySensitivity: 0.5,
    appendAuthoritativePredictedInkState: vi.fn(),
    appendCausalPostCorrectionState: vi.fn(),
    appendStudioHokusaiAuthoritativeSuffix: vi.fn(),
    appendStudioLivingInkAuthoritativeSuffix: vi.fn(),
    flushDirectLiveDraftNow: vi.fn(),
    liveBrushPressureSamplesFor: () => [0.5],
    liveInkStyleFor: () => ({ color: "#000000", width: 2, opacity: 1 }),
  } as unknown as StudioCuttoonStagePointersHost;

  const api = {
    appendDrawingCrdtSampleSuffix: vi.fn(),
    appendFixedRateStrokeSamples: vi.fn(),
    consumeFreehandPointerBatch: vi.fn(() => true),
    finishDrawingPointer: vi.fn(),
    updateBrushCursor,
    updateStrokeGuide,
  } as unknown as StudioCuttoonStagePointersApi;

  bindStudioCuttoonStagePointersPublish(host, api);
  if (!capturedPorts) throw new Error("expected ports to be registered");
  const ports: StudioDrawingPointerTransportPorts = capturedPorts;

  return {
    ports,
    stage,
    rawState,
    rawPenInkPreviewStateRef,
    velocityState,
    updateBrushCursor,
    updateStrokeGuide,
    applyPrediction,
    api,
  };
}

describe("studio-cuttoon-stage-pointers-publish: onRawPreviewMove", () => {
  it.each(["touch", "mouse"] as const)(
    "updates cursor and stroke guide for matching %s raw events without touching raw pen ink preview state",
    (pointerType) => {
      const harness = createHarness({ pointerType, pointerId: 17, withRawPenState: true });
      const initialRawState = harness.rawPenInkPreviewStateRef.current;
      const initialVelocity = { ...harness.velocityState };
      const matchingRaw = pointerEvent("pointerrawupdate", {
        pointerType,
        pointerId: 17,
        clientX: 120,
        clientY: 240,
        timeStamp: 12,
      });

      harness.ports.onRawPreviewMove(matchingRaw);

      expect(harness.updateBrushCursor).toHaveBeenCalledTimes(1);
      expect(harness.updateBrushCursor).toHaveBeenCalledWith(
        harness.stage,
        matchingRaw,
        { x: 120, y: 240 },
        true,
      );
      expect(harness.updateStrokeGuide).toHaveBeenCalledWith(120, 240, true);
      expect(harness.applyPrediction).not.toHaveBeenCalled();
      expect(harness.rawPenInkPreviewStateRef.current).not.toBeNull();
      expect(harness.rawPenInkPreviewStateRef.current).toBe(initialRawState);
      expect(harness.velocityState).toEqual(initialVelocity);
      expect(harness.api.consumeFreehandPointerBatch).not.toHaveBeenCalled();
    },
  );

  it("ignores mismatched pointerId and pointerType raw preview events", () => {
    const harness = createHarness({ pointerType: "touch", pointerId: 17 });

    harness.ports.onRawPreviewMove(
      pointerEvent("pointerrawupdate", { pointerType: "touch", pointerId: 18, timeStamp: 11 }),
    );
    harness.ports.onRawPreviewMove(
      pointerEvent("pointerrawupdate", { pointerType: "pen", pointerId: 17, timeStamp: 12 }),
    );

    expect(harness.updateBrushCursor).not.toHaveBeenCalled();
    expect(harness.updateStrokeGuide).not.toHaveBeenCalled();
    expect(harness.applyPrediction).not.toHaveBeenCalled();
  });

  it("preserves the raw pen ink prediction path for matching pen raw events", () => {
    const harness = createHarness({ pointerType: "pen", pointerId: 17, withRawPenState: true });
    const rawPen = pointerEvent("pointerrawupdate", {
      pointerType: "pen",
      pointerId: 17,
      clientX: 90,
      clientY: 110,
      timeStamp: 12,
    });

    harness.ports.onRawPreviewMove(rawPen);

    expect(harness.applyPrediction).toHaveBeenCalledTimes(1);
    expect(harness.updateBrushCursor).toHaveBeenCalledTimes(1);
    expect(harness.updateStrokeGuide).toHaveBeenCalledWith(90, 110, true);
  });

  it("short-circuits foley onStrokeMove before invoking it when foley and nib VFX are both inactive", () => {
    const key = Symbol.for("toonstudio.liveStrokeFoleyBridge");
    const hostGlobal = globalThis as Record<PropertyKey, unknown>;
    const prev = hostGlobal[key];
    const onStrokeMove = vi.fn();
    let active = false;
    hostGlobal[key] = {
      isLiveFoleyOrNibVfxActive: () => active,
      studioLiveStrokeFoley: { onStrokeMove, onStrokeEnd: vi.fn() },
    };
    try {
      const harness = createHarness({ pointerType: "pen", pointerId: 17 });
      const move = pointerEvent("pointermove", { pointerType: "pen", pointerId: 17, clientX: 60, clientY: 80, timeStamp: 20 });
      harness.ports.onAuthoritativeMove(move);
      expect(onStrokeMove).not.toHaveBeenCalled();

      active = true;
      harness.ports.onAuthoritativeMove(move);
      expect(onStrokeMove).toHaveBeenCalledTimes(1);
    } finally {
      if (prev === undefined) delete hostGlobal[key];
      else hostGlobal[key] = prev;
    }
  });
});
