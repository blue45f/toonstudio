// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMediaInference } from "./useMediaInference";

import type { InferenceJob, InferenceRequest, InferenceStatus } from "./media-inference-client";

const ports = vi.hoisted(() => ({
  status: vi.fn<(signal: AbortSignal) => Promise<InferenceStatus>>(),
  create: vi.fn<(input: InferenceRequest, key: string, signal: AbortSignal) => Promise<InferenceJob>>(),
  get: vi.fn<(id: string, signal: AbortSignal) => Promise<InferenceJob>>(),
}));

vi.mock("./media-inference-client", () => ({
  inferenceStatus: ports.status,
  createInferenceJob: ports.create,
  getInferenceJob: ports.get,
  cancelInferenceJob: vi.fn(),
  inferenceArtifact: vi.fn(),
  listInferenceJobs: vi.fn(),
  isInferenceTerminal: (state: string) => ["succeeded", "failed", "cancelled"].includes(state),
}));

const STATUS: InferenceStatus = { configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] };
const QUEUED: InferenceJob = {
  id: "11111111-1111-4111-8111-111111111111", kind: "image-to-video", state: "queued", error: null,
  createdAt: "2026-09-30T00:00:00.000Z", updatedAt: "2026-09-30T00:00:00.000Z", artifacts: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  ports.status.mockResolvedValue(STATUS);
  ports.create.mockResolvedValue(QUEUED);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("미디어 상태 조회 수명", () => {
  it("기본 호출은 기존처럼 즉시 서버 상태를 확인한다", async () => {
    const hook = renderHook(() => useMediaInference());
    await waitFor(() => expect(hook.result.current.probe).toEqual({ phase: "ready", status: STATUS }));
    expect(ports.status).toHaveBeenCalledOnce();
  });

  it("미디어 탭 첫 방문 전에는 요청하지 않고 시작한 조회는 탭 이탈·복귀에 중복하지 않는다", async () => {
    const pending = Promise.withResolvers<InferenceStatus>();
    ports.status.mockReturnValueOnce(pending.promise);
    const hook = renderHook(({ enabled }) => useMediaInference(enabled), { initialProps: { enabled: false } });
    expect(ports.status).not.toHaveBeenCalled();
    hook.rerender({ enabled: false });
    expect(ports.status).not.toHaveBeenCalled();
    hook.rerender({ enabled: true });
    expect(ports.status).toHaveBeenCalledOnce();
    const signal = ports.status.mock.calls[0]?.[0];
    hook.rerender({ enabled: false });
    expect(signal?.aborted).toBe(false);
    await act(async () => pending.resolve(STATUS));
    expect(hook.result.current.probe).toEqual({ phase: "ready", status: STATUS });
    hook.rerender({ enabled: true });
    expect(ports.status).toHaveBeenCalledOnce();
  });

  it("자동 조회를 켜지 않았더라도 명시적 상태 확인은 실제 포트를 호출한다", async () => {
    const hook = renderHook(() => useMediaInference(false));
    expect(ports.status).not.toHaveBeenCalled();
    act(() => hook.result.current.retryStatus());
    await waitFor(() => expect(hook.result.current.probe.phase).toBe("ready"));
    expect(ports.status).toHaveBeenCalledOnce();
  });

  it("상태 확인 실패는 유지하고 사용자 재시도에서만 새 요청을 보낸다", async () => {
    ports.status.mockRejectedValueOnce(new Error("미디어 서버 연결 실패"));
    const hook = renderHook(({ enabled }) => useMediaInference(enabled), { initialProps: { enabled: true } });
    await waitFor(() => expect(hook.result.current.probe.phase).toBe("failed"));
    hook.rerender({ enabled: false });
    hook.rerender({ enabled: true });
    expect(hook.result.current.probe.phase).toBe("failed");
    expect(ports.status).toHaveBeenCalledOnce();
    act(() => hook.result.current.retryStatus());
    await waitFor(() => expect(hook.result.current.probe).toEqual({ phase: "ready", status: STATUS }));
    expect(ports.status).toHaveBeenCalledTimes(2);
  });

  it("미디어 탭을 떠나도 접수한 생성 작업의 완료를 계속 추적한다", async () => {
    vi.useFakeTimers();
    const completed: InferenceJob = { ...QUEUED, state: "succeeded", artifacts: [{ index: 0, mime: "video/webm", name: "result_clip.webm" }] };
    ports.get.mockResolvedValue(completed);
    const hook = renderHook(({ enabled }) => useMediaInference(enabled), { initialProps: { enabled: true } });
    await act(async () => hook.result.current.submit({
      kind: "image-to-video", image: "data:image/png;base64,AAAA", prompt: "카메라가 천천히 이동", negative: "",
      seed: 42, frames: 81, aspect: "landscape", strength: 0.45,
    }));
    expect(hook.result.current.job?.state).toBe("queued");
    hook.rerender({ enabled: false });
    await act(async () => vi.advanceTimersByTimeAsync(2_000));
    expect(ports.get).toHaveBeenCalledOnce();
    expect(ports.get.mock.calls[0]?.[0]).toBe(QUEUED.id);
    expect(hook.result.current.job).toEqual(completed);
    expect(ports.create).toHaveBeenCalledOnce();
    expect(ports.status).toHaveBeenCalledOnce();
  });
});
