// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { createBrushStudioV6Program } from "../brush/stroke-sandbox/brush-studio-engine";
import { createBrushStudioV6ProductBrush } from "../brush/stroke-sandbox/brush-studio-product-bridge";
import { defaultStudioAppSettings } from "../studio-app-settings";
import { isStudioMultiTouchTap } from "../studio-cuttoon-editor/studio-touch-gesture-policy";

import {
  installStudioCanvasSpacePanInput,
  installStudioCanvasTouchInput,
  installStudioCanvasWheelInput,
} from "./studio-canvas-viewport-input";

import type { StudioBrushSnapshot } from "../brush/studio-brush-library";
import type { StudioZoomGestureState, StudioZoomGestureStep } from "./studio-zoom-gesture-engine";

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function retain(dispose: (() => void) | undefined): () => void {
  if (!dispose) throw new Error("fixture에 리스너가 설치되지 않았습니다.");
  const cleanup = () => {
    dispose();
    const index = cleanups.indexOf(cleanup);
    if (index >= 0) cleanups.splice(index, 1);
  };
  cleanups.push(cleanup);
  return cleanup;
}

function viewport() {
  const node = document.createElement("div");
  document.body.append(node);
  Object.defineProperties(node, {
    clientWidth: { value: 800 },
    clientHeight: { value: 600 },
  });
  node.scrollLeft = 100;
  node.scrollTop = 50;
  const width = { current: 150 };
  const zoomRef = { current: 1 };
  const zoomGestureRef: { current: Pick<StudioZoomGestureState, "targetZoom"> | null } = { current: null };
  const currentBrushSnapshotRef: { current: Pick<StudioBrushSnapshot, "enginePrograms"> | null } = { current: null };
  const targets: number[] = [];
  const step = vi.fn<StudioZoomGestureStep>((nextTarget) => {
    targets.push(nextTarget(zoomRef.current));
  });
  const stepZoomGestureRef: { current: StudioZoomGestureStep } = { current: step };
  const input = {
    wrapRef: { current: node },
    appSettingsRef: { current: defaultStudioAppSettings() },
    canvasPointerGestureIsOwned: vi.fn(() => false),
    canvasEditingGestureIsOwned: vi.fn(() => false),
    viewTransformSuppressedRef: { current: false },
    zoomLockedRef: { current: false },
    touchViewPanActiveRef: { current: false },
    zoomGestureRef,
    zoomRef,
    stepZoomGestureRef,
    settleZoomGestureRef: { current: vi.fn() },
    updateScrollPosRef: { current: vi.fn() },
    currentBrushSnapshotRef,
    setStrokeWidth: vi.fn((update: (current: number) => number) => {
      width.current = update(width.current);
    }),
  };
  return { node, input, width, step, targets };
}

function wheel(node: Element, options: WheelEventInit) {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...options });
  node.dispatchEvent(event);
  return event;
}

type TouchPoint = { identifier: number; clientX: number; clientY: number };

// jsdom의 TouchEvent 구현 대신 실제 DOM Event 전파와 수동 touches 목록을 사용한다.
function touch(node: Element, type: string, points: TouchPoint[]) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", { value: points });
  node.dispatchEvent(event);
  return event;
}

function pair(distance: number): TouchPoint[] {
  return [
    { identifier: 1, clientX: 100, clientY: 100 },
    { identifier: 2, clientX: 100 + distance, clientY: 100 },
  ];
}

