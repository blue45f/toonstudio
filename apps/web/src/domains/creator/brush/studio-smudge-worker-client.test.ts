import { afterEach, describe, expect, it, vi } from "vitest";

import { smudgeStroke, type SmudgeMixModel, type SmudgeStrokeOptions } from "../workspace/smudge";
import {
  disposeStudioSmudgeModuleWorker,
  runStudioSmudgeWorker,
  type StudioSmudgeWorkerLike,
} from "../workspace/smudge-worker-client";
import {
  studioSmudgeSuccessTransfers,
  type StudioSmudgeWorkerResponseMessage,
  type StudioSmudgeWorkerRunMessage,
  type StudioSmudgeWorkerRunRequest,
  type StudioSmudgeWorkerSuccessMessage,
} from "../workspace/smudge-worker-protocol";

function request(): StudioSmudgeWorkerRunRequest {
  const data = new Uint8ClampedArray(12 * 10 * 4);
  for (let offset = 0; offset < data.length; offset += 4) {
    data[offset] = (offset * 7) % 256;
    data[offset + 1] = (offset * 11) % 256;
    data[offset + 2] = (offset * 13) % 256;
    data[offset + 3] = 255;
  }
  return {
    data,
    w: 12,
    h: 10,
    points: [{ x: 3, y: 4 }, { x: 8, y: 6 }],
    radiusPx: 3,
    strength: 0.55,
  };
}

class ApplyingWorker implements StudioSmudgeWorkerLike {
  onmessage: StudioSmudgeWorkerLike["onmessage"] = null;
  onerror: StudioSmudgeWorkerLike["onerror"] = null;
  postCount = 0;
  terminateCount = 0;

  constructor() {
    queueMicrotask(() => this.onmessage?.({
      data: { type: "studio-smudge/ready", version: 1 },
    } as MessageEvent<StudioSmudgeWorkerResponseMessage>));
  }

  postMessage(message: StudioSmudgeWorkerRunMessage, transfer: Transferable[]): void {
    this.postCount += 1;
    const received = structuredClone(message, { transfer });
    const { data, w, h, points, radiusPx, strength } = received.request;
    const response: StudioSmudgeWorkerSuccessMessage = {
      type: "studio-smudge/success",
      version: 1,
      data: smudgeStroke(data, w, h, points, radiusPx, strength),
    };
    const returned = structuredClone(response, {
      transfer: studioSmudgeSuccessTransfers(response),
    });
    this.onmessage?.({ data: returned } as MessageEvent<StudioSmudgeWorkerResponseMessage>);
  }

  terminate(): void {
    this.terminateCount += 1;
  }
}

class HangingWorker implements StudioSmudgeWorkerLike {
  onmessage: StudioSmudgeWorkerLike["onmessage"] = null;
  onerror: StudioSmudgeWorkerLike["onerror"] = null;
  postCount = 0;
  terminateCount = 0;

  constructor() {
    queueMicrotask(() => this.onmessage?.({
      data: { type: "studio-smudge/ready", version: 1 },
    } as MessageEvent<StudioSmudgeWorkerResponseMessage>));
  }

  postMessage(): void {
    this.postCount += 1;
  }

  terminate(): void {
    this.terminateCount += 1;
  }
}

class MalformedFailureWorker extends HangingWorker {
  override postMessage(): void {
    this.onmessage?.({
      data: { type: "studio-smudge/failure", version: 1 },
    } as unknown as MessageEvent<StudioSmudgeWorkerResponseMessage>);
  }
}

