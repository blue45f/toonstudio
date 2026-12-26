// @vitest-environment jsdom

/** 실제 펜 대기·움직임·떼기 경로를 거친 획에 펜 떼기 꼬리가 붙는지, 붙지 말아야 할 때 그대로인지 본다. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { createDefaultPerspectiveGuide } from "../drawing/studio-perspective-guide-authoring";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { StudioCrdtLiveStrokePublisher } from "../live/studio-crdt-live-stroke-publisher";
import { studioCrdtStrokeToDrawElement } from "../live/studio-crdt-page-bridge";
import { StudioPendingStrokeAdmissionQueue } from "../live/studio-pending-stroke-admission";
import type { DrawEl } from "../studio-element-model";
import { resetStudioStrokeFocusActivityForTests } from "../studio-stroke-focus-activity";
import { resetStudioReliabilityStatus } from "../studio-reliability-status-store";
import { createStudioAdvancedRulerOfType } from "../workspace/advanced-ruler-document";
import { disposeStudioSafeModeRuntime } from "../workspace/safe-mode-runtime";
import { resetStudioDrawingStabilityTelemetryForTests } from "./studio-cuttoon-drawing-stability-telemetry";
import {
  createLiveStageStabilityHarness,
  createTestStagePointerEvent,
} from "./studio-cuttoon-stage-pointers-stability-fixture";

type Harness = ReturnType<typeof createLiveStageStabilityHarness>;

let open: Harness | null = null;
afterEach(() => {
  open?.transport.dispose();
  open = null;
  disposeStudioSafeModeRuntime();
  resetStudioReliabilityStatus();
  resetStudioStrokeFocusActivityForTests();
  resetStudioDrawingStabilityTelemetryForTests();
  vi.restoreAllMocks();
});

/** 8 ms 마다 12 px 씩 오른쪽으로 여덟 번 움직인 뒤 뗀다. 뗀 자리는 (196, 60) 이다. */
function flickLive(
  host: Readonly<Record<string, unknown>>,
  options: { restMs?: number; shiftKey?: boolean; end?: "pointerup" | "pointercancel"; beforeLift?: (h: Harness) => void } = {},
): Harness {
  open?.transport.dispose();
  const h = createLiveStageStabilityHarness({ host });
  open = h;
  const event = (type: string, x: number, timeStamp: number) => {
    const created = createTestStagePointerEvent(type, {
      pointerId: 3, pointerType: "mouse", clientX: x, clientY: 60, pressure: 0.5, timeStamp,
    });
    if (options.shiftKey) Object.defineProperty(created, "shiftKey", { value: true });
    return created;
  };
  const down = event("pointerdown", 100, 1000);
  h.stage.setPointersPositions(down);
  h.pointers.onStageDown(h.stageEvent(down));
  for (let step = 1; step <= 8; step += 1) h.windowTarget.dispatchEvent(event("pointermove", 100 + 12 * step, 1000 + 8 * step));
  options.beforeLift?.(h);
  h.windowTarget.dispatchEvent(event(options.end ?? "pointerup", 196, 1064 + (options.restMs ?? 8)));
  return h;
}
function lastDraw(h: Harness): DrawEl {
  const committed = h.committedBatches.at(-1)?.at(-1);
  if (committed?.type !== "draw") throw new Error("획이 커밋되지 않았다");
  return committed;
}
const flick = (...input: Parameters<typeof flickLive>): DrawEl => lastDraw(flickLive(...input));
const endX = (stroke: DrawEl) => stroke.points.at(-2)!;
const samples = (stroke: DrawEl) => stroke.points.length / 2;

const TAIL = { brushDynamics: { liftTail: 0.5 } };

