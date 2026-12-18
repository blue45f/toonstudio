// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  resolveStudioFloatingSurfaceRect,
  setStudioFloatingSurfaceDock,
  setStudioFloatingSurfaceLock,
  type StudioFloatingSurfaceViewport,
} from "../inspector/floating-surface";
import {
  observeStudioShellCanvasBounds,
  needsStudioShellCanvasBounds,
  excludeDockedStudioInspector,
  readStudioShellFloatingViewport,
  resolveStudioShellDefaultSafeViewport,
  studioShellLayoutForUserControl,
  type StudioShellCanvasBounds,
} from "./studio-shell-default-safe-viewport";
import { studioShellFloatingSurfaceById } from "./studio-shell-floating-layout";

const viewport: StudioFloatingSurfaceViewport = { width: 1440, height: 1000, insetLeft: 12, insetRight: 12, insetTop: 64, insetBottom: 88 };
const canvas = { left: 350, top: 330, right: 1107, bottom: 885 };
const size = { width: 152, height: 58 };
const constraints = { minWidth: size.width, maxWidth: size.width, minHeight: size.height, maxHeight: size.height };
function options(id: "offline-readiness" | "collaboration" = "offline-readiness") {
  const definition = studioShellFloatingSurfaceById(id);
  return { definition, viewport, canvas, layout: definition.defaultLayout, layoutOverride: "none" as const, size };
}
function rectangle(input: ReturnType<typeof options>) {
  return resolveStudioFloatingSurfaceRect(input.layout, resolveStudioShellDefaultSafeViewport(input), constraints, input.definition.defaultLayout);
}

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("저장하지 않은 두 상태 UI의 기본 표시 범위", () => {
  it.each(["offline-readiness", "collaboration"] as const)("%s가 도킹 패널을 제외한 실제 캔버스 안에 들어간다", (id) => {
    const input = options(id), before = structuredClone(input.layout), rect = rectangle(input);
    expect(rect.x).toBeGreaterThanOrEqual(canvas.left + 8);
    expect(rect.x + rect.width).toBeLessThanOrEqual(canvas.right - 8);
    expect(rect.y).toBeGreaterThanOrEqual(canvas.top + 8);
    expect(rect.y + rect.height).toBeLessThanOrEqual(canvas.bottom - 8);
    expect(input.layout).toEqual(before);
  });

  it("작업 패널 닫힘·좌측 도킹·너비 변경에 따라 같은 기존 resolver로 다시 계산한다", () => {
    const input = options();
    const narrow = rectangle({ ...input, canvas: { ...canvas, right: 960 } });
    const closed = rectangle({ ...input, canvas: { ...canvas, right: 1428 } });
    const dockedLeft = rectangle({ ...input, canvas: { ...canvas, left: 480, right: 1428 } });
    expect(narrow.x + narrow.width).toBe(952);
    expect(closed.x).toBeGreaterThan(narrow.x);
    expect(dockedLeft.x).toBeGreaterThanOrEqual(488);
    expect(dockedLeft.x + dockedLeft.width).toBe(1420);
  });

  it("캔버스가 전체 폭으로 보고돼도 실제 도킹된 inspector만 빼고 분리·닫힌 패널은 제외한다", () => {
    const full = { left: 56, top: 330, right: 1428, bottom: 885 };
    const inspector = { left: 1128, top: 330, right: 1440, bottom: 1000 };
    expect(excludeDockedStudioInspector(full, inspector, "right", false).right).toBe(1128);
    expect(excludeDockedStudioInspector(full, { ...inspector, left: 960 }, "right", false).right).toBe(960);
    expect(excludeDockedStudioInspector(full, { ...inspector, left: 0, right: 480 }, "left", false).left).toBe(480);
    expect(excludeDockedStudioInspector(full, inspector, "right", true)).toBe(full);
    expect(excludeDockedStudioInspector(full, { left: 0, top: 0, right: 0, bottom: 0 }, "right", false)).toBe(full);
  });

  it.each(["checking", "unknown", "present"] as const)("%s 출처에는 기본값과 같은 배치도 자동 이동하지 않는다", (layoutOverride) => {
    expect(resolveStudioShellDefaultSafeViewport({ ...options(), layoutOverride })).toBe(viewport);
  });

  it.each(["positionLocked", "sizeLocked"] as const)("%s 잠금은 유지한다", (kind) => {
    const input = options();
    expect(resolveStudioShellDefaultSafeViewport({ ...input, layout: { ...input.layout, [kind]: true } })).toBe(viewport);
  });

  it("다른 UI·다른 비율·좁거나 낮은 화면·측정 불가에서는 기존 범위를 유지하며 크기를 줄이지 않는다", () => {
    const input = options();
    expect(resolveStudioShellDefaultSafeViewport({ ...input, definition: studioShellFloatingSurfaceById("drawing-options") })).toBe(viewport);
    expect(resolveStudioShellDefaultSafeViewport({ ...input, layout: { ...input.layout, xRatio: 0.5 } })).toBe(viewport);
    expect(resolveStudioShellDefaultSafeViewport({ ...input, canvas: null })).toBe(viewport);
    expect(resolveStudioShellDefaultSafeViewport({ ...input, canvas: { ...canvas, right: canvas.left + size.width } })).toBe(viewport);
    expect(resolveStudioShellDefaultSafeViewport({ ...input, canvas: { ...canvas, bottom: canvas.top + size.height } })).toBe(viewport);
    expect(resolveStudioShellDefaultSafeViewport({ ...input, canvas: { ...canvas, left: NaN } })).toBe(viewport);
    const mobile = { ...viewport, width: 1023 };
    expect(resolveStudioShellDefaultSafeViewport({ ...input, viewport: mobile })).toBe(mobile);
  });

  it("첫 사용자 잠금은 자동 표시 픽셀 위치를 기존 형식으로 고정하고 명시 도킹은 선택한 화면 edge를 따른다", () => {
    const input = options(), display = resolveStudioShellDefaultSafeViewport(input), before = rectangle(input);
    const userLayout = studioShellLayoutForUserControl(input.layout, viewport, display, constraints, before);
    const locked = setStudioFloatingSurfaceLock(userLayout, "position", true);
    expect(resolveStudioFloatingSurfaceRect(locked, viewport, constraints)).toEqual(before);
    expect(locked.positionLocked).toBe(true);
    expect(Object.keys(locked).sort()).toEqual(Object.keys(input.layout).sort());
    const left = resolveStudioFloatingSurfaceRect(setStudioFloatingSurfaceDock(userLayout, "left"), viewport, constraints);
    expect(left.x).toBe(12);
    expect(left.y).toBe(before.y);
    expect(studioShellLayoutForUserControl(locked, viewport, viewport, constraints, before)).toBe(locked);
  });

  it("자동 배치를 실제로 사용하는 화면에서만 캔버스 실측을 구독한다", () => {
    const input = options();
    expect(needsStudioShellCanvasBounds(input)).toBe(true);
    expect(needsStudioShellCanvasBounds({ ...input, viewport: { ...viewport, width: 1024 } })).toBe(true);
    expect(needsStudioShellCanvasBounds({ ...input, viewport: { ...viewport, width: 1023 } })).toBe(false);
    expect(needsStudioShellCanvasBounds({ ...input, layoutOverride: "checking" })).toBe(false);
    expect(needsStudioShellCanvasBounds({ ...input, layoutOverride: "present" })).toBe(false);
    expect(needsStudioShellCanvasBounds({ ...input, layout: { ...input.layout, sizeLocked: true } })).toBe(false);
    expect(needsStudioShellCanvasBounds({ ...input, layout: { ...input.layout, dock: "left" } })).toBe(false);
  });

  it("기존 drawing-options의 작성된 dock inset 계산을 그대로 유지한다", () => {
    const node = document.createElement("div");
    node.dataset.studioDrawOptionsDockLeft = "308"; node.dataset.studioDrawOptionsDockRight = "420";
    const definition = studioShellFloatingSurfaceById("drawing-options");
    const result = readStudioShellFloatingViewport(definition, node);
    expect(result.insetLeft).toBe(308 + definition.insetLeft);
    expect(result.insetRight).toBe(420 + definition.insetRight);
    expect(readStudioShellFloatingViewport(studioShellFloatingSurfaceById("collaboration"), node).insetRight).toBe(12);
  });
});

