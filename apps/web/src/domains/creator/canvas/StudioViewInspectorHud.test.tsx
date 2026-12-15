// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { createRef, Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioViewInspectorHud } from "./StudioViewInspectorHud";

const inspectionState = vi.hoisted(() => ({
  snapshot: {
    panelOpen: false,
    pixelPreviewEnabled: false,
    performanceHudEnabled: false,
  },
  listeners: new Set<() => void>(),
  setSnapshot(next: Partial<{ panelOpen: boolean; pixelPreviewEnabled: boolean; performanceHudEnabled: boolean }>) {
    this.snapshot = { ...this.snapshot, ...next };
    for (const listener of this.listeners) listener();
  },
}));

const gpuNextBridgeMock = vi.hoisted(() => ({
  recordFrameSample: vi.fn(),
  getDiagnosticsSnapshot: vi.fn(() => ({ tier: "webgpu" })),
  formatStudioGpuNextTelemetrySummary: vi.fn(() => "WebGPU · idle 16.0ms"),
}));

vi.mock("../workspace/view-inspection-store", () => ({
  getStudioViewInspectionSnapshot: () => inspectionState.snapshot,
  subscribeStudioViewInspection: (listener: () => void) => {
    inspectionState.listeners.add(listener);
    return () => {
      inspectionState.listeners.delete(listener);
    };
  },
  closeStudioViewInspectionPanel: vi.fn(),
  toggleStudioPerformanceHud: vi.fn(),
  toggleStudioPixelPreview: vi.fn(),
}));

vi.mock("../render/gpu-acceleration/gpu-next-runtime-bridge", () => ({
  getStudioGpuNextRuntimeHub: () => ({
    recordFrameSample: gpuNextBridgeMock.recordFrameSample,
    getDiagnosticsSnapshot: gpuNextBridgeMock.getDiagnosticsSnapshot,
  }),
  formatStudioGpuNextTelemetrySummary: gpuNextBridgeMock.formatStudioGpuNextTelemetrySummary,
}));

function baseProps() {
  const viewport = document.createElement("div");
  Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 1280 });
  Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 720 });
  const viewportRef = createRef<HTMLDivElement>();
  (viewportRef as { current: HTMLDivElement | null }).current = viewport;
  return {
    viewport,
    props: {
      viewportRef,
      zoom: 1,
      canvasRotation: 0,
      canvasFlipH: false,
      selectionCount: 2,
      onZoomToSelection: vi.fn(),
      onFitCanvasToViewport: vi.fn(),
      onFitCanvasToWidth: vi.fn(),
      onActualPixels: vi.fn(),
      onResetView: vi.fn(),
      onRotateLeft: vi.fn(),
      onRotateRight: vi.fn(),
      onToggleFlip: vi.fn(),
    },
  };
}

