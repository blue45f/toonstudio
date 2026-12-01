// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { estimateStudioDepth, disposeStudioDepthWorker, type StudioDepthEstimateRequest } from "../onnx-depth/studio-depth-worker-client";
import { StudioDepthError } from "../onnx-depth/studio-depth-worker-protocol";

import { STUDIO_SHADING_SHAPE_DEFAULTS } from "./studio-shading-depth-geometry";
import { resetStudioShadingDepthCacheForTest, useStudioShadingDepth, type UseStudioShadingDepthInput } from "./useStudioShadingDepth";

import type { StudioImageDataLike } from "../studio-filters";

vi.mock("../onnx-depth/studio-depth-worker-client", () => ({
  estimateStudioDepth: vi.fn(),
  disposeStudioDepthWorker: vi.fn(),
}));

const estimate = vi.mocked(estimateStudioDepth);
const dispose = vi.mocked(disposeStudioDepthWorker);

function disc(size: number): StudioImageDataLike {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (Math.hypot(x - size / 2, y - size / 2) < size * 0.4) data.set([210, 180, 150, 255], (y * size + x) * 4);
    }
  }
  return { data, width: size, height: size };
}

const WORK = disc(32);

function props(overrides: Partial<UseStudioShadingDepthInput> = {}): UseStudioShadingDepthInput {
  return {
    active: true,
    targetId: "art",
    src: "data:image/png;base64,ART",
    work: WORK,
    workSrc: "data:image/png;base64,ART",
    natural: { width: 32, height: 32 },
    shape: STUDIO_SHADING_SHAPE_DEFAULTS,
    ...overrides,
  };
}

function resolvedDepth(request: StudioDepthEstimateRequest) {
  const depth = new Float32Array(request.size * request.size);
  for (let index = 0; index < depth.length; index += 1) depth[index] = (index % request.size) / request.size;
  return { depth, size: request.size, ms: 7_840, timings: { downloadMs: 1, sessionMs: 2, inferenceMs: 3 }, threads: 3 };
}

