// @vitest-environment jsdom

/** 픽셀 붓의 한 획을 한 접촉이 쥐는지, 펜 도구와 같은 규칙으로 손가락과 손바닥을 가르는지 실제 포인터 경로로 본다. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultStudioAppSettings } from "../studio-app-settings";
import { createLiveStageStabilityHarness, createTestStagePointerEvent } from "./studio-cuttoon-stage-pointers-stability-fixture";

import type { ImageEl } from "../studio-element-model";

const picture = { id: "pic", type: "image", src: "data:,", x: 10, y: 20, width: 200, height: 100, rotation: 0 } as ImageEl;

/** 붓마다: 이름, 무장 표시, 긋고 있는 획의 ref, 저장하는 함수(없으면 null), 화면 표시를 지우는 함수. */
type Brush = readonly [name: string, armed: string, drag: string, save: string | null, clear: string];
const BRUSHES: readonly Brush[] = [
  ["문지르기", "smudgeArmed", "smudgeDragRef", "applySmudgeStroke", "clearPaintRetouchStrokePreview"],
  ["닷지/번", "dodgeBurnArmed", "dodgeBurnDragRef", "applyDodgeBurnStroke", "clearPaintRetouchStrokePreview"],
  ["혼색", "wetMixArmed", "wetMixDragRef", "applyWetMixStroke", "clearPaintRetouchStrokePreview"],
  ["퀵 마스크", "quickMaskArmed", "quickMaskDragRef", null, "clearQuickMaskDragPreview"],
  ["레이어 마스크", "layerMaskPaintArmed", "layerMaskDragRef", "bakeLayerMaskPaintStroke", "clearLayerMaskDragPreview"],
  ["필터 마스크", "filterMaskPaintArmed", "filterMaskDragRef", "bakeFilterMaskPaintStroke", "clearFilterMaskDragPreview"],
  ["복구", "healCloneArmed", "healCloneDragRef", "bakeHealCloneDragStroke", "clearHealCloneDragPreview"],
  ["히스토리", "historyBrushArmed", "historyBrushDragRef", "bakeHistoryBrushDragStroke", "clearHistoryBrushDragPreview"],
];

type Harness = ReturnType<typeof createLiveStageStabilityHarness>;
type Pointer = { readonly id: number; readonly type: "pen" | "touch" | "mouse" };
const finger: Pointer = { id: 11, type: "touch" }, thumb: Pointer = { id: 12, type: "touch" };
const pen: Pointer = { id: 21, type: "pen" }, palm: Pointer = { id: 13, type: "touch" }, mouse: Pointer = { id: 1, type: "mouse" };

let open: Harness | null = null;
afterEach(() => { open?.transport.dispose(); open = null; });

