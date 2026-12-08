// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  LayeredStageGenerationResponse,
  LayeredStageStatus,
} from "@toonstudio/contracts/layered-stage-pipeline";

import {
  LAYERED_TEST_STATUS,
  layeredTestResult,
} from "../../../../../../tests/fixtures/layered-stage";

import type { LayeredStageApiClient } from "./layered-stage-api";
import {
  useLayeredStageGeneration,
  type LayeredStageOperation,
} from "./use-layered-stage-generation";

vi.mock("@/shared/lib/store", () => ({
  useApp: { getState: () => ({ sessionToken: "signed-test-session" }) },
}));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function operation(requestId = "request-one"): LayeredStageOperation {
  return {
    kind: "region",
    documentId: "document-test",
    canvasWidth: 2,
    canvasHeight: 2,
    region: { kind: "rect", x: 0, y: 0, width: 2, height: 2 },
    characterId: null,
    body: {
      requestId,
      projectId: "project-test",
      targetStages: ["lineart"],
      regionMask: { kind: "rect", x: 0, y: 0, width: 2, height: 2 },
      characterId: null,
      sceneInstruction: "선화를 그려 주세요.",
      backgroundReferenceRef: null,
    },
  };
}

function clientMocks() {
  return {
    status: vi
      .fn<LayeredStageApiClient["status"]>()
      .mockResolvedValue(LAYERED_TEST_STATUS),
    region: vi
      .fn<LayeredStageApiClient["region"]>()
      .mockImplementation(async (body) => layeredTestResult(body.requestId)),
    character: vi
      .fn<LayeredStageApiClient["character"]>()
      .mockImplementation(async (body) => layeredTestResult(body.requestId)),
    job: vi.fn<LayeredStageApiClient["job"]>(),
  } satisfies LayeredStageApiClient;
}
function resultHandler() {
  return vi
    .fn<Parameters<typeof useLayeredStageGeneration>[0]["onResult"]>()
    .mockResolvedValue(undefined);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("레이어 생성의 계정·상태 조회", () => {
  it("로그인하지 않았으면 상태 조회와 생성을 시작하지 않는다", async () => {
    const client = clientMocks();
    const onResult = resultHandler();
    const { result } = renderHook(() =>
      useLayeredStageGeneration({ actorId: null, client, onResult }),
    );
    await act(() => result.current.run(operation()));
    expect(client.status).not.toHaveBeenCalled();
    expect(client.region).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(false);
    expect(result.current.statusLoading).toBe(false);
  });

  it("상태 조회 실패를 표시하고 명시적으로 새로고침하여 복구한다", async () => {
    const client = clientMocks();
    client.status.mockRejectedValueOnce(
      new Error("상태 서버에 연결하지 못했어요."),
    );
    const { result } = renderHook(() =>
      useLayeredStageGeneration({
        actorId: "actor-one",
        client,
        onResult: resultHandler(),
      }),
    );
    await waitFor(() =>
      expect(result.current.statusError).toContain("상태 서버"),
    );
    expect(result.current.statusLoading).toBe(false);
    act(() => result.current.refreshStatus());
    await waitFor(() =>
      expect(result.current.status).toEqual(LAYERED_TEST_STATUS),
    );
    expect(result.current.statusError).toBeNull();
    expect(client.status).toHaveBeenCalledTimes(2);
  });

  it("조회 중 로그아웃하면 loading을 끝내고 늦은 이전 계정 응답을 차단한다", async () => {
    const pending = deferred<LayeredStageStatus>();
    const client = clientMocks();
    client.status.mockReturnValueOnce(pending.promise);
    const onResult = resultHandler();
    const initialProps: { actorId: string | null } = { actorId: "actor-one" };
    const { result, rerender } = renderHook(
      ({ actorId }) => useLayeredStageGeneration({ actorId, client, onResult }),
      { initialProps },
    );
    expect(result.current.statusLoading).toBe(true);
    rerender({ actorId: null });
    expect(client.status.mock.calls[0]?.[0]?.aborted).toBe(true);
    expect(result.current.statusLoading).toBe(false);
    await act(async () => {
      pending.resolve(LAYERED_TEST_STATUS);
      await pending.promise;
    });
    expect(result.current.status).toBeNull();
  });
});

describe("레이어 생성의 중복 방지와 같은 요청 복구", () => {
  it("같은 렌더에서 두 번 눌러도 한 번만 생성하고 한 번만 적용한다", async () => {
    const pending = deferred<LayeredStageGenerationResponse>();
    const client = clientMocks();
    client.region.mockReturnValueOnce(pending.promise);
    const onResult = resultHandler();
    const { result } = renderHook(() =>
      useLayeredStageGeneration({ actorId: "actor-one", client, onResult }),
    );
    const op = operation();
    const runs: Promise<void>[] = [];
    act(() => {
      runs.push(result.current.run(op), result.current.run(op));
    });
    expect(client.region).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);
    await act(async () => {
      pending.resolve(layeredTestResult(op.body.requestId));
      await Promise.all(runs);
    });
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0]?.[0]).toBe(op);
    expect(result.current.busy).toBe(false);
    expect(result.current.canRetry).toBe(false);
  });

  it("processing 영수증은 같은 job만 조회하며 생성 POST를 반복하지 않는다", async () => {
    vi.useFakeTimers();
    const op = operation();
    const processing = layeredTestResult(op.body.requestId, [], {
      status: "processing",
    });
    const completed = layeredTestResult(op.body.requestId);
    const client = clientMocks();
    client.region.mockResolvedValueOnce(processing);
    client.job
      .mockResolvedValueOnce(processing)
      .mockResolvedValueOnce(completed);
    const onResult = resultHandler();
    const { result } = renderHook(() =>
      useLayeredStageGeneration({ actorId: "actor-one", client, onResult }),
    );
    const runs: Promise<void>[] = [];
    await act(async () => {
      runs.push(result.current.run(op));
      await Promise.resolve();
    });
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(client.job).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.all(runs);
    });
    expect(client.region).toHaveBeenCalledTimes(1);
    expect(client.job.mock.calls.map(([id]) => id)).toEqual([
      processing.jobId,
      processing.jobId,
    ]);
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(result.current.result).toEqual(completed);
  });

  it("부분 성공의 전달 자산을 적용하고 재시도 때 원래 requestId를 보존한다", async () => {
    const op = operation();
    const partial = layeredTestResult(op.body.requestId, undefined, {
      status: "partial",
      failures: [
        {
          stage: "coloring",
          code: "provider_timeout",
          message: "채색 생성이 지연되었어요.",
          retryable: true,
        },
      ],
    });
    const client = clientMocks();
    client.region.mockResolvedValueOnce(partial);
    const onResult = resultHandler();
    const { result } = renderHook(() =>
      useLayeredStageGeneration({ actorId: "actor-one", client, onResult }),
    );
    await act(() => result.current.run(op));
    expect(onResult.mock.calls[0]?.[1]).toEqual(partial);
    expect(result.current.canRetry).toBe(true);
    await act(async () => {
      result.current.retry();
      result.current.retry();
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(client.region).toHaveBeenCalledTimes(2);
    expect(client.region.mock.calls.map(([body]) => body.requestId)).toEqual([
      op.body.requestId,
      op.body.requestId,
    ]);
    expect(onResult).toHaveBeenCalledTimes(2);
  });

  it("전송 실패 후 명시적 재시도도 같은 멱등 요청을 사용한다", async () => {
    const op = operation();
    const client = clientMocks();
    client.region.mockRejectedValueOnce(new Error("네트워크 연결이 끊겼어요."));
    const onResult = resultHandler();
    const { result } = renderHook(() =>
      useLayeredStageGeneration({ actorId: "actor-one", client, onResult }),
    );
    await act(() => result.current.run(op));
    expect(onResult).not.toHaveBeenCalled();
    expect(result.current.canRetry).toBe(true);
    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(client.region.mock.calls.map(([body]) => body.requestId)).toEqual([
      op.body.requestId,
      op.body.requestId,
    ]);
    expect(result.current.error).toBeNull();
  });

  it("재시도 불가 실패는 버튼 상태와 직접 retry 호출 모두에서 재전송하지 않는다", async () => {
    const op = operation();
    const failed = layeredTestResult(op.body.requestId, [], {
      status: "failed",
      failures: [
        {
          stage: "lineart",
          code: "invalid_input",
          message: "입력 내용을 수정해 주세요.",
          retryable: false,
        },
      ],
    });
    const client = clientMocks();
    client.region.mockResolvedValueOnce(failed);
    const onResult = resultHandler();
    const { result } = renderHook(() =>
      useLayeredStageGeneration({ actorId: "actor-one", client, onResult }),
    );
    await act(() => result.current.run(op));
    expect(result.current.canRetry).toBe(false);
    expect(result.current.error).toContain("입력 내용을 수정");
    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });
    expect(client.region).toHaveBeenCalledTimes(1);
    expect(onResult).not.toHaveBeenCalled();
  });
});

