// @vitest-environment jsdom

/** 투명색을 켜고 그은 획이, 같은 손놀림의 펜 획을 지우개로 바꾼 것과 같은지 실제 포인터 경로로 본다. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isStudioBrushEraseStroke, toStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { resetStudioRebelleEnvironmentForTests, setStudioRebelleEnvironment } from "../brush/studio-rebelle-physics-store";
import { setStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import { createBrushStudioV6Program } from "../brush/stroke-sandbox/brush-studio-engine";
import { createBrushStudioV6ProductBrush } from "../brush/stroke-sandbox/brush-studio-product-bridge";
import { createDefaultPerspectiveGuide } from "../drawing/studio-perspective-guide-authoring";
import { studioDrawElementToCrdtStroke } from "../live/studio-crdt-draw-bridge";
import type { DrawEl } from "../studio-element-model";
import { resetStudioReliabilityStatus } from "../studio-reliability-status-store";
import { resetStudioStrokeFocusActivityForTests } from "../studio-stroke-focus-activity";
import { createStudioAdvancedRulerOfType } from "../workspace/advanced-ruler-document";
import { disposeStudioSafeModeRuntime } from "../workspace/safe-mode-runtime";
import { EMPTY_FREEHAND_OBJECT_SNAP_LATCH } from "../workspace/smart-guides";
import { resetStudioDrawingStabilityTelemetryForTests } from "./studio-cuttoon-drawing-stability-telemetry";
import {
  createLiveStageStabilityHarness,
  createTestStagePointerEvent,
} from "./studio-cuttoon-stage-pointers-stability-fixture";

type Harness = ReturnType<typeof createLiveStageStabilityHarness>;
type Host = Readonly<Record<string, unknown>>;

const SAMPLE_COUNT = 24;
/** 한 번에 배달되는 표본 묶음의 끝. 하나씩 오다가 넷·일곱 개가 몰려 오기도 한다. */
const DELIVERIES = [1, 2, 3, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22];

let open: Harness | null = null;
beforeEach(() => {
  let now = 5000;
  vi.spyOn(performance, "now").mockImplementation(() => (now += 9));
});
afterEach(() => {
  open?.transport.dispose();
  open = null;
  setStudioTransparentColorActive(false);
  resetStudioRebelleEnvironmentForTests();
  disposeStudioSafeModeRuntime();
  resetStudioReliabilityStatus();
  resetStudioStrokeFocusActivityForTests();
  resetStudioDrawingStabilityTelemetryForTests();
  vi.restoreAllMocks();
});

interface StrokeOptions {
  readonly shiftKey?: boolean;
  readonly buttons?: number;
  /** 떼기 직전에 필압이 꺼졌다 튀는 끝. */
  readonly pressureSpike?: boolean;
  /** 떼는 순간에도 필압을 보내는 태블릿. */
  readonly releasePressure?: number;
  /** 같은 필압·기울기로 짧고 곧게 긋는다. 몰려 온 표본을 솎아도 모양이 그대로인 획이다. */
  readonly straight?: boolean;
  readonly beforeLift?: () => void;
}

function penEvent(type: string, index: number, options: StrokeOptions, coalesced: PointerEvent[] = []): PointerEvent {
  const t = index / (SAMPLE_COUNT - 1);
  const spike = options.pressureSpike ? { [SAMPLE_COUNT - 3]: 0.02, [SAMPLE_COUNT - 2]: 0.95 }[index] : undefined;
  const event = createTestStagePointerEvent(type, {
    pointerId: 7,
    pointerType: "pen",
    clientX: 100 + (options.straight ? 60 : 190) * t,
    clientY: 120 + (options.straight ? 0 : 45 * Math.sin(t * Math.PI * 1.5)),
    pressure: type === "pointerup"
      ? options.releasePressure ?? 0
      : spike ?? (options.straight ? 0.6 : 0.35 + 0.5 * Math.sin(t * Math.PI)),
    timeStamp: 1000 + 8 * index,
    ...(type === "pointerup" ? {} : { buttons: options.buttons ?? 1 }),
    coalesced,
  });
  if (options.shiftKey) Object.defineProperty(event, "shiftKey", { value: true });
  const turn = options.straight ? 0 : t;
  return Object.assign(event, {
    tiltX: 20 + 25 * turn,
    tiltY: -10 - 20 * turn,
    twist: 30 + 200 * turn,
    tangentialPressure: -0.4 + 0.8 * turn,
    altitudeAngle: 1.1 - 0.4 * turn,
    azimuthAngle: 0.3 + 2 * turn,
    width: 6 + 4 * turn,
    height: 5 + 3 * turn,
  });
}