describe("표시 경계 관찰의 변경·정리", () => {
  it.each([
    { id: "offline-readiness" as const, size: { width: 146.703125, height: 62 } },
    { id: "collaboration" as const, size: { width: 101, height: 40 } },
  ])("$id의 기본 배치는 실제 client 캔버스를 벗어나는 scrollbar gutter를 사용하지 않는다", ({ id, size: measured }) => {
    document.body.innerHTML = '<div data-studio-editor="true"><div data-studio-canvas-viewport></div></div>';
    const element = document.querySelector<HTMLElement>("[data-studio-canvas-viewport]");
    if (!element) throw new Error("시험용 캔버스가 없습니다.");
    // CI 실측: border box의 오른쪽 1093 중 10px는 stable scrollbar gutter다.
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 350, y: 331, width: 743, height: 769 }));
    Object.defineProperties(element, { offsetWidth: { value: 743 }, offsetHeight: { value: 769 },
      clientLeft: { value: 0 }, clientTop: { value: 0 }, clientWidth: { value: 733 }, clientHeight: { value: 769 } });
    let bounds: StudioShellCanvasBounds | null = null;
    const stop = observeStudioShellCanvasBounds((next) => { bounds = next; });
    try {
      const input = { ...options(id), viewport: { ...viewport, height: 1100 }, size: measured, canvas: bounds };
      const fixedSize = { minWidth: measured.width, maxWidth: measured.width, minHeight: measured.height, maxHeight: measured.height };
      const rect = resolveStudioFloatingSurfaceRect(input.layout, resolveStudioShellDefaultSafeViewport(input), fixedSize, input.definition.defaultLayout);
      expect.soft(rect.x + measured.width).toBeLessThanOrEqual(1083);
      expect(bounds).toEqual({ left: 350, top: 331, right: 1083, bottom: 1100 });
    } finally { stop(); }
  });

  it("border·화면 배율과 조상 overflow의 실제 client 잘림을 함께 반영한다", () => {
    document.body.innerHTML = '<div data-studio-editor="true"><main style="overflow-x:hidden;overflow-y:auto"><div data-studio-canvas-viewport></div></main></div>';
    const element = document.querySelector<HTMLElement>("[data-studio-canvas-viewport]"), parent = document.querySelector("main");
    if (!element || !parent) throw new Error("시험용 캔버스가 없습니다.");
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 320, y: 310, width: 1100, height: 900 }));
    Object.defineProperties(element, { offsetWidth: { value: 1100 }, offsetHeight: { value: 900 },
      clientLeft: { value: 0 }, clientTop: { value: 0 }, clientWidth: { value: 1100 }, clientHeight: { value: 900 } });
    vi.spyOn(parent, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 340, y: 320, width: 950, height: 862.5 }));
    Object.defineProperties(parent, { offsetWidth: { value: 760 }, offsetHeight: { value: 690 },
      clientLeft: { value: 10 }, clientTop: { value: 11 }, clientWidth: { value: 733 }, clientHeight: { value: 664 } });
    const observed: (StudioShellCanvasBounds | null)[] = [];
    const stop = observeStudioShellCanvasBounds((bounds) => observed.push(bounds));
    try { expect(observed).toEqual([{ left: 352.5, top: 333.75, right: 1268.75, bottom: 1163.75 }]); }
    finally { stop(); }
  });

  it("두 플로팅 도구의 초기·resize 측정은 공유하고 마지막 구독에서만 해제한다", () => {
    document.body.innerHTML = '<div data-studio-editor="true"><div data-studio-canvas-viewport></div></div>';
    const element = document.querySelector<HTMLElement>("[data-studio-canvas-viewport]");
    if (!element) throw new Error("시험용 캔버스가 없습니다.");
    let width = 600;
    const rect = vi.spyOn(element, "getBoundingClientRect")
      .mockImplementation(() => DOMRect.fromRect({ x: 100, y: 80, width, height: 400 }));
    Object.defineProperties(element, {
      clientWidth: { get: () => width }, clientHeight: { value: 400 },
      offsetWidth: { get: () => width }, offsetHeight: { value: 400 },
    });
    const callbacks: (() => void)[] = [];
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { callbacks.push(callback); }
      observe() {} unobserve() {} disconnect = disconnect;
    });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => frames.push(fn));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const left = vi.fn(), right = vi.fn();
    const stopLeft = observeStudioShellCanvasBounds(left);
    const stopRight = observeStudioShellCanvasBounds(right);
    try {
      expect(callbacks).toHaveLength(1);
      expect(rect).toHaveBeenCalledTimes(1);
      expect(left.mock.calls[0]).toEqual(right.mock.calls[0]);
      width = 700;
      callbacks[0]?.(); callbacks[0]?.();
      expect(frames).toHaveLength(1);
      frames.shift()?.(0);
      expect(rect).toHaveBeenCalledTimes(2);
      expect(left.mock.lastCall).toEqual(right.mock.lastCall);
      stopLeft(); stopLeft();
      expect(disconnect).not.toHaveBeenCalled();
      width = 800;
      callbacks[0]?.(); frames.shift()?.(0);
      expect(left).toHaveBeenCalledTimes(2);
      expect(right.mock.lastCall?.[0]).toMatchObject({ right: 900 });
    } finally { stopLeft(); stopRight(); }
    expect(disconnect).toHaveBeenCalledOnce();
    const restart = vi.fn();
    const stopRestart = observeStudioShellCanvasBounds(restart);
    try {
      expect(callbacks).toHaveLength(2);
      expect(restart.mock.lastCall?.[0]).toMatchObject({ right: 900 });
    } finally { stopRestart(); }
  });

  it("실제 캔버스 resize와 좌우 도킹 신호를 관찰하고 정리 뒤에는 호출하지 않는다", async () => {
    document.body.innerHTML = '<div data-studio-editor="true"><div data-studio-inspector-dock="right"><div data-studio-canvas-viewport></div><section id="studio-inspector"></section></div></div>';
    const element = document.querySelector<HTMLElement>("[data-studio-canvas-viewport]");
    if (!element) throw new Error("시험용 캔버스가 없습니다.");
    let rect = { ...canvas };
    vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => DOMRect.fromRect({ x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top }));
    Object.defineProperties(element, { offsetWidth: { get: () => rect.right - rect.left }, offsetHeight: { get: () => rect.bottom - rect.top },
      clientLeft: { value: 0 }, clientTop: { value: 0 }, clientWidth: { get: () => rect.right - rect.left }, clientHeight: { get: () => rect.bottom - rect.top } });
    const inspector = document.querySelector<HTMLElement>("#studio-inspector");
    if (!inspector) throw new Error("시험용 작업 패널이 없습니다.");
    let inspectorRect = DOMRect.fromRect({ x: 1128, y: 330, width: 312, height: 670 });
    vi.spyOn(inspector, "getBoundingClientRect").mockImplementation(() => inspectorRect);
    let resized: (() => void) | undefined;
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resized = callback; }
      observe() {} unobserve() {} disconnect = disconnect;
    });
    const frameCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frameCallbacks.push(callback); return frameCallbacks.length; });
    const cancel = vi.fn(); vi.stubGlobal("cancelAnimationFrame", cancel);
    const observed: (StudioShellCanvasBounds | null)[] = [];
    const stop = observeStudioShellCanvasBounds((bounds) => observed.push(bounds));
    expect(observed).toEqual([canvas]);
    rect = { ...canvas, right: 960 }; resized?.(); frameCallbacks.shift()?.(0);
    expect(observed.at(-1)?.right).toBe(960);
    rect = { ...canvas, left: 480 };
    inspectorRect = DOMRect.fromRect({ x: 0, y: 330, width: 480, height: 670 });
    document.querySelector("[data-studio-inspector-dock]")?.setAttribute("data-studio-inspector-dock", "left");
    await Promise.resolve(); frameCallbacks.shift()?.(0);
    expect(observed.at(-1)?.left).toBe(480);
    rect = { ...rect, right: rect.left }; resized?.(); frameCallbacks.shift()?.(0);
    expect(observed.at(-1)).toBeNull();
    rect = { ...rect, right: 1428 }; resized?.(); frameCallbacks.shift()?.(0);
    expect(observed.at(-1)?.right).toBe(1428);
    inspectorRect = DOMRect.fromRect(); resized?.(); frameCallbacks.shift()?.(0);
    expect(observed.at(-1)?.left).toBe(480);
    stop(); expect(disconnect).toHaveBeenCalledOnce(); expect(cancel).toHaveBeenCalled();
    const count = observed.length;
    resized?.(); frameCallbacks.shift()?.(0);
    document.body.replaceChildren(); await Promise.resolve();
    expect(observed).toHaveLength(count);
  });
});