afterEach(() => {
  disposeStudioSmudgeModuleWorker();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("runStudioSmudgeWorker", () => {
  it("runs direct only when explicitly selected and rejects an unavailable Worker", async () => {
    const directInput = request();
    const expectedInput = structuredClone(directInput);
    const expected = smudgeStroke(
      expectedInput.data,
      expectedInput.w,
      expectedInput.h,
      expectedInput.points,
      expectedInput.radiusPx,
      expectedInput.strength,
    );
    await expect(runStudioSmudgeWorker(directInput, {
      executionMode: "direct",
    })).resolves.toEqual({ execution: "direct", data: expected });

    const workerInput = request();
    await expect(runStudioSmudgeWorker(workerInput, {
      workerFactory: null,
    })).rejects.toMatchObject({ name: "StudioSmudgeWorkerUnavailableError" });
    expect(workerInput.data.byteLength).toBe(workerInput.w * workerInput.h * 4);
  });

  it("keeps exact direct/worker parity and terminates an explicit one-shot Worker", async () => {
    const input = request();
    const expectedInput = structuredClone(input);
    const expected = smudgeStroke(
      expectedInput.data,
      expectedInput.w,
      expectedInput.h,
      expectedInput.points,
      expectedInput.radiusPx,
      expectedInput.strength,
    );
    const worker = new ApplyingWorker();

    const result = await runStudioSmudgeWorker(input, { workerFactory: () => worker });

    expect(result.execution).toBe("worker");
    expect(result.data).toEqual(expected);
    expect(input.data.byteLength).toBe(0);
    expect(worker.postCount).toBe(1);
    expect(worker.terminateCount).toBe(1);
  });

  it("reuses one warm default module Worker across sequential strokes", async () => {
    let worker: ApplyingWorker | null = null;
    const WorkerConstructor = vi.fn(function MockWorker() {
      worker = new ApplyingWorker();
      return worker;
    });
    vi.stubGlobal("Worker", WorkerConstructor);

    await expect(runStudioSmudgeWorker(request())).resolves.toMatchObject({ execution: "worker" });
    await expect(runStudioSmudgeWorker(request())).resolves.toMatchObject({ execution: "worker" });

    expect(WorkerConstructor).toHaveBeenCalledOnce();
    expect(worker!.postCount).toBe(2);
    expect(worker!.terminateCount).toBe(0);
    disposeStudioSmudgeModuleWorker();
    expect(worker!.terminateCount).toBe(1);
  });

  it("disposes an idle shared Worker after 45 seconds and recreates it on the next request", async () => {
    vi.useFakeTimers();
    const workers: ApplyingWorker[] = [];
    const WorkerConstructor = vi.fn(function MockWorker() {
      const worker = new ApplyingWorker();
      workers.push(worker);
      return worker;
    });
    vi.stubGlobal("Worker", WorkerConstructor);

    const first = runStudioSmudgeWorker(request());
    await vi.advanceTimersByTimeAsync(0);
    await expect(first).resolves.toMatchObject({ execution: "worker" });
    await vi.advanceTimersByTimeAsync(44_999);
    expect(workers[0]!.terminateCount).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(workers[0]!.terminateCount).toBe(1);

    const recovered = runStudioSmudgeWorker(request());
    await vi.advanceTimersByTimeAsync(0);
    await expect(recovered).resolves.toMatchObject({ execution: "worker" });
    expect(WorkerConstructor).toHaveBeenCalledTimes(2);
  });

  it("dispose aborts active and queued work without resurrecting the old generation", async () => {
    vi.useFakeTimers();
    let firstWorker: HangingWorker | null = null;
    let recoveredWorker: ApplyingWorker | null = null;
    const WorkerConstructor = vi.fn(function MockWorker() {
      if (WorkerConstructor.mock.calls.length === 1) {
        firstWorker = new HangingWorker();
        return firstWorker;
      }
      recoveredWorker = new ApplyingWorker();
      return recoveredWorker;
    });
    vi.stubGlobal("Worker", WorkerConstructor);

    const pending = runStudioSmudgeWorker(request(), { operationTimeoutMilliseconds: 120_000 });
    const queued = runStudioSmudgeWorker(request());
    await vi.advanceTimersByTimeAsync(0);
    expect(firstWorker!.postCount).toBe(1);
    const disposed = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    const queuedDisposed = expect(queued).rejects.toMatchObject({ name: "AbortError" });
    disposeStudioSmudgeModuleWorker();
    const recovered = runStudioSmudgeWorker(request());

    await disposed;
    await queuedDisposed;
    await vi.advanceTimersByTimeAsync(0);
    await expect(recovered).resolves.toMatchObject({ execution: "worker" });
    expect(firstWorker!.terminateCount).toBe(1);
    expect(WorkerConstructor).toHaveBeenCalledTimes(2);
    expect(recoveredWorker!.terminateCount).toBe(0);
  });

  it("rejects a malformed failure payload and recreates the warm Worker", async () => {
    let broken: MalformedFailureWorker | null = null;
    let recovered: ApplyingWorker | null = null;
    const WorkerConstructor = vi.fn(function MockWorker() {
      if (WorkerConstructor.mock.calls.length === 1) {
        broken = new MalformedFailureWorker();
        return broken;
      }
      recovered = new ApplyingWorker();
      return recovered;
    });
    vi.stubGlobal("Worker", WorkerConstructor);

    await expect(runStudioSmudgeWorker(request())).rejects.toThrow(/알 수 없는 응답/u);
    expect(broken!.terminateCount).toBe(1);
    await expect(runStudioSmudgeWorker(request())).resolves.toMatchObject({ execution: "worker" });
    expect(WorkerConstructor).toHaveBeenCalledTimes(2);
    expect(recovered!.terminateCount).toBe(0);
  });

  it("keeps unrelated bytes attached when transferring a partial view", async () => {
    const base = request();
    const backing = new ArrayBuffer(base.data.byteLength + 16);
    const view = new Uint8ClampedArray(backing, 8, base.data.byteLength);
    view.set(base.data);
    new Uint8Array(backing, 0, 4).set([9, 8, 7, 6]);

    await runStudioSmudgeWorker(
      { ...base, data: view },
      { workerFactory: () => new ApplyingWorker() },
    );

    expect(backing.byteLength).toBe(base.data.byteLength + 16);
    expect(Array.from(new Uint8Array(backing, 0, 4))).toEqual([9, 8, 7, 6]);
  });

  it("keeps abort classified separately from timeout and recovers after timeout", async () => {
    const abortWorker = new HangingWorker();
    const controller = new AbortController();
    const pending = runStudioSmudgeWorker(request(), {
      signal: controller.signal,
      workerFactory: () => abortWorker,
    });
    const aborted = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await Promise.resolve();
    controller.abort();
    await aborted;
    expect(abortWorker.terminateCount).toBe(1);

    vi.useFakeTimers();
    let timeoutWorker: HangingWorker | null = null;
    let recoveredWorker: ApplyingWorker | null = null;
    const WorkerConstructor = vi.fn(function MockWorker() {
      if (WorkerConstructor.mock.calls.length === 1) {
        timeoutWorker = new HangingWorker();
        return timeoutWorker;
      }
      recoveredWorker = new ApplyingWorker();
      return recoveredWorker;
    });
    vi.stubGlobal("Worker", WorkerConstructor);
    const timedOut = runStudioSmudgeWorker(request(), {
      operationTimeoutMilliseconds: 5,
    });
    const timedOutExpectation = expect(timedOut).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(6);
    await timedOutExpectation;
    expect(timeoutWorker!.terminateCount).toBe(1);

    const recovered = runStudioSmudgeWorker(request());
    await vi.advanceTimersByTimeAsync(0);
    await expect(recovered).resolves.toMatchObject({ execution: "worker" });
    expect(WorkerConstructor).toHaveBeenCalledTimes(2);
    expect(recoveredWorker!.terminateCount).toBe(0);
  });
});

/** 받은 요청을 기록하고 픽셀을 그대로 돌려주는 Worker 대역(전송 직전 요청 모양을 본다). */
class RecordingWorker implements StudioSmudgeWorkerLike {
  onmessage: StudioSmudgeWorkerLike["onmessage"] = null;
  onerror: StudioSmudgeWorkerLike["onerror"] = null;
  readonly requests: StudioSmudgeWorkerRunRequest[] = [];

  constructor() {
    queueMicrotask(() => this.onmessage?.({
      data: { type: "studio-smudge/ready", version: 1 },
    } as MessageEvent<StudioSmudgeWorkerResponseMessage>));
  }

  postMessage(message: StudioSmudgeWorkerRunMessage, transfer: Transferable[]): void {
    const received = structuredClone(message, { transfer });
    this.requests.push(received.request);
    const response: StudioSmudgeWorkerSuccessMessage = {
      type: "studio-smudge/success",
      version: 1,
      data: received.request.data,
    };
    this.onmessage?.({ data: response } as MessageEvent<StudioSmudgeWorkerResponseMessage>);
  }

  terminate(): void {
    // 일회용 대역이라 정리할 것이 없다.
  }
}

async function postedRequest(input: StudioSmudgeWorkerRunRequest): Promise<StudioSmudgeWorkerRunRequest> {
  const worker = new RecordingWorker();
  await runStudioSmudgeWorker(input, { workerFactory: () => worker });
  expect(worker.requests).toHaveLength(1);
  return worker.requests[0]!;
}

function directPixels(options?: SmudgeStrokeOptions): number[] {
  const { data, w, h, points, radiusPx, strength } = request();
  return Array.from(smudgeStroke(data, w, h, points, radiusPx, strength, options));
}

describe("runStudioSmudgeWorker — 가장자리 단단함·색 섞기 방식", () => {
  const LEGACY_KEYS = ["data", "h", "points", "radiusPx", "strength", "w"];

  it("두 항목을 Worker 요청에 그대로 싣는다", async () => {
    const posted = await postedRequest({ ...request(), hardness: 0.6, mixModel: "pigment" });
    expect(posted.hardness).toBe(0.6);
    expect(posted.mixModel).toBe("pigment");
    expect(Object.keys(posted).toSorted()).toEqual([...LEGACY_KEYS, "hardness", "mixModel"].toSorted());
  });

  it("펜 필압이 정한 점마다의 크기와 세기도 싣고, 없는 점은 예전 모양 그대로 보낸다", async () => {
    const points = [{ x: 3, y: 4, size: 0.5, strength: 0.25 }, { x: 5, y: 5, strength: 1 }, { x: 8, y: 6 }];
    expect((await postedRequest({ ...request(), points })).points).toEqual(points);
    expect(Object.keys((await postedRequest(request())).points[0]!)).toEqual(["x", "y"]);
    const { data, w, h, radiusPx, strength } = request();
    expect((await runStudioSmudgeWorker({ ...request(), points }, { executionMode: "direct" })).data)
      .toEqual(smudgeStroke(data, w, h, points, radiusPx, strength));
  });

  it.each([Number.NaN, -0.1, 1.5])("0..1 을 벗어난 크기나 세기 %s 는 거절한다", async (weight) => {
    for (const key of ["size", "strength"] as const) {
      await expect(runStudioSmudgeWorker({ ...request(), points: [{ x: 3, y: 4, [key]: weight }, { x: 8, y: 6 }] }, { executionMode: "direct" }))
        .rejects.toThrow(/필압/u);
    }
  });

  it("단단함 0 과 rgb 방식도 값이 있으면 빠뜨리지 않는다", async () => {
    const posted = await postedRequest({ ...request(), hardness: 0, mixModel: "rgb" });
    expect(posted.hardness).toBe(0);
    expect(posted.mixModel).toBe("rgb");
  });

  it("두 항목이 없거나 undefined 인 요청은 예전과 같은 항목만 보낸다", async () => {
    expect(Object.keys(await postedRequest(request())).toSorted()).toEqual(LEGACY_KEYS);
    expect(Object.keys(await postedRequest({ ...request(), hardness: undefined, mixModel: undefined })).toSorted())
      .toEqual(LEGACY_KEYS);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -0.1, 1.5])(
    "0..1 을 벗어난 단단함 %s 은 Worker 를 만들기 전에 거절하고 픽셀 버퍼를 넘기지 않는다",
    async (hardness) => {
      const input = { ...request(), hardness };
      const workerFactory = vi.fn(() => new RecordingWorker());
      await expect(runStudioSmudgeWorker(input, { workerFactory })).rejects.toMatchObject({
        name: "RangeError",
        message: "문지르기 가장자리 단단함이 올바르지 않아요.",
      });
      await expect(runStudioSmudgeWorker(input, { executionMode: "direct" })).rejects.toThrow(/가장자리 단단함/u);
      expect(workerFactory).not.toHaveBeenCalled();
      expect(input.data.byteLength).toBe(input.w * input.h * 4);
    },
  );

  it("목록에 없는 색 섞기 방식은 거절한다", async () => {
    const unknownModel: string = "oil";
    const input = { ...request(), mixModel: unknownModel as SmudgeMixModel };
    const workerFactory = vi.fn(() => new RecordingWorker());
    await expect(runStudioSmudgeWorker(input, { workerFactory })).rejects.toMatchObject({
      name: "TypeError",
      message: "문지르기 색 섞기 방식이 올바르지 않아요.",
    });
    await expect(runStudioSmudgeWorker(input, { executionMode: "direct" })).rejects.toThrow(/색 섞기 방식/u);
    expect(workerFactory).not.toHaveBeenCalled();
    expect(input.data.byteLength).toBe(input.w * input.h * 4);
  });

  it("단단함의 양 끝값 0 과 1 은 받는다", async () => {
    await expect(runStudioSmudgeWorker({ ...request(), hardness: 0 }, { executionMode: "direct" }))
      .resolves.toMatchObject({ execution: "direct" });
    await expect(runStudioSmudgeWorker({ ...request(), hardness: 1 }, { executionMode: "direct" }))
      .resolves.toMatchObject({ execution: "direct" });
  });

  it("직접 실행도 두 항목을 smudgeStroke 옵션으로 쓴다", async () => {
    const both = { hardness: 0.6, mixModel: "pigment" } as const;
    const result = await runStudioSmudgeWorker({ ...request(), ...both }, { executionMode: "direct" });
    const pixels = Array.from(result.data);
    expect(pixels).toEqual(directPixels(both));
    // 직접 실행이 한 항목이라도 떨어뜨리면 아래 셋 중 하나와 같아진다.
    expect(pixels).not.toEqual(directPixels());
    expect(pixels).not.toEqual(directPixels({ hardness: 0.6 }));
    expect(pixels).not.toEqual(directPixels({ mixModel: "pigment" }));

    const hardnessOnly = await runStudioSmudgeWorker({ ...request(), hardness: 0.6 }, { executionMode: "direct" });
    expect(Array.from(hardnessOnly.data)).toEqual(directPixels({ hardness: 0.6 }));
    const pigmentOnly = await runStudioSmudgeWorker({ ...request(), mixModel: "pigment" }, { executionMode: "direct" });
    expect(Array.from(pigmentOnly.data)).toEqual(directPixels({ mixModel: "pigment" }));
    expect(directPixels({ hardness: 0.6 })).not.toEqual(directPixels({ mixModel: "pigment" }));
  });
});

describe("runStudioSmudgeWorker — 색 섞기 방식별 제한 시간", () => {
  /**
   * 응답하지 않는 Worker 로 기본(공유 Worker) 경로 요청을 보내고, stillRunningAt 시각까지는 기다리다가
   * deadline 에 TimeoutError 로 끊고 Worker 를 끝내는지 본다. 시간이 다 되면 Worker 를 그 자리에서 끝내므로
   * terminateCount 로 제한 시간이 지났는지 바로 알 수 있다.
   */
  async function expectTimeoutAt(
    input: StudioSmudgeWorkerRunRequest,
    stillRunningAt: readonly number[],
    deadline: number,
    options: { readonly operationTimeoutMilliseconds?: number } = {},
  ): Promise<void> {
    vi.useFakeTimers();
    const workers: HangingWorker[] = [];
    vi.stubGlobal("Worker", vi.fn(function MockWorker() {
      const worker = new HangingWorker();
      workers.push(worker);
      return worker;
    }));
    const outcome = runStudioSmudgeWorker(input, options).then(
      () => null,
      (reason: unknown) => reason,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.postCount).toBe(1);
    let elapsed = 0;
    for (const at of stillRunningAt) {
      await vi.advanceTimersByTimeAsync(at - elapsed);
      elapsed = at;
      expect(workers[0]!.terminateCount).toBe(0);
    }
    await vi.advanceTimersByTimeAsync(deadline - elapsed);
    expect(workers[0]!.terminateCount).toBe(1);
    await expect(outcome).resolves.toMatchObject({ name: "TimeoutError" });
  }

  it("물감 방식은 제한 시간을 따로 주지 않으면 30초를 넘겨도 기다리고 120초에 끊는다", async () => {
    // 물감 혼색은 기본 방식보다 몇 배 느려 큰 그림의 긴 획이 30초를 넘길 수 있다(그대로 끊으면 획이 버려진다).
    await expectTimeoutAt({ ...request(), mixModel: "pigment" }, [30_000, 119_999], 120_000);
  });

  it.each([undefined, "rgb"] as const)("색 섞기 방식 %s 는 예전처럼 30초에 끊는다", async (mixModel) => {
    await expectTimeoutAt(mixModel === undefined ? request() : { ...request(), mixModel }, [29_999], 30_000);
  });

  it("호출부가 정한 제한 시간은 물감 방식에도 그대로 쓴다", async () => {
    await expectTimeoutAt({ ...request(), mixModel: "pigment" }, [4], 5, { operationTimeoutMilliseconds: 5 });
  });
});