describe("Studio 캔버스 viewport DOM 입력 adapter", () => {
  it("휠 수평 이동을 브러시 크기와 줌보다 먼저 적용하고 cleanup 뒤에는 처리하지 않는다", () => {
    const { node, input, step } = viewport();
    input.appSettingsRef.current.mouse.wheel = "brush-size";
    const dispose = retain(installStudioCanvasWheelInput(input));
    const event = wheel(node, { deltaX: 40 });
    expect(event.defaultPrevented).toBe(true);
    expect(node.scrollLeft).toBe(140);
    expect(input.setStrokeWidth).not.toHaveBeenCalled();
    expect(step).not.toHaveBeenCalled();
    dispose();
    wheel(node, { deltaX: 30 });
    expect(node.scrollLeft).toBe(140);
  });

  it("pen-owned 입력은 HUD 위에서도 소비하고 idle HUD와 suppressed view는 통과시킨다", () => {
    const { node, input, step } = viewport();
    input.appSettingsRef.current.mouse.wheel = "zoom";
    const hud = document.createElement("button");
    hud.dataset.studioViewToolsHud = "true";
    node.append(hud);
    retain(installStudioCanvasWheelInput(input));
    input.canvasPointerGestureIsOwned.mockReturnValue(true);
    expect(wheel(hud, { deltaY: -40 }).defaultPrevented).toBe(true);
    expect(step).not.toHaveBeenCalled();
    input.canvasPointerGestureIsOwned.mockReturnValue(false);
    expect(wheel(hud, { deltaY: -40 }).defaultPrevented).toBe(false);
    input.viewTransformSuppressedRef.current = true;
    expect(wheel(node, { deltaY: -40 }).defaultPrevented).toBe(false);
    expect(step).not.toHaveBeenCalled();
    expect(node.scrollLeft).toBe(100);
  });

  it("설치 뒤 바뀐 brush enginePrograms와 reverse/shift 설정을 이벤트 시점에 읽는다", () => {
    const { node, input, width } = viewport();
    input.appSettingsRef.current.mouse.wheel = "brush-size";
    retain(installStudioCanvasWheelInput(input));
    input.currentBrushSnapshotRef.current = {
      enginePrograms: createBrushStudioV6ProductBrush(createBrushStudioV6Program("oil-hair-mixer")).enginePrograms,
    };
    wheel(node, { deltaY: -40 });
    expect(width.current).toBe(151);
    input.appSettingsRef.current.mouse.reverseWheel = true;
    wheel(node, { deltaY: 40, shiftKey: true });
    expect(width.current).toBe(156);
  });

  it("modifier wheel은 최신 zoom callback을 호출하고 zoom lock을 존중한다", () => {
    const { node, input, step } = viewport();
    input.appSettingsRef.current.mouse.wheel = "brush-size";
    retain(installStudioCanvasWheelInput(input));
    const latest = vi.fn<StudioZoomGestureStep>();
    input.stepZoomGestureRef.current = latest;
    expect(wheel(node, { ctrlKey: true, deltaY: -40, clientX: 33, clientY: 44 }).defaultPrevented).toBe(true);
    expect(latest).toHaveBeenCalledWith(expect.any(Function), 33, 44);
    expect(step).not.toHaveBeenCalled();
    input.zoomLockedRef.current = true;
    wheel(node, { ctrlKey: true, deltaY: -40 });
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it("한 손가락 pan 도중 pen 편집이 소유권을 얻으면 스크롤을 멈추고 세션을 해제한다", () => {
    const { node, input } = viewport();
    input.appSettingsRef.current.touch.oneFingerDrag = "pan";
    retain(installStudioCanvasTouchInput(input));
    touch(node, "touchstart", [{ identifier: 1, clientX: 100, clientY: 100 }]);
    expect(input.touchViewPanActiveRef.current).toBe(true);
    expect(touch(node, "touchmove", [{ identifier: 1, clientX: 120, clientY: 125 }]).defaultPrevented).toBe(true);
    expect([node.scrollLeft, node.scrollTop]).toEqual([80, 25]);
    expect(input.updateScrollPosRef.current).toHaveBeenCalledTimes(1);
    input.canvasEditingGestureIsOwned.mockReturnValue(true);
    expect(touch(node, "touchmove", [{ identifier: 1, clientX: 160, clientY: 160 }]).defaultPrevented).toBe(true);
    expect(input.touchViewPanActiveRef.current).toBe(false);
    expect([node.scrollLeft, node.scrollTop]).toEqual([80, 25]);
    expect(input.updateScrollPosRef.current).toHaveBeenCalledTimes(1);
  });

  it("핀치 2→3→2 전환은 새 기준선을 잡고 최신 targetZoom에서 재개한 뒤 한 번 정착한다", () => {
    const { node, input, step, targets } = viewport();
    input.appSettingsRef.current.touch.twoFinger = "pan-zoom";
    retain(installStudioCanvasTouchInput(input));
    touch(node, "touchstart", pair(100));
    // 기준선은 문턱 경계(100 + 2px)다: 204 / 102 = 2배. 중심도 문턱(12px)만큼만 덜 따라온다.
    touch(node, "touchmove", pair(204));
    expect(targets).toEqual([2]);
    expect(step).toHaveBeenLastCalledWith(expect.any(Function), 202, 100, {
      followClient: true, originClientX: 162, originClientY: 100,
    });
    touch(node, "touchmove", [...pair(204), { identifier: 3, clientX: 400, clientY: 100 }]);
    input.zoomGestureRef.current = { targetZoom: 2 };
    // 두 손가락으로 돌아온 첫 프레임은 새 기준선(250)만 잡는다.
    touch(node, "touchmove", pair(250));
    expect(step).toHaveBeenCalledTimes(1);
    // 새 기준선의 문턱 경계는 250 + 2.5px: 2 × 303 / 252.5 = 2.4배.
    touch(node, "touchmove", pair(303));
    expect(targets[1]).toBeCloseTo(2.4);
    touch(node, "touchend", [pair(100)[0]]);
    expect(input.settleZoomGestureRef.current).toHaveBeenCalledTimes(1);
    touch(node, "touchcancel", []);
    expect(input.settleZoomGestureRef.current).toHaveBeenCalledTimes(1);
  });

  it("touch 소유권·suppression·HUD·설정 변경과 cancel 정착을 유지한다", () => {
    const { node, input, step } = viewport();
    const hud = document.createElement("button");
    hud.dataset.studioViewToolsHud = "true";
    node.append(hud);
    retain(installStudioCanvasTouchInput(input));
    input.canvasPointerGestureIsOwned.mockReturnValue(true);
    expect(touch(hud, "touchmove", pair(100)).defaultPrevented).toBe(true);
    input.canvasPointerGestureIsOwned.mockReturnValue(false);
    input.viewTransformSuppressedRef.current = true;
    expect(touch(node, "touchmove", pair(100)).defaultPrevented).toBe(false);
    input.viewTransformSuppressedRef.current = false;
    expect(touch(hud, "touchmove", pair(100)).defaultPrevented).toBe(false);
    input.appSettingsRef.current.touch.twoFinger = "undo-redo";
    touch(node, "touchstart", pair(100));
    touch(node, "touchmove", pair(200));
    expect(step).not.toHaveBeenCalled();
    input.appSettingsRef.current.touch.twoFinger = "pan-zoom";
    touch(node, "touchstart", pair(100));
    touch(node, "touchmove", pair(200));
    touch(node, "touchcancel", []);
    expect(input.settleZoomGestureRef.current).toHaveBeenCalledTimes(1);
  });

  it("1~2px 흔들린 두 손가락 톡은 배율·스크롤을 바꾸지 않고 정착도 만들지 않는다", () => {
    const { node, input, step } = viewport();
    input.appSettingsRef.current.touch.twoFinger = "pan-zoom";
    retain(installStudioCanvasTouchInput(input));
    const start = pair(200);
    const jitter: TouchPoint[][] = [
      [{ identifier: 1, clientX: 101, clientY: 99 }, { identifier: 2, clientX: 301, clientY: 101 }],
      [{ identifier: 1, clientX: 102, clientY: 101 }, { identifier: 2, clientX: 301, clientY: 102 }],
      [{ identifier: 1, clientX: 99, clientY: 102 }, { identifier: 2, clientX: 300, clientY: 98 }],
    ];
    touch(node, "touchstart", start);
    for (const frame of jitter) {
      // 브라우저 페이지 확대는 계속 막는다.
      expect(touch(node, "touchmove", frame).defaultPrevented).toBe(true);
    }
    touch(node, "touchend", []);
    expect(step).not.toHaveBeenCalled();
    expect(input.settleZoomGestureRef.current).not.toHaveBeenCalled();
    expect([node.scrollLeft, node.scrollTop]).toEqual([100, 50]);
    // 같은 접촉을 되돌리기 쪽 판정도 톡으로 본다 — 톡과 확대가 함께 일어나지 않는다.
    const toPoints = (points: TouchPoint[]) => points.map((p) => ({ x: p.clientX, y: p.clientY }));
    const spreadOf = (points: TouchPoint[]) => Math.hypot(points[1]!.clientX - points[0]!.clientX, points[1]!.clientY - points[0]!.clientY);
    expect(isStudioMultiTouchTap({
      durationMs: 120,
      start: toPoints(start),
      maxTravelPx: Math.max(...jitter.flatMap((frame) => frame.map((p, i) => Math.hypot(p.clientX - start[i]!.clientX, p.clientY - start[i]!.clientY)))),
      maxSpreadChangePx: Math.max(...jitter.map((frame) => Math.abs(spreadOf(frame) - spreadOf(start)))),
    })).toBe(true);
  });

  it("문턱을 천천히 넘는 핀치는 문턱 경계에서 이어져 튀지 않고 계속 확대된다", () => {
    const { node, input, step, targets } = viewport();
    input.appSettingsRef.current.touch.twoFinger = "pan-zoom";
    retain(installStudioCanvasTouchInput(input));
    touch(node, "touchstart", pair(200));
    touch(node, "touchmove", pair(201));
    touch(node, "touchmove", pair(202));
    expect(step).not.toHaveBeenCalled();
    // 203px에서 거리 변화(3px)가 문턱(2px)을 넘는다. 기준선은 문턱 경계 202px이고 이 프레임부터 확대한다.
    const spreads = [203, 204, 206, 210, 230, 260];
    for (const spread of spreads) touch(node, "touchmove", pair(spread));
    expect(targets).toHaveLength(spreads.length);
    spreads.forEach((spread, index) => expect(targets[index]).toBeCloseTo(spread / 202, 10));
    // 첫 단계의 배율 변화가 손가락 1px만큼(0.5%)이라 화면이 튀지 않는다.
    expect(Math.abs(targets[0]! - 1)).toBeLessThan(0.01);
    for (let index = 1; index < targets.length; index += 1) expect(targets[index]!).toBeGreaterThan(targets[index - 1]!);
    expect(step.mock.calls[0]![3]).toEqual({ followClient: true, originClientX: 201.5, originClientY: 100 });
    touch(node, "touchend", [pair(260)[0]!]);
    expect(input.settleZoomGestureRef.current).toHaveBeenCalledTimes(1);
  });

  it("한 프레임에 크게 벌리거나 오므린 빠른 핀치도 문턱만큼만 덜 따라온다", () => {
    const wide = viewport();
    wide.input.appSettingsRef.current.touch.twoFinger = "pan-zoom";
    retain(installStudioCanvasTouchInput(wide.input));
    touch(wide.node, "touchstart", pair(100));
    // 손가락 비 3.0 → 300 / (100 + 2) ≈ 2.94배. 넘는 프레임을 버리면 이 확대가 통째로 사라진다.
    touch(wide.node, "touchmove", pair(300));
    expect(wide.targets).toHaveLength(1);
    expect(wide.targets[0]).toBeCloseTo(300 / 102, 10);
    touch(wide.node, "touchend", []);
    expect(wide.input.settleZoomGestureRef.current).toHaveBeenCalledTimes(1);

    const narrow = viewport();
    narrow.input.appSettingsRef.current.touch.twoFinger = "pan-zoom";
    retain(installStudioCanvasTouchInput(narrow.input));
    touch(narrow.node, "touchstart", pair(300));
    // 문턱은 거리의 1%(3px): 100 / (300 − 3) ≈ 0.337배(손가락 비 0.333).
    touch(narrow.node, "touchmove", pair(100));
    expect(narrow.targets[0]).toBeCloseTo(100 / 297, 10);
  });

  it("두 손가락을 함께 끌면 중심이 12px을 넘는 순간부터 넘은 만큼 화면을 옮긴다", () => {
    const { node, input, step, targets } = viewport();
    input.appSettingsRef.current.touch.twoFinger = "pan-zoom";
    retain(installStudioCanvasTouchInput(input));
    const shifted = (dy: number): TouchPoint[] => pair(200).map((p) => ({ ...p, clientY: p.clientY + dy }));
    touch(node, "touchstart", shifted(0));
    touch(node, "touchmove", shifted(12));
    expect(step).not.toHaveBeenCalled();
    // 13px에서 넘는다. 기준 중심은 시작점에서 12px 간 자리라 이 프레임은 1px만 옮긴다(튀지 않음).
    touch(node, "touchmove", shifted(13));
    expect(step).toHaveBeenLastCalledWith(expect.any(Function), 200, 113, {
      followClient: true, originClientX: 200, originClientY: 112,
    });
    touch(node, "touchmove", shifted(40));
    expect(targets).toEqual([1, 1]);
    expect(step).toHaveBeenLastCalledWith(expect.any(Function), 200, 140, {
      followClient: true, originClientX: 200, originClientY: 112,
    });
  });

  it("한 프레임에 멀리 끈 빠른 두 손가락 이동도 문턱 12px만 덜 따라온다", () => {
    const { node, input, step, targets } = viewport();
    input.appSettingsRef.current.touch.twoFinger = "pan-zoom";
    retain(installStudioCanvasTouchInput(input));
    const shifted = (dx: number, dy: number): TouchPoint[] =>
      pair(200).map((p) => ({ ...p, clientX: p.clientX + dx, clientY: p.clientY + dy }));
    touch(node, "touchstart", shifted(0, 0));
    // 중심이 (30, 40) = 50px 움직였다. 기준 중심은 그 방향으로 12px 간 (207.2, 109.6).
    touch(node, "touchmove", shifted(30, 40));
    expect(targets).toEqual([1]);
    const [, clientX, clientY, options] = step.mock.calls[0]!;
    expect([clientX, clientY]).toEqual([230, 140]);
    expect(options?.originClientX).toBeCloseTo(207.2, 10);
    expect(options?.originClientY).toBeCloseTo(109.6, 10);
  });

  it("기존 passive 옵션과 cleanup 대상을 유지하며 cleanup은 추가 zoom 정착을 만들지 않는다", () => {
    const { node, input, step } = viewport();
    const add = vi.spyOn(node, "addEventListener");
    const remove = vi.spyOn(node, "removeEventListener");
    const dispose = retain(installStudioCanvasTouchInput(input));
    for (const type of ["touchstart", "touchend", "touchcancel"]) {
      expect(add).toHaveBeenCalledWith(type, expect.any(Function), { passive: true });
    }
    expect(add).toHaveBeenCalledWith("touchmove", expect.any(Function), { passive: false });
    // 새 손이 닿는 순간 미끄러짐을 멈추는 포인터 리스너(캡처)도 함께 걸고 함께 푼다.
    expect(add).toHaveBeenCalledWith("pointerdown", expect.any(Function), { capture: true, passive: true });
    input.appSettingsRef.current.touch.twoFinger = "pan-zoom";
    touch(node, "touchstart", pair(100));
    touch(node, "touchmove", pair(200));
    dispose();
    expect(remove.mock.calls).toHaveLength(5);
    expect(input.touchViewPanActiveRef.current).toBe(false);
    expect(input.settleZoomGestureRef.current).not.toHaveBeenCalled();
    touch(node, "touchmove", pair(300));
    expect(step).toHaveBeenCalledTimes(1);
  });

  it("Space는 버튼·SVG·편집 타깃에 양보하고 canvas pan 및 keyup 해제를 유지한다", () => {
    const { node } = viewport();
    const button = document.createElement("button");
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    button.append(icon);
    node.append(button);
    const input = { editing: null, isSpacePressed: false, setIsSpacePressed: vi.fn(), setIsPanning: vi.fn() };
    const dispose = retain(installStudioCanvasSpacePanInput(input));
    const fire = (target: Element, type: string) => {
      const event = new KeyboardEvent(type, { code: "Space", bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    };
    expect(fire(icon, "keydown").defaultPrevented).toBe(false);
    expect(input.setIsSpacePressed).not.toHaveBeenCalled();
    expect(fire(node, "keydown").defaultPrevented).toBe(true);
    expect(input.setIsSpacePressed).toHaveBeenLastCalledWith(true);
    fire(node, "keyup");
    expect(input.setIsSpacePressed).toHaveBeenLastCalledWith(false);
    expect(input.setIsPanning).toHaveBeenLastCalledWith(false);
    dispose();
    input.setIsSpacePressed.mockClear();
    fire(node, "keydown");
    expect(input.setIsSpacePressed).not.toHaveBeenCalled();
    retain(installStudioCanvasSpacePanInput({ ...input, editing: { id: "text" } }));
    expect(fire(node, "keydown").defaultPrevented).toBe(false);
    expect(input.setIsSpacePressed).not.toHaveBeenCalled();
  });
});
