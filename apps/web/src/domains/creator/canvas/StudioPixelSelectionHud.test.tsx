// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  StudioPixelSelectionHud,
  type StudioPixelSelectionHudPlacementHandlers,
} from "../StudioPixelSelectionHud";
import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import {
  SELECTION_OPERATION_MODES,
  emptyPixelSelection,
  rectSelectionPolygon,
} from "../studio-selection-tools";

const selection = {
  ...emptyPixelSelection(),
  featherPx: 4,
  subpaths: [{
    mode: "add" as const,
    points: rectSelectionPolygon({ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.9 }),
  }],
};
const SELECTION_RECT = { left: 560, top: 360, width: 240, height: 180 };
const CANVAS_RECT = { left: 224, top: 44, width: 900, height: 800 };

function placementHandlers(
  overrides: Partial<StudioPixelSelectionHudPlacementHandlers> = {},
): StudioPixelSelectionHudPlacementHandlers {
  return {
    getSelectionRect: () => SELECTION_RECT,
    getCanvasRect: () => CANVAS_RECT,
    ...overrides,
  };
}

function renderHud(
  overrides: Partial<Parameters<typeof StudioPixelSelectionHud>[0]> = {},
  stableHandlers = placementHandlers(),
) {
  const callbacks = {
    onOperationChange: vi.fn(),
    onExpand: vi.fn(),
    onContract: vi.fn(),
    onSmooth: vi.fn(),
    onFeatherChange: vi.fn(),
    onInvert: vi.fn(),
    onClear: vi.fn(),
  };
  const result = render(
    <StudioPixelSelectionHud
      visible
      selection={selection}
      operation="replace"
      stableHandlers={stableHandlers}
      {...callbacks}
      {...overrides}
    />,
  );
  return { ...result, callbacks, stableHandlers };
}

function hudNode(): HTMLElement {
  const node = document.querySelector<HTMLElement>('[data-studio-pixel-selection-hud="true"]');
  if (!node) throw new Error("pixel selection HUD not mounted");
  return node;
}

let rafQueue: FrameRequestCallback[] = [];

beforeEach(() => {
  rafQueue = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    rafQueue.push(callback);
    return rafQueue.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get() {
      return this.dataset?.studioPixelSelectionHud === "true" ? 480 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return this.dataset?.studioPixelSelectionHud === "true" ? 48 : 0;
    },
  });
});

