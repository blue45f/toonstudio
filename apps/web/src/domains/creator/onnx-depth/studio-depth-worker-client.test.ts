import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioDepthWorkerClient, type StudioDepthWorkerLike } from "./studio-depth-worker-client";
import {
  STUDIO_DEPTH_WORKER_PROTOCOL_VERSION,
  type StudioDepthWorkerResponse,
  type StudioDepthWorkerRunMessage,
} from "./studio-depth-worker-protocol";

const P = STUDIO_DEPTH_WORKER_PROTOCOL_VERSION;

class FakeWorker implements StudioDepthWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: { readonly message?: string; preventDefault?(): void }) => void) | null = null;
  onmessageerror: ((event: MessageEvent<unknown>) => void) | null = null;
  readonly sent: StudioDepthWorkerRunMessage[] = [];
  readonly transfers: Transferable[][] = [];
  terminated = 0;

  postMessage(message: StudioDepthWorkerRunMessage, transfer: Transferable[]): void {
    this.sent.push(message);
    this.transfers.push(transfer);
  }

  terminate(): void {
    this.terminated += 1;
  }

  emit(message: StudioDepthWorkerResponse): void {
    this.onmessage?.({ data: message } as MessageEvent<unknown>);
  }

  ready(): void {
    this.emit({ type: "ready", protocol: P });
  }

  lastId(): number {
    return this.sent.at(-1)?.id ?? -1;
  }
}

function request(signal?: AbortSignal, onProgress?: (progress: unknown) => void) {
  return { rgba: new Uint8ClampedArray(392 * 392 * 4), size: 392 as const, signal, onProgress };
}

function result(id: number): StudioDepthWorkerResponse {
  return {
    type: "result", protocol: P, id, size: 392, depth: new Float32Array(392 * 392).fill(0.5),
    timings: { downloadMs: 100, sessionMs: 200, inferenceMs: 300 }, threads: 3,
  };
}