function drawLive(host: Host, options: StrokeOptions = {}): Harness {
  open?.transport.dispose();
  const h = createLiveStageStabilityHarness({ host });
  open = h;
  const down = penEvent("pointerdown", 0, options);
  h.stage.setPointersPositions(down);
  h.pointers.onStageDown(h.stageEvent(down));
  let next = 1;
  for (const last of DELIVERIES) {
    const samples: PointerEvent[] = [];
    for (; next <= last; next += 1) samples.push(penEvent("pointermove", next, options));
    h.windowTarget.dispatchEvent(penEvent("pointermove", last, options, samples));
  }
  options.beforeLift?.();
  h.windowTarget.dispatchEvent(penEvent("pointerup", SAMPLE_COUNT - 1, options));
  return h;
}

function lastDraw(h: Harness): DrawEl {
  const committed = h.committedBatches.at(-1)?.at(-1);
  if (committed?.type !== "draw") throw new Error("획이 커밋되지 않았다");
  return committed;
}
const draw = (host: Host, options?: StrokeOptions): DrawEl => lastDraw(drawLive(host, options));

/** 같은 손놀림을 펜으로 한 번, 투명색으로 한 번 긋는다. */
function drawBoth(host: Host, options?: StrokeOptions): { pen: DrawEl; erase: DrawEl } {
  setStudioTransparentColorActive(false);
  const pen = draw(host, options);
  setStudioTransparentColorActive(true);
  return { pen, erase: draw(host, options) };
}

const named = (brush: string, extra: Host = {}): Host => ({
  brush, activeCatalogBrush: { id: brush, name: brush }, ...extra,
});
const material = createBrushStudioV6ProductBrush(createBrushStudioV6Program("oil-hair-mixer"));
const ring = createStudioAdvancedRulerOfType("concentric", {
  id: "ring", name: "동심원", canvasWidth: 800, canvasHeight: 800,
});