afterEach(() => {
  cleanup();
  showStudioIn("ko");
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function flushFrames() {
  const queued = rafQueue;
  rafQueue = [];
  for (const callback of queued) callback(0);
}

describe("StudioPixelSelectionHud", () => {
  it("이미지 전체가 아닌 회전한 점선의 네 모서리를 기준으로 위치를 정한다", () => {
    const getSelectionRect = vi.fn<StudioPixelSelectionHudPlacementHandlers["getSelectionRect"]>(() => SELECTION_RECT);
    renderHud({ frame: { x: 400, y: 200, width: 300, height: 100, rotation: 90 } }, placementHandlers({ getSelectionRect }));
    flushFrames();
    const bounds = getSelectionRect.mock.calls[0]?.[0];
    expect(bounds?.x).toBeCloseTo(310);
    expect(bounds?.y).toBeCloseTo(230);
    expect(bounds?.w).toBeCloseTo(70);
    expect(bounds?.h).toBeCloseTo(210);
  });

  it("anchors the professional selection actions beside the selected image", () => {
    renderHud();
    flushFrames();

    const hud = hudNode();
    expect(hud.style.visibility).toBe("visible");
    expect(hud.dataset.studioPixelSelectionHudSide).toBeTruthy();
    expect(hud.dataset.studioPixelSelectionHudWithinBudget).toBe("true");
    expect(screen.getByRole("toolbar", { name: "픽셀 선택 빠른 작업" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "픽셀 선택 경계 확장" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "픽셀 선택 경계 축소" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "픽셀 선택 경계 스무딩" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "선택 페더 픽셀" })).toHaveProperty("value", "4");
    expect(hud.textContent).toContain("1개 · 70% × 70% · 페더 4px");
  });

  it("pairs each resulting silhouette with its actual operation and shortcut", () => {
    const { callbacks } = renderHud({ operation: "subtract" });
    flushFrames();
    const paths = new Set<string>();
    for (const { id, label, shortcut } of SELECTION_OPERATION_MODES) {
      const button = screen.getByRole("button", { name: `다음 선택: ${label}` });
      expect(button.getAttribute("aria-pressed")).toBe(String(id === "subtract"));
      const icon = button.querySelector(`[data-studio-selection-operation="${id}"]`);
      expect(icon?.getAttribute("aria-hidden")).toBe("true");
      const path = icon?.querySelector("path")?.getAttribute("d");
      if (!path) throw new Error(`선택 결과 그림 누락: ${id}`);
      paths.add(path);
      if (shortcut) expect(button.title).toContain(shortcut);
      fireEvent.click(button);
      expect(callbacks.onOperationChange).toHaveBeenLastCalledWith(id);
    }
    expect(paths.size).toBe(4);
    expect(callbacks.onClear).not.toHaveBeenCalled();
  });

  it("switches the labels, hints, and accessible summary to English in place", () => {
    renderHud();
    flushFrames();
    showStudioIn("en");
    const hud = screen.getByRole("toolbar", { name: "Pixel selection quick actions" });
    expect(hangulOnScreen(hud)).toEqual([]);
    expect(screen.getByRole("button", { name: "Next selection: Intersect" }).title).toContain("Shift+Alt");
    expect(hud.textContent).toContain("1 area · 70% × 70% · Feather 4px");
    expect(screen.getByRole("spinbutton", { name: "Selection feather in pixels" })).toHaveProperty("value", "4");
  });

  it("routes mode, boundary, feather, invert, and clear commands without canvas bubbling", () => {
    const { callbacks } = renderHud();
    flushFrames();

    fireEvent.click(screen.getByRole("button", { name: "다음 선택: 교차" }));
    fireEvent.click(screen.getByRole("button", { name: "픽셀 선택 경계 확장" }));
    fireEvent.click(screen.getByRole("button", { name: "픽셀 선택 경계 축소" }));
    fireEvent.click(screen.getByRole("button", { name: "픽셀 선택 경계 스무딩" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "선택 페더 픽셀" }), {
      target: { value: "11" },
    });
    fireEvent.click(screen.getByRole("button", { name: "픽셀 선택 반전" }));
    fireEvent.click(screen.getByRole("button", { name: "픽셀 선택 해제" }));

    expect(callbacks.onOperationChange).toHaveBeenCalledWith("intersect");
    expect(callbacks.onExpand).toHaveBeenCalledOnce();
    expect(callbacks.onContract).toHaveBeenCalledOnce();
    expect(callbacks.onSmooth).toHaveBeenCalledOnce();
    expect(callbacks.onFeatherChange).toHaveBeenCalledWith(11);
    expect(callbacks.onInvert).toHaveBeenCalledOnce();
    expect(callbacks.onClear).toHaveBeenCalledOnce();
  });

  it("keeps full-image selection safe while allowing invert and clear", () => {
    renderHud({ selection: { ...emptyPixelSelection(), invert: true } });
    flushFrames();

    expect(screen.getByRole("button", { name: "픽셀 선택 경계 확장" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "픽셀 선택 경계 축소" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "픽셀 선택 경계 스무딩" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "픽셀 선택 반전" })).toHaveProperty("disabled", false);
    expect(screen.getByRole("button", { name: "픽셀 선택 해제" })).toHaveProperty("disabled", false);
    expect(hudNode().textContent).toContain("전체 이미지 · 페더 0px");
  });

  it.each([{ readOnly: true }, { busy: true }])("locks every mutation when %o", (lock) => {
    const { callbacks } = renderHud(lock);
    flushFrames();

    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveProperty("disabled", true);
      fireEvent.click(button);
    }
    const input = screen.getByRole("spinbutton", { name: "선택 페더 픽셀" });
    expect(input).toHaveProperty("disabled", true);
    fireEvent.change(input, { target: { value: "20" } });
    for (const handler of Object.values(callbacks)) expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    { featherPx: 1, action: "줄이기", next: 0 },
    { featherPx: 59, action: "늘리기", next: 60 },
  ])("clamps feather steps starting at $featherPx px", ({ featherPx, action, next }) => {
    const { callbacks } = renderHud({ selection: { ...selection, featherPx } });
    flushFrames();
    fireEvent.click(screen.getByRole("button", { name: `선택 페더 2픽셀 ${action}` }));
    expect(callbacks.onFeatherChange).toHaveBeenCalledWith(next);
  });

  it("uses one placement frame for an input burst and avoids the collaboration dock", () => {
    const dock = document.createElement("div");
    dock.dataset.studioPresenceDock = "true";
    dock.getBoundingClientRect = () => new DOMRect(440, 300, 480, 48);
    document.body.append(dock);
    const getCanvasRect = vi.fn(() => CANVAS_RECT);
    renderHud({}, placementHandlers({ getCanvasRect }));
    flushFrames();
    const hud = hudNode();
    expect(hud.dataset.studioPixelSelectionHudSide).toBe("bottom");
    expect(hud.style.transform).toBe("translate3d(440px, 552px, 0px)");
    for (let i = 0; i < 5; i += 1) fireEvent.pointerMove(window);
    expect(rafQueue).toHaveLength(1);
    flushFrames();
    expect(getCanvasRect).toHaveBeenCalledTimes(2);
    expect(hudNode()).toBe(hud);
  });

  it("fits a narrow visible canvas before measuring the portaled bar", () => {
    vi.stubGlobal("innerWidth", 320);
    renderHud({}, placementHandlers({
      getCanvasRect: () => ({ ...CANVAS_RECT, left: 0, width: 320 }),
      getSelectionRect: () => ({ ...SELECTION_RECT, left: 40 }),
    }));
    const hud = hudNode();
    Object.defineProperty(hud, "offsetWidth", {
      get: () => Math.min(480, Number.parseFloat(hud.style.maxWidth) || 480),
    });
    flushFrames();
    expect(hud.style.maxWidth).toBe("304px");
    expect(hud.hasAttribute("data-pixel-tools-grid")).toBe(true);
    expect(hud.style.visibility).toBe("visible");
    expect(hud.style.transform).toBe("translate3d(8px, 300px, 0px)");
  });

  it("두 줄에 담을 공간이 없거나 화면이 넓어지면 도구 줄을 다시 계산한다", () => {
    let width = 260;
    renderHud({}, placementHandlers({ getCanvasRect: () => ({ ...CANVAS_RECT, left: 0, width }) }));
    flushFrames();
    const hud = hudNode();
    expect(hud.hasAttribute("data-pixel-tools-grid")).toBe(false);
    width = 375;
    fireEvent.resize(window);
    flushFrames();
    expect(hud.hasAttribute("data-pixel-tools-grid")).toBe(true);
    width = 900;
    fireEvent.resize(window);
    flushFrames();
    expect(hud.hasAttribute("data-pixel-tools-grid")).toBe(false);
    expect(screen.getByRole("spinbutton", { name: "선택 페더 픽셀" }).getAttribute("aria-valuetext")).toBe("4px");
  });

  it("avoids covering a small selection near the top even if the toolbar is wider than the reach budget", () => {
    renderHud({}, placementHandlers({
      getSelectionRect: () => ({ left: 580, top: 58, width: 18, height: 16 }),
    }));
    flushFrames();
    expect(hudNode().dataset.studioPixelSelectionHudSide).toBe("bottom");
    expect(hudNode().style.transform).toBe("translate3d(349px, 86px, 0px)");
  });

  it("starts placement when the first usable area arrives without toggling visibility", () => {
    const { rerender, callbacks, stableHandlers } = renderHud({ selection: null });
    expect(rafQueue).toHaveLength(0);
    rerender(
      <StudioPixelSelectionHud
        visible selection={selection} operation="replace" stableHandlers={stableHandlers} {...callbacks}
      />,
    );
    flushFrames();
    expect(hudNode().style.visibility).toBe("visible");
  });

  it("hides when projection is unavailable and renders nothing without a usable selection", () => {
    renderHud({}, placementHandlers({ getSelectionRect: () => null }));
    flushFrames();
    expect(hudNode().style.visibility).toBe("hidden");

    cleanup();
    renderHud({ selection: emptyPixelSelection() });
    expect(document.querySelector('[data-studio-pixel-selection-hud="true"]')).toBeNull();
  });

  it("stays a body-portaled fixed overlay so selection never reflows the canvas", () => {
    const host = document.createElement("div");
    host.dataset.canvasHost = "true";
    document.body.append(host);
    const { container } = renderHud();
    flushFrames();
    const hud = hudNode();

    expect(container.contains(hud)).toBe(false);
    expect(host.contains(hud)).toBe(false);
    expect(hud.parentElement).toBe(document.body);
    expect(hud.style.position).toBe("fixed");
    expect(hud.style.left).toBe("0px");
    expect(hud.style.top).toBe("0px");
    expect(hud.style.transform).toContain("translate3d");
    host.remove();
  });
});