describe("레이어 생성의 취소·언마운트·계정 전환", () => {
  it("전달된 결과 적용에 실패하면 새 POST 없이 같은 결과의 디코딩·적용을 재시도한다", async () => {
    const client = clientMocks();
    const onResult = resultHandler().mockRejectedValueOnce(
      new Error("이미지를 디코딩하지 못했어요."),
    );
    const { result } = renderHook(() =>
      useLayeredStageGeneration({ actorId: "actor-one", client, onResult }),
    );
    const op = operation();
    await act(() => result.current.run(op));
    expect(result.current.error).toContain("디코딩");
    expect(result.current.result?.status).toBe("complete");
    const delivered = result.current.result;
    expect(result.current.canRetry).toBe(true);
    expect(result.current.canRetryApplication).toBe(true);
    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(client.region).toHaveBeenCalledTimes(1);
    expect(client.region.mock.calls[0]?.[0]).toBe(op.body);
    expect(onResult).toHaveBeenCalledTimes(2);
    expect(onResult.mock.calls.map((call) => call[0])).toEqual([op, op]);
    expect(onResult.mock.calls[0]?.[1]).toBe(delivered);
    expect(onResult.mock.calls[1]?.[1]).toBe(delivered);
    expect(result.current.error).toBeNull();
    expect(result.current.canRetryApplication).toBe(false);
  });

  it("취소한 이전 응답이 새 요청의 결과와 busy 상태를 덮어쓰지 않는다", async () => {
    const first = deferred<LayeredStageGenerationResponse>();
    const second = deferred<LayeredStageGenerationResponse>();
    const client = clientMocks();
    client.region
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const onResult = resultHandler();
    const { result } = renderHook(() =>
      useLayeredStageGeneration({ actorId: "actor-one", client, onResult }),
    );
    const runs: Promise<void>[] = [];
    act(() => {
      runs.push(result.current.run(operation("first")));
    });
    act(() => result.current.cancel());
    expect(client.region.mock.calls[0]?.[1]?.aborted).toBe(true);
    act(() => {
      runs.push(result.current.run(operation("second")));
    });
    await act(async () => {
      first.resolve(layeredTestResult("first"));
      await runs[0];
    });
    expect(result.current.busy).toBe(true);
    expect(onResult).not.toHaveBeenCalled();
    await act(async () => {
      second.resolve(layeredTestResult("second"));
      await runs[1];
    });
    expect(onResult.mock.calls.map((call) => call[1].requestId)).toEqual([
      "second",
    ]);
    expect(result.current.result?.requestId).toBe("second");
  });

  it("언마운트가 전송을 중단하고 늦은 응답의 캔버스 적용을 막는다", async () => {
    const pending = deferred<LayeredStageGenerationResponse>();
    const client = clientMocks();
    client.region.mockReturnValueOnce(pending.promise);
    const onResult = resultHandler();
    const { result, unmount } = renderHook(() =>
      useLayeredStageGeneration({ actorId: "actor-one", client, onResult }),
    );
    const runs: Promise<void>[] = [];
    act(() => {
      runs.push(result.current.run(operation()));
    });
    unmount();
    expect(client.region.mock.calls[0]?.[1]?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(layeredTestResult("request-one"));
      await Promise.all(runs);
    });
    expect(onResult).not.toHaveBeenCalled();
  });

  it("다른 계정으로 전환하면 이전 생성과 재시도 문맥을 버린다", async () => {
    const pending = deferred<LayeredStageGenerationResponse>();
    const client = clientMocks();
    client.region.mockReturnValueOnce(pending.promise);
    const onResult = resultHandler();
    const { result, rerender } = renderHook(
      ({ actorId }) => useLayeredStageGeneration({ actorId, client, onResult }),
      { initialProps: { actorId: "actor-one" } },
    );
    const runs: Promise<void>[] = [];
    act(() => {
      runs.push(result.current.run(operation()));
    });
    rerender({ actorId: "actor-two" });
    expect(client.region.mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(result.current.busy).toBe(false);
    expect(result.current.canRetry).toBe(false);
    await act(async () => {
      pending.resolve(layeredTestResult("request-one"));
      await Promise.all(runs);
    });
    expect(onResult).not.toHaveBeenCalled();
    expect(result.current.result).toBeNull();
  });

  it("응답을 디코딩하다 취소해도 같은 키로 결과 적용을 복구할 수 있다", async () => {
    const applying = deferred<void>();
    const client = clientMocks();
    const onResult = resultHandler().mockImplementationOnce(
      () => applying.promise,
    );
    const { result } = renderHook(() =>
      useLayeredStageGeneration({ actorId: "actor-one", client, onResult }),
    );
    const runs: Promise<void>[] = [];
    act(() => {
      runs.push(result.current.run(operation()));
    });
    await waitFor(() => expect(onResult).toHaveBeenCalledTimes(1));
    act(() => result.current.cancel());
    expect(onResult.mock.calls[0]?.[2].aborted).toBe(true);
    expect(result.current.canRetry).toBe(true);
    await act(async () => {
      applying.resolve(undefined);
      await Promise.all(runs);
    });
    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(client.region.mock.calls.map(([body]) => body.requestId)).toEqual([
      "request-one",
    ]);
    expect(onResult.mock.calls[1]?.[1]).toBe(onResult.mock.calls[0]?.[1]);
    expect(onResult.mock.calls[1]?.[2].aborted).toBe(false);
    expect(onResult).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
  });
});