/** 마이크로태스크를 비워 spawn → ready → postMessage 순서가 진행되게 한다. */
async function flush(): Promise<void> {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

describe("깊이 워커 클라이언트", () => {
  let workers: FakeWorker[];
  let client: StudioDepthWorkerClient;

  beforeEach(() => {
    vi.useFakeTimers();
    workers = [];
    client = new StudioDepthWorkerClient({
      workerFactory: () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
    });
  });

  afterEach(() => {
    client.dispose();
    vi.useRealTimers();
  });

  it("준비를 기다린 뒤 픽셀을 넘기고, 진행 소식을 전한 다음 결과를 돌려준다", async () => {
    const progress = vi.fn();
    const pending = client.estimate(request(undefined, progress));
    await flush();
    const worker = workers[0]!;
    expect(worker.sent).toHaveLength(0);
    worker.ready();
    await flush();
    expect(worker.sent).toHaveLength(1);
    expect(worker.sent[0]?.size).toBe(392);
    expect(worker.transfers[0]).toEqual([worker.sent[0]?.rgba.buffer]);
    const id = worker.lastId();
    worker.emit({ type: "progress", protocol: P, id, stage: "download", loaded: 50, total: 200 });
    worker.emit({ type: "progress", protocol: P, id, stage: "session" });
    worker.emit({ type: "progress", protocol: P, id, stage: "infer" });
    worker.emit(result(id));
    const estimate = await pending;
    expect(estimate.depth).toHaveLength(392 * 392);
    expect(estimate.threads).toBe(3);
    expect(estimate.timings.inferenceMs).toBe(300);
    expect(progress.mock.calls.map(([value]) => value)).toEqual([
      { stage: "download", fraction: 0.25 },
      { stage: "session" },
      { stage: "infer" },
    ]);
    expect(worker.terminated).toBe(0);
    expect(client.alive).toBe(true);
  });

  it("다른 요청의 소식과 버전이 다른 메시지는 무시한다", async () => {
    const pending = client.estimate(request());
    await flush();
    const worker = workers[0]!;
    worker.ready();
    await flush();
    worker.emit(result(worker.lastId() + 10));
    worker.onmessage?.({ data: { ...result(worker.lastId()), protocol: 99 } } as MessageEvent<unknown>);
    worker.emit(result(worker.lastId()));
    await expect(pending).resolves.toMatchObject({ size: 392 });
  });

  it("취소하면 워커를 한 번 끝내고 AbortError로 끝나며, 다음 요청은 워커를 새로 만든다", async () => {
    const controller = new AbortController();
    const pending = client.estimate(request(controller.signal));
    await flush();
    workers[0]!.ready();
    await flush();
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(workers[0]!.terminated).toBe(1);
    expect(client.alive).toBe(false);

    const next = client.estimate(request());
    await flush();
    expect(workers).toHaveLength(2);
    workers[1]!.ready();
    await flush();
    workers[1]!.emit(result(workers[1]!.lastId()));
    await expect(next).resolves.toMatchObject({ size: 392 });
  });

  it("준비 15초·세션+추론 120초를 넘기면 timeout으로 끝나고 워커를 끝낸다", async () => {
    const stalled = client.estimate(request());
    await flush();
    vi.advanceTimersByTime(15_000);
    await expect(stalled).rejects.toMatchObject({ name: "StudioDepthError", code: "timeout" });
    expect(workers[0]!.terminated).toBe(1);

    const slow = client.estimate(request());
    await flush();
    const worker = workers[1]!;
    worker.ready();
    await flush();
    worker.emit({ type: "progress", protocol: P, id: worker.lastId(), stage: "session" });
    vi.advanceTimersByTime(119_000);
    worker.emit({ type: "progress", protocol: P, id: worker.lastId(), stage: "infer" });
    vi.advanceTimersByTime(1_000);
    await expect(slow).rejects.toMatchObject({ code: "timeout" });
    expect(worker.terminated).toBe(1);
  });

  it("메모리가 적은 기기는 180초까지 기다리고, 내려받기는 소식이 45초 없을 때만 끊는다", async () => {
    const constrained = client.estimate({ ...request(), constrained: true });
    await flush();
    const worker = workers[0]!;
    worker.ready();
    await flush();
    const id = worker.lastId();
    for (let index = 0; index < 5; index += 1) {
      vi.advanceTimersByTime(40_000);
      worker.emit({ type: "progress", protocol: P, id, stage: "download", loaded: index * 10, total: 100 });
    }
    worker.emit({ type: "progress", protocol: P, id, stage: "infer" });
    vi.advanceTimersByTime(170_000);
    worker.emit(result(id));
    await expect(constrained).resolves.toMatchObject({ size: 392 });
  });

  it("마지막 결과 60초 뒤 워커를 끝내고, 그 사이 새 요청이 오면 유휴 타이머를 멈춘다", async () => {
    const first = client.estimate(request());
    await flush();
    const worker = workers[0]!;
    worker.ready();
    await flush();
    worker.emit(result(worker.lastId()));
    await first;
    vi.advanceTimersByTime(59_000);
    expect(worker.terminated).toBe(0);
    const second = client.estimate(request());
    await flush();
    vi.advanceTimersByTime(5_000);
    expect(worker.terminated).toBe(0);
    expect(workers).toHaveLength(1);
    worker.emit(result(worker.lastId()));
    await second;
    vi.advanceTimersByTime(60_000);
    expect(worker.terminated).toBe(1);
    expect(client.alive).toBe(false);
  });

  it("워커 오류 코드와 HTTP 상태를 그대로 전하고 워커를 끝낸다", async () => {
    const pending = client.estimate(request());
    await flush();
    const worker = workers[0]!;
    worker.ready();
    await flush();
    worker.emit({ type: "error", protocol: P, id: worker.lastId(), code: "modelLoad", status: 404 });
    await expect(pending).rejects.toMatchObject({ name: "StudioDepthError", code: "modelLoad", status: 404 });
    expect(worker.terminated).toBe(1);

    const memory = client.estimate(request());
    await flush();
    workers[1]!.ready();
    await flush();
    workers[1]!.emit({ type: "error", protocol: P, id: workers[1]!.lastId(), code: "memory" });
    await expect(memory).rejects.toMatchObject({ code: "memory" });
  });

  it("워커를 만들 수 없거나 모듈이 깨지면 worker 오류다(메인 스레드 대체 없음)", async () => {
    const broken = new StudioDepthWorkerClient({ workerFactory: () => { throw new Error("Worker is not defined"); } });
    await expect(broken.estimate(request())).rejects.toMatchObject({ name: "StudioDepthError", code: "worker" });

    const pending = client.estimate(request());
    await flush();
    workers[0]!.onerror?.({ message: "SyntaxError", preventDefault: vi.fn() });
    await expect(pending).rejects.toMatchObject({ code: "worker" });
    expect(workers[0]!.terminated).toBe(1);
  });

  it("동시에는 하나만 돈다: 두 번째 요청은 busy로 거절한다", async () => {
    const first = client.estimate(request());
    await expect(client.estimate(request())).rejects.toMatchObject({ code: "busy" });
    await flush();
    workers[0]!.ready();
    await flush();
    expect(workers[0]!.sent).toHaveLength(1);
    workers[0]!.emit(result(workers[0]!.lastId()));
    await expect(first).resolves.toBeTruthy();
  });

  it("패널이 닫혀 dispose하면 기다리던 요청은 AbortError로 끝나고 다음 요청을 받을 수 있다", async () => {
    const pending = client.estimate(request());
    await flush();
    workers[0]!.ready();
    await flush();
    client.dispose();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    const next = client.estimate(request());
    await flush();
    workers[1]!.ready();
    await flush();
    workers[1]!.emit(result(workers[1]!.lastId()));
    await expect(next).resolves.toBeTruthy();
  });
});