const HOSTS: Readonly<Record<string, Host>> = {
  "기본 펜": {},
  "손떨림 보정": { stabilizer: 3 },
  "정밀 보정": { stabilizer: 3, stabilizerMode: "precision" },
  "속도 필압": { useVelocityPressure: true, velocitySensitivity: 1 },
  연필: named("pencil", { brushOpacity: 0.55, tiltEnabled: true, tipAngle: 30, tipRoundness: 0.5 }),
  "반투명 마커": named("marker", { brushOpacity: 0.6, strokeWidth: 16 }),
  캘리그래피: named("calligraphy", { strokeWidth: 12, tiltEnabled: true }),
  "캘리그래피 손떨림 보정": named("calligraphy", { strokeWidth: 12, stabilizer: 4 }),
  "도장 브러시": named("ink-particle", { brushDynamics: { presetId: "ink-particle" } }),
  "도장 브러시 손떨림 보정": named("ink-particle", { brushDynamics: { presetId: "ink-particle" }, stabilizer: 4 }),
  "혼합 모드가 있는 브러시": named("ink-particle", {
    brushDynamics: { presetId: "ink-particle", composite: { mode: "multiply" } },
  }),
  "재질 브러시": named(material.brushId, { brushEnginePrograms: material.enginePrograms, strokeWidth: 24 }),
  "재질 브러시 손떨림 보정": named(material.brushId, { brushEnginePrograms: material.enginePrograms, stabilizer: 4 }),
  "펜 떼기 꼬리": { brushDynamics: { liftTail: 0.5 } },
  대칭: { symmetryType: "vertical", symmetryCenterX: 200, symmetryCenterY: 200 },
  "휜 자": { drawingAssistDocument: { advanced: { rulers: [ring], activeSnapRulerId: ring.id } } },
  "투시 자": { perspectiveRulerActive: true, vanishingPoints: [{ x: 500, y: 260 }] },
  "투시 안내선": {
    drawingPerspectiveGuide: {
      enabled: true, snapEnabled: true, canvas: { width: 800, height: 800 },
      guide: createDefaultPerspectiveGuide("two-point", { width: 800, height: 800 }),
    },
  },
  "그림에 붙이기": {
    snapEnabled: true,
    elements: [{
      id: "box", type: "draw", kind: "rect", mode: "pen", points: [180, 90, 260, 128],
      stroke: "#111827", strokeWidth: 1, opacity: 1,
    }],
    nodeRefsRef: { current: {} },
    mainLayerRef: { current: null },
    freehandObjectSnapLatchRef: { current: EMPTY_FREEHAND_OBJECT_SNAP_LATCH },
  },
};
const FREE_STROKE_HOSTS = new Set(["휜 자", "투시 자", "투시 안내선", "그림에 붙이기"]);