function openWith([, armed, drag, save, clear]: Brush, host: Record<string, unknown> = {}) {
  const saved = vi.fn(() => Promise.resolve()), cleared = vi.fn();
  const dragRef: { current: { points: { x: number; y: number }[] } | null } = { current: null };
  const none = () => undefined;
  const h = createLiveStageStabilityHarness({
    host: {
      tool: "select", recentColors: [], selected: picture, [armed]: true, [drag]: dragRef, [clear]: cleared, ...(save ? { [save]: saved } : {}),
      smudgeRadius: 20, dodgeBurnRadius: 20, wetMixRadius: 20, quickMaskRadius: 20, layerMaskRadius: 20, filterMaskRadius: 20,
      healCloneRadius: 20, healCloneAligned: true, healCloneSourceAnchor: { x: 0.9, y: 0.9 }, healCloneOffsetRef: { current: null },
      healClonePreviewLineRef: { current: null }, historyBrushRadius: 20, historyBrushSourceSrc: "data:,", quickMaskSessionRef: { current: null },
      pixelBrushContactRef: { current: null }, beginRetouchStroke: none, schedulePaintRetouchStrokePreview: none, scheduleQuickMaskDragPreview: none,
      scheduleLayerMaskDragPreview: none, scheduleFilterMaskDragPreview: none, scheduleHealCloneDragPreview: none, setHealCloneDragPreview: none,
      scheduleHistoryBrushDragPreview: none, healCloneCursorRef: { current: null }, healCloneSourceCursorRef: { current: null }, historyBrushCursorRef: { current: null },
      ...host,
    },
  });
  open = h;
  const content = h.stage.getContent();
  const send = (type: "pointerdown" | "pointermove" | "pointerup", pointer: Pointer, x: number, buttons?: number) => {
    const event = createTestStagePointerEvent(type, {
      pointerId: pointer.id, pointerType: pointer.type, clientX: x, clientY: 70, pressure: 0.5, timeStamp: 1000 + x,
      isPrimary: pointer !== thumb && pointer !== palm, ...(buttons === undefined ? {} : { buttons }),
    });
    h.stage.setPointersPositions(event);
    if (type === "pointerdown") h.pointers.onStageDown(h.stageEvent(event));
    else if (type === "pointermove") h.pointers.onStageMove(h.stageEvent(event));
    else h.pointers.onStageUp(h.stageEvent(event));
  };
  /** 브라우저가 접촉을 끊는다. */
  const interrupt = (pointer: Pointer) => {
    content.dispatchEvent(createTestStagePointerEvent("pointercancel", { pointerId: pointer.id, pointerType: pointer.type, clientX: 0, clientY: 0, pressure: 0, timeStamp: 2000 }));
  };
  return { h, send, interrupt, saved, cleared, dragRef, content, xs: () => dragRef.current?.points.map((point) => Math.round(10 + point.x * 200)) ?? null };
}

describe.each(BRUSHES)("%s 붓의 접촉", (...brush) => {
  const saves = brush[3] !== null;

  it("손가락으로 긋다가 손가락이 더해지면 획을 거두고 화면 움직임에 비켜선다", () => {
    const { send, dragRef, cleared, saved } = openWith(brush);
    send("pointerdown", finger, 60);
    send("pointermove", finger, 90);
    expect(dragRef.current).not.toBeNull();
    send("pointerdown", thumb, 160);
    expect(dragRef.current).toBeNull();
    expect(cleared).toHaveBeenCalled();
    // 두 손가락을 벌리고 떼는 동안에도 그어지거나 저장되는 것이 없다.
    send("pointermove", finger, 40); send("pointermove", thumb, 190); send("pointerup", thumb, 190); send("pointerup", finger, 40);
    expect(dragRef.current).toBeNull();
    expect(saved).not.toHaveBeenCalled();
  });

  it("펜으로 긋는 동안 닿은 손바닥은 획을 바꾸지도 끝내지도 않는다", () => {
    const { send, xs, saved } = openWith(brush);
    send("pointerdown", pen, 60);
    send("pointermove", pen, 90);
    send("pointerdown", palm, 180); send("pointermove", palm, 185); send("pointerup", palm, 185);
    send("pointermove", pen, 120);
    expect(xs()).toEqual([60, 90, 120]);
    expect(saved).not.toHaveBeenCalled();
    send("pointerup", pen, 120);
    expect(xs()).toBeNull();
    expect(saved).toHaveBeenCalledTimes(saves ? 1 : 0);
  });

  it("손바닥이 먼저 닿고 펜이 오면 펜의 획만 남는다", () => {
    const { send, xs, saved } = openWith(brush);
    send("pointerdown", palm, 180); send("pointermove", palm, 150);
    send("pointerdown", pen, 60); send("pointermove", pen, 90); send("pointermove", palm, 190);
    expect(xs()).toEqual([60, 90]);
    expect(saved).not.toHaveBeenCalled();
  });

  it("캔버스 밖으로 나가도 이어지게 포인터를 붙잡고, 떼는 것을 놓쳤으면 눌리지 않은 움직임에서 끝낸다", () => {
    const { send, content, xs, saved } = openWith(brush);
    send("pointerdown", mouse, 60);
    expect(content.setPointerCapture).toHaveBeenCalledWith(mouse.id);
    send("pointermove", mouse, 90);
    send("pointermove", mouse, 160, 0);
    expect(xs()).toBeNull();
    expect(saved).toHaveBeenCalledTimes(saves ? 1 : 0);
  });

  it("브라우저가 접촉을 끊으면 손가락 획은 거두고 펜 획은 그은 데까지 남긴다", () => {
    const touched = openWith(brush);
    touched.send("pointerdown", finger, 60); touched.send("pointermove", finger, 90);
    touched.interrupt(finger);
    expect(touched.xs()).toBeNull();
    expect(touched.saved).not.toHaveBeenCalled();
    touched.h.transport.dispose();
    const inked = openWith(brush);
    inked.send("pointerdown", pen, 60); inked.send("pointermove", pen, 90);
    inked.interrupt(palm);
    expect(inked.xs()).toEqual([60, 90]);
    inked.interrupt(pen);
    expect(inked.xs()).toBeNull();
    expect(inked.saved).toHaveBeenCalledTimes(saves ? 1 : 0);
  });

  it.each(["pan", "none"] as const)("한 손가락 끌기를 «%s»(으)로 정했으면 손가락으로는 긋지 않고 펜으로만 긋는다", (oneFingerDrag) => {
    const settings = defaultStudioAppSettings();
    settings.touch.oneFingerDrag = oneFingerDrag;
    const { send, xs } = openWith(brush, { appSettingsRef: { current: settings } });
    send("pointerdown", finger, 60);
    expect(xs()).toBeNull();
    send("pointerup", finger, 60);
    send("pointerdown", pen, 80);
    expect(xs()).toEqual([80]);
  });
});