it("진행 상태 GET이 멈춰도 십 분 뒤 중단하고 같은 키로 복구할 수 있다", async () => {
  const client = clientMocks();
  const onResult = resultHandler();
  const lookup = deferred<LayeredStageGenerationResponse>();
  client.region.mockImplementationOnce(async (body) => layeredTestResult(body.requestId, [], { status: "processing" }));
  client.job.mockReturnValueOnce(lookup.promise);
  const { result } = renderHook(() => useLayeredStageGeneration({ actorId: "actor-one", client, onResult }));
  await waitFor(() => expect(result.current.statusLoading).toBe(false));
  vi.useFakeTimers();
  let running: Promise<void> | undefined;
  act(() => { running = result.current.run(operation()); });
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(client.job).toHaveBeenCalledTimes(1);
  const signal = client.job.mock.calls[0]?.[1];
  expect(signal?.aborted).toBe(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); await running; });
  expect(signal?.aborted).toBe(true);
  expect(result.current.busy).toBe(false);
  expect(result.current.canRetry).toBe(true);
  expect(result.current.error).toContain("같은 요청 확인");
  expect(result.current.error).not.toContain("요청을 중단했어요");
  await act(async () => { lookup.resolve(layeredTestResult("late")); });
  expect(onResult).not.toHaveBeenCalled();
  await act(async () => { result.current.retry(); });
  expect(client.region).toHaveBeenCalledTimes(2);
  expect(client.region.mock.calls[1]?.[0]).toEqual(client.region.mock.calls[0]?.[0]);
  expect(onResult).toHaveBeenCalledTimes(1);
});


it("응답하지 않는 조회를 사용자가 취소하면 마감 타이머도 즉시 정리한다", async () => {
  const client = clientMocks();
  client.region.mockImplementationOnce(async (body) => layeredTestResult(body.requestId, [], { status: "processing" }));
  client.job.mockReturnValueOnce(new Promise(() => undefined));
  const { result } = renderHook(() => useLayeredStageGeneration({ actorId: "actor-one", client, onResult: resultHandler() }));
  await waitFor(() => expect(result.current.statusLoading).toBe(false));
  vi.useFakeTimers();
  let running: Promise<void> | undefined;
  act(() => { running = result.current.run(operation()); });
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  act(() => result.current.cancel());
  await act(async () => { await running; });
  expect(result.current.error).toContain("요청을 중단했어요");
  expect(result.current.canRetry).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