beforeEach(() => {
  resetStudioShadingDepthCacheForTest();
  estimate.mockReset();
  dispose.mockReset();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("fetch는 쓰지 않아요"))));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useStudioShadingDepth", () => {
  it("형태 읽기: 내려받기 → 준비 → 읽기 → ready로 바뀌고, 서버·fetch 없이 늘린 정사각형 픽셀만 워커로 넘긴다", async () => {
    let release: (() => void) | undefined;
    estimate.mockImplementation(async (request) => {
      request.onProgress?.({ stage: "download", fraction: 0.5 });
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      request.onProgress?.({ stage: "session" });
      request.onProgress?.({ stage: "infer" });
      return resolvedDepth(request);
    });
    const { result } = renderHook(() => useStudioShadingDepth(props()));
    expect(result.current.phase).toBe("idle");
    expect(result.current.geometry).toBeNull();
    act(() => result.current.start());
    await waitFor(() => expect(result.current.fraction).toBe(0.5));
    expect(result.current.phase).toBe("download");
    const request = estimate.mock.calls[0]?.[0];
    expect(request?.size).toBe(518);
    expect(request?.rgba).toHaveLength(518 * 518 * 4);
    await act(async () => {
      release?.();
    });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.seconds).toBe(7.8);
    expect(result.current.depthReady).toBe(true);
    expect(result.current.geometry?.width).toBe(32);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("같은 그림·src는 캐시에서 바로 ready이고(워커 호출 0회), src가 바뀌면 stale로 다시 읽게 한다", async () => {
    estimate.mockImplementation(async (request) => resolvedDepth(request));
    const first = renderHook(() => useStudioShadingDepth(props()));
    act(() => first.result.current.start());
    await waitFor(() => expect(first.result.current.phase).toBe("ready"));
    first.unmount();
    expect(dispose).toHaveBeenCalledTimes(1);

    const second = renderHook((input: UseStudioShadingDepthInput) => useStudioShadingDepth(input), { initialProps: props() });
    act(() => second.result.current.start());
    expect(second.result.current.phase).toBe("ready");
    expect(estimate).toHaveBeenCalledTimes(1);

    second.rerender(props({ src: "data:image/png;base64,EDITED" }));
    expect(second.result.current.stale).toBe(true);
    expect(second.result.current.depthReady).toBe(false);
    expect(second.result.current.geometry).toBeNull();
    expect(second.result.current.phase).toBe("idle");
  });

  it("광원·강도는 입력이 아니어서 같은 형태 값으로 다시 그려도 형태 필드를 다시 만들지 않는다", async () => {
    estimate.mockImplementation(async (request) => resolvedDepth(request));
    const { result, rerender } = renderHook((input: UseStudioShadingDepthInput) => useStudioShadingDepth(input), { initialProps: props() });
    act(() => result.current.start());
    await waitFor(() => expect(result.current.geometry).not.toBeNull());
    const geometry = result.current.geometry;
    rerender(props());
    expect(result.current.geometry).toBe(geometry);
    rerender(props({ shape: { ...STUDIO_SHADING_SHAPE_DEFAULTS, roundness: 0.9 } }));
    await waitFor(() => expect(result.current.geometry).not.toBe(geometry));
  });

  it("취소는 cancelled, 워커 오류 코드는 failed로 알리고 AI 없이 실루엣 입체도 볼 수 있다", async () => {
    estimate.mockImplementationOnce(async () => {
      throw new DOMException("취소", "AbortError");
    });
    const { result } = renderHook(() => useStudioShadingDepth(props()));
    act(() => result.current.start());
    await waitFor(() => expect(result.current.phase).toBe("cancelled"));

    estimate.mockImplementationOnce(async () => {
      throw new StudioDepthError("memory");
    });
    act(() => result.current.start());
    await waitFor(() => expect(result.current.phase).toBe("failed"));
    expect(result.current.failure).toEqual({ code: "memory" });

    estimate.mockImplementationOnce(async () => {
      throw new StudioDepthError("modelLoad", 404);
    });
    act(() => result.current.start());
    await waitFor(() => expect(result.current.failure).toEqual({ code: "modelLoad", status: 404 }));

    act(() => result.current.showWithoutAi());
    expect(result.current.noAi).toBe(true);
    expect(result.current.phase).toBe("idle");
    expect(result.current.geometry).not.toBeNull();
  });

  it("2:1을 넘는 그림은 워커를 부르지 않고 tooElongated로 거절한다", () => {
    const { result } = renderHook(() => useStudioShadingDepth(props({ natural: { width: 3000, height: 1000 } })));
    act(() => result.current.start());
    expect(result.current.failure).toEqual({ code: "tooElongated" });
    expect(estimate).not.toHaveBeenCalled();
  });

  it("메모리가 적은 기기는 확인을 받은 뒤에만 392²로 읽는다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
    estimate.mockImplementation(async (request) => resolvedDepth(request));
    const { result } = renderHook(() => useStudioShadingDepth(props()));
    expect(result.current.deviceClass).toBe("constrained");
    act(() => result.current.start());
    expect(result.current.phase).toBe("confirm");
    expect(estimate).not.toHaveBeenCalled();
    act(() => result.current.confirm());
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(estimate.mock.calls[0]?.[0].size).toBe(392);
    expect(estimate.mock.calls[0]?.[0].constrained).toBe(true);
  });

  it("src가 바뀌고 새 그림 디코드가 끝나기 전에는 이전 픽셀로 읽지 않고, 끝나면 새 픽셀로 읽는다(검토 반영)", async () => {
    estimate.mockImplementation(async (request) => resolvedDepth(request));
    const { result, rerender } = renderHook((input: UseStudioShadingDepthInput) => useStudioShadingDepth(input), { initialProps: props() });
    rerender(props({ src: "data:image/png;base64,NEW" }));
    act(() => result.current.start());
    expect(estimate).not.toHaveBeenCalled();
    expect(result.current.depthReady).toBe(false);
    expect(result.current.failure).toBeNull();
    const fresh = disc(32);
    rerender(props({ src: "data:image/png;base64,NEW", work: fresh, workSrc: "data:image/png;base64,NEW" }));
    act(() => result.current.start());
    await waitFor(() => expect(result.current.depthReady).toBe(true));
    expect(estimate).toHaveBeenCalledTimes(1);
  });

  it("AI 입체가 아니면 형태 필드를 만들지 않는다", () => {
    const { result } = renderHook(() => useStudioShadingDepth(props({ active: false })));
    act(() => result.current.showWithoutAi());
    expect(result.current.geometry).toBeNull();
  });
});