describe("투명색으로 그은 획 · 실제 포인터 경로", () => {
  for (const direct of [true, false]) {
    it.each(Object.keys(HOSTS))(`%s: 펜 획을 지우개로 바꾼 것과 같다 (${direct ? "바로 그리는" : "다시 그리는"} 화면)`, (label) => {
      const host = { ...HOSTS[label], liveDraftDirectRef: { current: direct } };
      const { pen, erase } = drawBoth(host);
      expect(pen.mode).toBe("pen");
      expect(isStudioBrushEraseStroke(erase)).toBe(true);
      expect(erase).toEqual({ ...toStudioBrushEraseStroke(pen), id: erase.id });
      // 자와 붙이기는 실제로 획을 옮겨야 이 시험이 뜻이 있다.
      if (FREE_STROKE_HOSTS.has(label)) expect(pen.points).not.toEqual(draw({}).points);
      expect(() => studioDrawElementToCrdtStroke("page-1", erase)).not.toThrow();
    });
  }

  it("Shift 직선과 필압이 튀는 끝도 펜과 같다", () => {
    for (const options of [{ shiftKey: true }, { pressureSpike: true }]) {
      const { pen, erase } = drawBoth({}, options);
      expect(pen.points).toHaveLength(options.shiftKey ? 4 : pen.pressures!.length * 2);
      expect(erase, JSON.stringify(options)).toEqual({ ...toStudioBrushEraseStroke(pen), id: erase.id });
    }
  });

  it("재질 브러시는 필압 곡선을 거치지 않고, 몰려 온 표본도 버리지 않는다", () => {
    const curve = { pressureCurve: 2.7, pressureMinSize: 0.8 };
    const straight = { straight: true, releasePressure: 0.45 };
    // 같은 손놀림이 기본 펜에서는 솎여야 이 시험이 뜻이 있다.
    expect(draw(curve, straight).points.length).toBeLessThan(SAMPLE_COUNT * 2);
    for (const stabilizer of [0, 4]) {
      const host = { ...HOSTS["재질 브러시"], ...curve, stabilizer };
      const { pen, erase } = drawBoth(host, straight);
      if (stabilizer === 0) expect(pen.points).toHaveLength(SAMPLE_COUNT * 2);
      expect(pen.pressures?.at(-1)).toBeCloseTo(0.45, 6);
      expect(erase, `손떨림 보정 ${stabilizer}`).toEqual({ ...toStudioBrushEraseStroke(pen), id: erase.id });
    }
  });

  it("기울인 젖은 종이의 물길도 펜과 같다", () => {
    setStudioRebelleEnvironment({ tiltXDeg: 30, tiltYDeg: -20 });
    const { pen, erase } = drawBoth(named("watercolor--curtis-bake", { strokeWidth: 28, brushOpacity: 0.55 }));
    expect(pen.wetPaperEnvironment).toBeDefined();
    expect(erase.wetPaperEnvironment).toEqual(pen.wetPaperEnvironment);
  });

  it("획을 긋는 중에 투명색을 꺼도 그 획은 끝까지 지운다", () => {
    setStudioTransparentColorActive(true);
    const stroke = draw({}, { beforeLift: () => setStudioTransparentColorActive(false) });
    expect(isStudioBrushEraseStroke(stroke)).toBe(true);
  });

  it("지우개 도구와 펜 뒤쪽 지우개는 투명색을 켜도 둥근 지우개다", () => {
    const eraserTool = draw({ drawMode: "eraser" });
    const eraserEnd = draw({}, { buttons: 32 });
    setStudioTransparentColorActive(true);
    for (const [plain, stroke] of [
      [eraserTool, draw({ drawMode: "eraser" })],
      [eraserEnd, draw({}, { buttons: 32 })],
    ] as const) {
      expect(plain.mode).toBe("eraser");
      expect(stroke).toEqual({ ...plain, id: stroke.id });
    }
  });

  it("도형·도트·올가미 채우기는 투명색을 켜도 그대로 칠한다", () => {
    for (const drawMode of ["shape", "pixel", "lasso-fill"]) {
      const host = {
        drawMode,
        ...(drawMode === "pixel" ? { brush: "pixel" } : {}),
        quickShapeConvertedRef: { current: false },
        quickShapeLivePointerOffsetRef: { current: null },
        drawingGesturePreviewPublisherRef: {
          current: { begin: vi.fn(), append: vi.fn(), replaceShape: vi.fn(), end: vi.fn(() => true), cancel: vi.fn() },
        },
      };
      const { pen, erase } = drawBoth(host);
      expect(erase, drawMode).toEqual({ ...pen, id: erase.id });
    }
  });

  it("스마트 도형으로 바뀌지 않는다", () => {
    setStudioTransparentColorActive(true);
    const h = drawLive({ quickShapeActive: true });
    expect(h.host.startQuickShapeTracking).not.toHaveBeenCalled();
    expect(h.host.stopQuickShapeTracking).toHaveBeenCalled();
    setStudioTransparentColorActive(false);
    expect(drawLive({ quickShapeActive: true }).host.startQuickShapeTracking).toHaveBeenCalledTimes(1);
  });

  it("아직 화면 위에만 떠 있는 앞 획은 먼저 그림에 넣고 지운다", () => {
    // 둥근 지우개는 앞 획이 떠 있는 덮개 위에서 바로 지우지만, 브러시로 지우는 획은 그 덮개에 들어가지 않는다.
    const waiting = draw(named("calligraphy"));
    const flushedBeforeDrawing = (drawMode: string): boolean => {
      const flush = vi.fn(() => true);
      const h = drawLive({
        drawMode,
        pendingStrokeCommitsRef: { current: { pageId: "page-1", strokes: [waiting] } },
        liveRetainedMediaOverlayRendererRef: { current: { isActive: false, hasSettledStrokes: true } },
        flushPendingStrokeCommitsRef: { current: flush },
      });
      const start = vi.mocked(h.host.beginStudioDrawLiveSurfaces as (...args: unknown[]) => boolean);
      return (flush.mock.invocationCallOrder[0] ?? Infinity) < start.mock.invocationCallOrder[0]!;
    };
    expect(flushedBeforeDrawing("eraser")).toBe(false);
    setStudioTransparentColorActive(true);
    expect(flushedBeforeDrawing("pen")).toBe(true);
  });
});
