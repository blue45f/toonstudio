// @vitest-environment jsdom

import { createRef } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioWebGpuCanvas, type StudioWebGpuCanvasHandle } from "./StudioWebGpuCanvas";

const retainRequests: Array<{ requestId: string }> = [];

vi.mock("./render/studio-webgpu-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./render/studio-webgpu-engine")>();
  class MockStudioWebGpuEngine {
    private callbacks: {
      onBackendChange?: (backend: "webgpu" | "canvas2d") => void;
      onFrameReady?: (receipt: Record<string, unknown>) => void;
    };
    private currentViewport = { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0 };

    constructor(options: {
      onBackendChange?: (backend: "webgpu" | "canvas2d") => void;
      onFrameReady?: (receipt: Record<string, unknown>) => void;
    }) {
      this.callbacks = options;
      options.onBackendChange?.("webgpu");
    }

    public getBackend() {
      return "webgpu" as const;
    }

    public isBackendAvailable() {
      return true;
    }

    public initialize() {
      return Promise.resolve("webgpu" as const);
    }

    public resize(
      input: { scaleX?: number; scaleY?: number; offsetX?: number; offsetY?: number },
      options: { requestId?: string } = {},
    ) {
      this.currentViewport = {
        scaleX: input.scaleX ?? 1,
        scaleY: input.scaleY ?? 1,
        offsetX: input.offsetX ?? 0,
        offsetY: input.offsetY ?? 0,
      };
      return {
        status: "unchanged" as const,
        requestId: options.requestId ?? "req-0",
        rerendered: false,
      };
    }

    public setSurfaceBounds() {}
    public setSuspended() {}
    public setSurfaceVisibility() {}
    public retainStrokeFeed(requestId: string) {
      retainRequests.push({ requestId });
      this.callbacks.onFrameReady?.({
        requestId,
        fingerprint: `fp-${requestId}`,
        backend: "webgpu",
        complete: true,
        strokeCount: 1,
        dabCount: 1,
        physicalWidth: 100,
        physicalHeight: 100,
      });
    }
    public render(_strokes: unknown, requestId?: string) {
      if (requestId) {
        this.callbacks.onFrameReady?.({
          requestId,
          fingerprint: `fp-${requestId}`,
          backend: "webgpu",
          complete: true,
          strokeCount: 0,
          dabCount: 0,
          physicalWidth: 100,
          physicalHeight: 100,
        });
      }
    }
    public appendStrokeFeedOperations() {
      return "appended";
    }
    public replaceStrokeFeed() {
      return "replaced" as const;
    }
    public replaceStrokeFeedJournalBaseline(_strokes: unknown, requestId?: string) {
      if (requestId) {
        this.callbacks.onFrameReady?.({
          requestId,
          fingerprint: `fp-${requestId}`,
          backend: "webgpu",
          complete: true,
          strokeCount: 1,
          dabCount: 1,
          physicalWidth: 100,
          physicalHeight: 100,
        });
      }
      return "replaced" as const;
    }
    public appendStrokeFeedSuffix() {}
    public appendStrokeFeedSuffixBatch() {}
    public appendStrokeFeedJournalSuffix() {
      return { status: "accepted", requestId: "req-journal" };
    }
    public appendStrokeFeedJournalSuffixBatch() {
      return { status: "accepted", requestId: "req-journal-batch" };
    }
    public captureFrame() {
      return Promise.resolve({ status: "unavailable" });
    }
    public getPerformanceMetrics() {
      return {
        instanceBufferAllocations: 0,
        presentationBufferAllocations: 0,
        presentationBindGroupAllocations: 0,
        presentationBindGroupReuses: 0,
      };
    }
    public resetStrokeFeed() {}
    public clear() {}
    public suspend() {}
    public releaseSuspendedSurfaceBackingStores() {
      return true;
    }
    public dispose() {}
  }

  return {
    ...actual,
    StudioWebGpuEngine: MockStudioWebGpuEngine,
  };
});

afterEach(() => {
  retainRequests.length = 0;
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioWebGpuCanvas retain 뷰포트 요청 동기화 계약", () => {
  it("retain 모드에서 resize가 unchanged를 반환해도 실제 뷰포트 변화에는 onFrameRequest를 먼저 등록해 타임아웃 고갈을 막는다", () => {
    const handleRef = createRef<StudioWebGpuCanvasHandle>();
    const onFrameRequest = vi.fn();
    const onFrameReady = vi.fn();

    const sampleStroke = {
      id: "stroke-1",
      points: [10, 10, 40, 40],
      pressures: [0.5, 0.5],
      color: "#111111",
      size: 6,
      opacity: 1,
    } as const;

    const { rerender } = render(
      <StudioWebGpuCanvas
        ref={handleRef}
        width={400}
        height={400}
        strokes={[sampleStroke]}
        scaleX={1}
        scaleY={1}
        offsetX={0}
        offsetY={0}
        pinnedVisible
        frameAuthorized
        onFrameRequest={onFrameRequest}
        onFrameReady={onFrameReady}
      />,
    );

    handleRef.current?.replacePinnedJournalBaseline([sampleStroke]);
    const reqCountBeforePan = onFrameRequest.mock.calls.length;
    const retainCountBeforePan = retainRequests.length;

    rerender(
      <StudioWebGpuCanvas
        ref={handleRef}
        width={400}
        height={400}
        strokes={[sampleStroke]}
        scaleX={1.5}
        scaleY={1.5}
        offsetX={24}
        offsetY={16}
        pinnedVisible
        frameAuthorized
        onFrameRequest={onFrameRequest}
        onFrameReady={onFrameReady}
      />,
    );

    expect(retainRequests.length).toBeGreaterThan(retainCountBeforePan);
    expect(onFrameRequest.mock.calls.length).toBeGreaterThan(reqCountBeforePan);
    const lastRequest = onFrameRequest.mock.calls.at(-1)?.[0];
    const lastRetain = retainRequests.at(-1);
    expect(lastRequest).toEqual({
      requestId: lastRetain?.requestId,
      reason: "viewport-change",
    });

    const reqCountAfterPan = onFrameRequest.mock.calls.length;
    const retainCountAfterPan = retainRequests.length;

    rerender(
      <StudioWebGpuCanvas
        ref={handleRef}
        width={400}
        height={400}
        strokes={[sampleStroke]}
        scaleX={1.5}
        scaleY={1.5}
        offsetX={24}
        offsetY={16}
        pinnedVisible
        frameAuthorized
        onFrameRequest={onFrameRequest}
        onFrameReady={onFrameReady}
      />,
    );

    expect(onFrameRequest.mock.calls.length).toBe(reqCountAfterPan);
    expect(retainRequests.length).toBe(retainCountAfterPan);
  });
});