describe("펜 떼기 꼬리 · 실제 포인터 경로", () => {
  it.each([175, 40])("선택 WebGPU 획의 리프트 보정을 실패 처리하지 않고 원본과 보정 끝점을 별도 영수증 경로로 전달한다 (y=%i)", (releaseY) => {
    const settleGpuLiveStroke = vi.fn((_source: DrawEl, _finished: DrawEl) => true);
    const gpuLiveInkPinnedRef = { current: false };
    const liveDraftDirectRef = { current: true };
    const h = createLiveStageStabilityHarness({ host: { settleGpuLiveStroke, gpuLiveInkPinnedRef, liveDraftDirectRef } });
    try {
      const down = createTestStagePointerEvent("pointerdown", {
        pointerId: 5, pointerType: "pen", clientX: 20, clientY: 40, pressure: 0.5, timeStamp: 100,
      });
      h.stage.setPointersPositions(down);
      h.pointers.onStageDown(h.stageEvent(down));
      gpuLiveInkPinnedRef.current = true;
      liveDraftDirectRef.current = true;
      const coalesced = [
        { clientX: 30, pressure: 0.54, timeStamp: 108 },
        { clientX: 40, pressure: 0.52, timeStamp: 116 },
        { clientX: 50, pressure: 0.02, timeStamp: 124 },
        { clientX: 58, pressure: 0.95, timeStamp: 132 },
      ].map(sample => createTestStagePointerEvent("pointermove", { ...sample, pointerId: 5, pointerType: "pen", clientY: 40 }));
      h.windowTarget.dispatchEvent(createTestStagePointerEvent("pointermove", {
        pointerId: 5, pointerType: "pen", clientX: 58, clientY: 40, pressure: 0.95, timeStamp: 132, coalesced,
      }));
      h.windowTarget.dispatchEvent(createTestStagePointerEvent("pointerup", {
        pointerId: 5, pointerType: "pen", clientX: 58, clientY: releaseY, pressure: 0, timeStamp: 140,
      }));
      expect(h.host.exitDirectLiveDraft).not.toHaveBeenCalled();
      expect(settleGpuLiveStroke).toHaveBeenCalledOnce();
      const receiptInput = settleGpuLiveStroke.mock.calls[0];
      if (!receiptInput) throw new Error("GPU 최종 영수증 입력이 없습니다.");
      const [source, finished] = receiptInput;
      if (releaseY === 175) expect(source.points).not.toEqual(finished.points);
      else expect(source.points).toEqual(finished.points);
      expect(source.pressures).not.toEqual(finished.pressures);
      expect(source.points.at(-1)).toBe(releaseY);
      expect(finished.points.filter((_point, index) => index % 2 === 1).every(value => value === 40)).toBe(true);
      expect(h.host.flushDirectLiveDraftNow).toHaveBeenLastCalledWith(source);
      expect(h.committedBatches).toHaveLength(0);
      expect(h.host.queueDeferredStrokeCommit).toHaveBeenCalledWith(finished);
    } finally { h.transport.dispose(); }
  });

  it("움직이며 떼면 뗀 자리에서 같은 방향으로 더 이어지고 필압 0 으로 끝난다", () => {
    const plain = flick({});
    expect(endX(plain)).toBe(196);
    const tailed = flick(TAIL);
    // 0.5 × 100 ms × (1.5 − 0.2) px/ms = 65 px, 여덟 점.
    expect(endX(tailed)).toBeCloseTo(261, 6);
    expect(tailed.points.at(-1)).toBeCloseTo(60, 6);
    expect(samples(tailed)).toBe(samples(plain) + 8);
    expect(tailed.pressures?.at(-1)).toBe(0);
    expect(tailed.points.slice(0, plain.points.length)).toEqual(plain.points);
    expect(tailed.sampleTimeOffsets).toHaveLength(samples(tailed));
  });

  it("실시간 화면과 공동 작업 문서도 꼬리가 붙은 같은 획을 받는다", () => {
    const document = new StudioCrdtDocument();
    const publishError = vi.fn();
    // 화면을 그린 뒤 보내는 예약은 한 번도 돌리지 않는다. 펜을 뗄 때의 마지막 전송만으로 꼬리까지 가야 한다.
    const publisher = new StudioCrdtLiveStrokePublisher<DrawEl>({
      scheduler: { requestFrame: () => 1, cancelFrame: () => undefined, setTimer: () => 1, clearTimer: () => undefined },
      onError: publishError,
    });
    const flushDirectLiveDraftNow = vi.fn();
    const tailed = flick({
      ...TAIL,
      flushDirectLiveDraftNow,
      studioCrdtDocumentRef: { current: document },
      drawingCrdtPublisherRef: { current: publisher },
      drawingCrdtPublishErrorRef: { current: publishError },
      beginStudioDrawLiveSurfaces: (
        stroke: DrawEl, _sample: PointerEvent, _origin: unknown, surface: { onAdmitted: (stroke: DrawEl) => void },
      ) => {
        surface.onAdmitted(stroke);
        return true;
      },
    });
    expect(publishError).not.toHaveBeenCalled();
    expect((flushDirectLiveDraftNow.mock.calls.at(-1)?.[0] as DrawEl).points).toEqual(tailed.points);
    const shared = studioCrdtStrokeToDrawElement(document.getStroke(tailed.id)!);
    expect(shared.points).toEqual(tailed.points);
    expect(shared.pressures).toEqual(tailed.pressures);
    document.destroy();
  });

  it("화면이 준비될 때까지 기다린 획에는 한 번만 붙는다", () => {
    const drawingRef: { current: DrawEl | null } = { current: null };
    const scope = { documentKey: "doc", pageId: "page-1", generation: 0, accessGeneration: 0 };
    const queue = new StudioPendingStrokeAdmissionQueue({
      currentScope: () => scope, activeStrokeId: () => drawingRef.current?.id ?? null,
    });
    const checkpoint = vi.fn<(stroke: DrawEl) => void>();
    const recover = vi.fn();
    const plain = flick({});
    const h = flickLive({
      ...TAIL,
      drawingRef,
      pendingStrokeAdmissionRef: { current: queue },
      beginStudioDrawLiveSurfaces: (stroke: DrawEl) => {
        queue.defer({
          stroke, scope, checkpoint, recover,
          admit: (waiting, _complete, finish) => {
            drawingRef.current = waiting;
            finish?.();
            return true;
          },
        });
        return true;
      },
    });
    expect(h.committedBatches).toHaveLength(0);
    expect(samples(checkpoint.mock.calls[0]![0])).toBe(samples(plain) + 8);
    queue.pump();
    expect(recover).not.toHaveBeenCalled();
    const committed = lastDraw(h);
    expect(samples(committed)).toBe(samples(plain) + 8);
    expect(endX(committed)).toBeCloseTo(261, 6);
    queue.dispose();
  });

  it("손떨림 보정을 켜도 보정이 끝난 자리에서 이어진다", () => {
    const host = { stabilizer: 3 };
    const plain = flick(host);
    const tailed = flick({ ...TAIL, ...host });
    expect(tailed.points.slice(0, plain.points.length)).toEqual(plain.points);
    expect(samples(tailed)).toBeGreaterThan(samples(plain));
    expect(endX(tailed)).toBeGreaterThan(endX(plain) + 4);
    expect(tailed.pressures?.at(-1)).toBe(0);
  });

  it("멈췄다가 떼거나 획이 끊기면 붙지 않는다", () => {
    expect(endX(flick(TAIL, { restMs: 200 }))).toBe(196);
    expect(endX(flick(TAIL, { end: "pointercancel" }))).toBe(196);
  });

  it("펜 획에만 붙고 지우개·도트·올가미 채우기에는 붙지 않는다", () => {
    for (const host of [{ drawMode: "eraser" }, { drawMode: "pixel", brush: "pixel" }, { drawMode: "lasso-fill" }]) {
      const drawn = (extra: object) => flickLive({ ...extra, ...host }).committedBatches.at(-1)?.at(-1);
      const plain = drawn({});
      if (plain?.type !== "draw") throw new Error(`${JSON.stringify(host)} 획이 커밋되지 않았다`);
      expect(drawn(TAIL), JSON.stringify(host)).toMatchObject({ type: "draw", points: plain.points });
    }
  });

  it("확대해서 그리면 문서에서는 짧고 화면에서는 같은 길이다", () => {
    expect(endX(flick({ ...TAIL, effScale: 2 }))).toBeCloseTo(196 + 65 / 2, 6);
  });

  it.each([
    ["ko", "스마트 도형 · 선"],
    ["en", "Smart shape · Line"],
  ] as const)("스마트 도형으로 바뀐 실제 떼기 경로는 %s 알림을 한 번 내고 같은 도형을 확정한다", (lang, expected) => {
    const previous = useI18n.getState().lang;
    useI18n.getState().setLang(lang);
    try {
      const points = [100, 60, 112, 60, 124, 60, 136, 60, 148, 60, 160, 60, 172, 60, 184, 60, 196, 60];
      const announceDrawingShortcut = vi.fn();
      const h = flickLive({
        quickShapeActive: true,
        snapshotQuickShapeTracking: () => ({
          anchor: { x: 196, y: 60 }, sourcePoints: points, stableSourceLength: points.length,
          elapsed: 0, locked: false, converted: false,
        }),
        announceDrawingShortcut,
      });
      expect(lastDraw(h)).toMatchObject({ kind: "line", points: [100, 60, 196, 60] });
      expect(announceDrawingShortcut).toHaveBeenCalledExactlyOnceWith(expected);
    } finally {
      useI18n.getState().setLang(previous);
    }
  });

  it("스마트 도형을 켠 획과 Shift 직선은 그린 자리에서 끝난다", () => {
    expect(endX(flick({ ...TAIL, quickShapeActive: true }))).toBe(196);
    const shifted = flick(TAIL, { shiftKey: true });
    expect(samples(shifted)).toBe(2);
    expect(endX(shifted)).toBe(196);
  });

  it("펜을 댄 뒤 설정을 바꿔도 그 획에는 처음 값을 쓴다", () => {
    const raised = flick({}, { beforeLift: (h) => { h.host.brushDynamics = { liftTail: 1 }; } });
    expect(endX(raised)).toBe(196);
  });

  it("투시 자를 따라 그은 획은 꼬리도 투시선 위에 있다", () => {
    const vanishing = { x: 500, y: 260 };
    const stroke = flick({ ...TAIL, perspectiveRulerActive: true, vanishingPoints: [vanishing] });
    expect(stroke.pressures?.at(-1)).toBe(0);
    for (let index = 0; index < stroke.points.length; index += 2) {
      const cross = (stroke.points[index]! - 100) * (vanishing.y - 60) - (stroke.points[index + 1]! - 60) * (vanishing.x - 100);
      expect(Math.abs(cross) / Math.hypot(vanishing.x - 100, vanishing.y - 60)).toBeLessThan(0.01);
    }
  });

  it("휜 자와 곡선 투시를 따라 그은 획은 안내선 위에서 끝난다", () => {
    const ruler = createStudioAdvancedRulerOfType("concentric", {
      id: "ring", name: "동심원", canvasWidth: 800, canvasHeight: 800,
    });
    const guide = { ...createDefaultPerspectiveGuide("two-point", { width: 800, height: 800 }), auxiliaryKind: "concentric" as const };
    const curved = [
      { drawingAssistDocument: { advanced: { rulers: [ruler], activeSnapRulerId: ruler.id } } },
      { drawingPerspectiveGuide: { enabled: true, snapEnabled: true, guide, canvas: { width: 800, height: 800 } } },
    ];
    const free = flick({});
    for (const host of curved) {
      const plain = flick(host);
      // 안내선에 실제로 붙어 자유롭게 그은 획과 달라야 이 시험이 뜻이 있다.
      expect(plain.points).not.toEqual(free.points);
      expect(flick({ ...TAIL, ...host }).points).toEqual(plain.points);
    }
  });

  it("도장 브러시는 설정을 획에 함께 남기고 같은 길이로 이어진다", () => {
    const host = { brush: "ink-particle", activeCatalogBrush: { id: "ink-particle", name: "잉크 입자" } };
    const stroke = flick({ ...host, brushDynamics: { presetId: "ink-particle", liftTail: 0.5 } });
    expect(endX(stroke)).toBeCloseTo(261, 6);
    expect(stroke.brushDynamics?.liftTail).toBe(0.5);
  });
});