beforeEach(() => {
  inspectionState.snapshot = {
    panelOpen: false,
    pixelPreviewEnabled: false,
    performanceHudEnabled: false,
  };
  inspectionState.listeners.clear();
  gpuNextBridgeMock.recordFrameSample.mockClear();
  gpuNextBridgeMock.getDiagnosticsSnapshot.mockClear();
  gpuNextBridgeMock.formatStudioGpuNextTelemetrySummary.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("StudioViewInspectorHud", () => {
  it("보기 진단 패널의 액션·토글·닫기·플로팅 버튼이 44px 터치 타깃과 keep-all·tabular-nums 규칙을 따른다", () => {
    inspectionState.snapshot = {
      panelOpen: true,
      pixelPreviewEnabled: false,
      performanceHudEnabled: false,
    };
    const { props } = baseProps();
    const view = render(<StudioViewInspectorHud {...props} />);

    const actionButton = screen.getByRole("button", { name: "선택 영역 맞춤" });
    expect(actionButton.className).toContain("min-h-11");
    expect(actionButton.className).toContain("[word-break:keep-all]");

    const closeButton = screen.getByRole("button", { name: "보기 진단 닫기" });
    expect(closeButton.className).toContain("size-11");

    const pixelToggle = screen.getByRole("button", { name: /래스터 픽셀 경계/ });
    expect(pixelToggle.className).toContain("min-h-11");

    const title = screen.getByRole("heading", { name: "보기 진단" });
    expect(title.className).toContain("[word-break:keep-all]");

    const zoomBadge = screen.getByText("확대 100%");
    expect(zoomBadge.parentElement?.className).toContain("tabular-nums");

    act(() => {
      inspectionState.setSnapshot({ panelOpen: false, pixelPreviewEnabled: true });
    });
    const floatingPill = screen.getByRole("button", { name: /픽셀 경계 켜짐/ });
    expect(floatingPill.className).toContain("min-h-11");
    expect(floatingPill.className).toContain("[word-break:keep-all]");
    view.unmount();
  });

  it("ResizeObserver가 동일한 반올림 크기를 반복 보고해도 불필요한 재렌더를 유발하지 않고 실제 크기 변경만 반영한다", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    let observerCallback: ResizeObserverCallback | null = null;
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);

    inspectionState.snapshot = {
      panelOpen: false,
      pixelPreviewEnabled: false,
      performanceHudEnabled: true,
    };
    const { viewport, props } = baseProps();
    let width = 1280;
    let height = 720;
    Object.defineProperty(viewport, "clientWidth", { configurable: true, get: () => width });
    Object.defineProperty(viewport, "clientHeight", { configurable: true, get: () => height });

    const onRender = vi.fn();
    render(
      <Profiler id="studio-view-inspector-hud" onRender={onRender}>
        <StudioViewInspectorHud {...props} />
      </Profiler>,
    );
    await waitFor(() => {
      expect(screen.getByText("WebGPU · idle 16.0ms")).toBeTruthy();
    });
    expect(screen.getByText("뷰포트 1280×720")).toBeTruthy();
    expect(screen.getByText("뷰포트 1280×720").parentElement?.className).toContain("tabular-nums");

    const rendersBeforeNoopResize = onRender.mock.calls.length;

    // 같은 반올림 치수로 observer가 다시 호출되어도 재렌더가 발생하지 않아야 한다.
    width = 1280.4;
    height = 719.6;
    act(() => {
      observerCallback?.([], {} as ResizeObserver);
    });
    expect(onRender).toHaveBeenCalledTimes(rendersBeforeNoopResize);

    // 실제 치수가 변하면 새 뷰포트 크기가 반영된다.
    width = 1440;
    height = 900;
    act(() => {
      observerCallback?.([], {} as ResizeObserver);
    });
    expect(onRender.mock.calls.length).toBeGreaterThan(rendersBeforeNoopResize);
    expect(screen.getByText("뷰포트 1440×900")).toBeTruthy();
  });

  it("성능 HUD가 활성화되면 캐시된 GPU 텔레메트리 브리지로 반복 샘플링 주기를 처리한다", async () => {
    let nextFrameId = 1;
    const frameCallbacks = new Map<number, FrameRequestCallback>();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = nextFrameId++;
      frameCallbacks.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      frameCallbacks.delete(id);
    });
    const runFrame = (timestamp: number) => {
      const pending = Array.from(frameCallbacks.entries());
      frameCallbacks.clear();
      for (const [, cb] of pending) {
        cb(timestamp);
      }
    };

    inspectionState.snapshot = {
      panelOpen: false,
      pixelPreviewEnabled: false,
      performanceHudEnabled: true,
    };
    const { props } = baseProps();
    render(<StudioViewInspectorHud {...props} />);

    await waitFor(() => {
      expect(screen.getByText("WebGPU · idle 16.0ms")).toBeTruthy();
    });

    // 두 번의 750ms 샘플 창을 통과시켜 텔레메트리 브리지가 반복 호출되어도 정상 동작하는지 확인한다.
    act(() => {
      runFrame(100);
      runFrame(116);
      runFrame(870);
    });
    await waitFor(() => {
      expect(gpuNextBridgeMock.recordFrameSample).toHaveBeenCalledTimes(1);
    });

    act(() => {
      runFrame(890);
      runFrame(1650);
    });
    await waitFor(() => {
      expect(gpuNextBridgeMock.recordFrameSample).toHaveBeenCalledTimes(2);
    });
  });
});