it("거둔 복구 획은 다음 획의 소스 간격을 정하지 않는다", () => {
  const healCloneOffsetRef = { current: null };
  const { send } = openWith(BRUSHES[6]!, { healCloneOffsetRef });
  send("pointerdown", finger, 60);
  expect(healCloneOffsetRef.current).not.toBeNull();
  send("pointerdown", thumb, 160);
  expect(healCloneOffsetRef.current).toBeNull();
});

describe("리퀴파이 붓의 접촉", () => {
  const session = (pointer: Pointer) => ({
    elId: "pic", frame: { x: 10, y: 20, width: 200, height: 100, rotation: 0 }, points: [{ x: 0.2, y: 0.5 }], pointerId: pointer.id, pointerType: pointer.type, mode: "push",
  });
  const openLiquify = (held: Pointer) => {
    const cancelLiquifyPointerSession = vi.fn(), clearPaintRetouchStrokePreview = vi.fn();
    const { send } = openWith(BRUSHES[0]!, {
      smudgeArmed: false, liquifyArmed: true, liquifyDragRef: { current: session(held) }, cancelLiquifyPointerSession, clearPaintRetouchStrokePreview,
    });
    return { send, cancelLiquifyPointerSession, clearPaintRetouchStrokePreview };
  };

  it("손가락으로 밀다가 손가락이 더해지면 거두고 화면 움직임에 비켜선다", () => {
    const { send, cancelLiquifyPointerSession, clearPaintRetouchStrokePreview } = openLiquify(finger);
    send("pointerdown", thumb, 160);
    expect(cancelLiquifyPointerSession).toHaveBeenCalledOnce();
    expect(clearPaintRetouchStrokePreview).toHaveBeenCalledOnce();
  });

  it("펜으로 미는 동안 닿은 손바닥은 무시한다", () => {
    const { send, cancelLiquifyPointerSession } = openLiquify(pen);
    send("pointerdown", palm, 160);
    expect(cancelLiquifyPointerSession).not.toHaveBeenCalled();
  });
});
