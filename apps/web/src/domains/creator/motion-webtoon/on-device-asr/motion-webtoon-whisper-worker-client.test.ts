import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createMotionWebtoonWhisperWorkerClient,
  MOTION_WEBTOON_WHISPER_CLIENT_TIMEOUTS,
  type MotionWebtoonWhisperRunInput,
  type MotionWebtoonWhisperWorkerClient,
  type MotionWebtoonWhisperWorkerLike,
} from "./motion-webtoon-whisper-worker-client";
import {
  isMotionWebtoonWhisperError,
  MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION,
  type MotionWebtoonWhisperRunRequest,
  type MotionWebtoonWhisperWorkerResponse,
} from "./motion-webtoon-whisper-worker-protocol";

const P = MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION;
const T = MOTION_WEBTOON_WHISPER_CLIENT_TIMEOUTS;

class FakeWorker implements MotionWebtoonWhisperWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: { readonly message?: string; preventDefault?(): void }) => void) | null = null;
  onmessageerror: ((event: MessageEvent<unknown>) => void) | null = null;
  readonly sent: MotionWebtoonWhisperRunRequest[] = [];
  readonly transfers: Transferable[][] = [];
  terminated = 0;

  postMessage(message: unknown, transfer: Transferable[]): void {
    this.sent.push(message as MotionWebtoonWhisperRunRequest);
    this.transfers.push(transfer);
  }

  terminate(): void {
    this.terminated += 1;
  }

  emit(message: unknown): void {
    this.onmessage?.({ data: message } as MessageEvent<unknown>);
  }

  ready(): void {
    this.emit({ type: "ready", protocol: P } satisfies MotionWebtoonWhisperWorkerResponse);
  }

  lastId(): number {
    return this.sent.at(-1)?.id ?? -1;
  }

  progress(stage: "download" | "session" | "transcribe", id = this.lastId()): void {
    if (stage === "download") this.emit({ type: "progress", protocol: P, id, stage, loaded: 10, total: 100 });
    else if (stage === "session") this.emit({ type: "progress", protocol: P, id, stage });
    else this.emit({ type: "progress", protocol: P, id, stage, done: 1, total: 3 });
  }

  result(id = this.lastId()): void {
    this.emit({
      type: "result",
      protocol: P,
      id,
      text: " 안녕하세요.",
      chunks: [{ start: 0, end: 1.5, text: " 안녕하세요." }],
      timings: { downloadMs: 1, sessionMs: 2, transcribeMs: 3 },
      threads: 1,
    } satisfies MotionWebtoonWhisperWorkerResponse);
  }
}

function input(overrides: Partial<MotionWebtoonWhisperRunInput> = {}): MotionWebtoonWhisperRunInput {
  return { samples: new Float32Array(16_000), language: "ko", deviceClass: "standard", ...overrides };
}

/** 마이크로태스크를 비워 spawn → ready → postMessage 순서가 진행되게 한다. */
async function flush(): Promise<void> {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

async function expectCode(pending: Promise<unknown>, code: string, status?: number): Promise<void> {
  const error = await pending.then(() => null, (reason: unknown) => reason);
  expect(isMotionWebtoonWhisperError(error), String(error)).toBe(true);
  expect(error).toMatchObject(status === undefined ? { code } : { code, status });
}

async function expectAbort(pending: Promise<unknown>): Promise<void> {
  const error = await pending.then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(DOMException);
  expect((error as DOMException).name).toBe("AbortError");
}

describe("모션 웹툰 음성 인식 워커 클라이언트", () => {
  let workers: FakeWorker[];
  let client: MotionWebtoonWhisperWorkerClient;

  beforeEach(() => {
    vi.useFakeTimers();
    workers = [];
    client = createMotionWebtoonWhisperWorkerClient({
      factory: () => {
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

  /** 워커를 만들고 준비시킨 뒤 요청이 게시될 때까지 진행한다. */
  async function started(runInput = input()): Promise<{ pending: Promise<unknown>; worker: FakeWorker }> {
    const pending = client.run(runInput);
    pending.catch(() => undefined);
    await flush();
    const worker = workers.at(-1)!;
    worker.ready();
    await flush();
    return { pending, worker };
  }

  it("준비 전에는 게시하지 않고, 준비되면 샘플 버퍼를 넘긴 뒤 진행과 결과를 전한다", async () => {
    const onProgress = vi.fn();
    const samples = new Float32Array(16_000).fill(0.25);
    const pending = client.run(input({ samples, language: "en", onProgress }));
    await flush();
    const worker = workers[0]!;
    expect(worker.sent).toHaveLength(0);
    worker.ready();
    await flush();
    expect(worker.sent).toHaveLength(1);
    const sent = worker.sent[0]!;
    expect(sent).toMatchObject({ type: "run", protocol: P, language: "en", sampleRate: 16_000 });
    expect(sent.samples).toBe(samples);
    expect(worker.transfers[0]).toEqual([samples.buffer]);
    worker.progress("download");
    worker.progress("session");
    worker.progress("transcribe");
    worker.result();
    await expect(pending).resolves.toEqual({
      text: " 안녕하세요.",
      chunks: [{ start: 0, end: 1.5, text: " 안녕하세요." }],
      timings: { downloadMs: 1, sessionMs: 2, transcribeMs: 3 },
      threads: 1,
    });
    expect(onProgress.mock.calls.map(([value]) => value)).toEqual([
      { stage: "download", loaded: 10, total: 100 },
      { stage: "session" },
      { stage: "transcribe", done: 1, total: 3 },
    ]);
    expect(worker.terminated).toBe(0);
  });

  it("버퍼 일부만 덮는 view는 복사해서 넘긴다", async () => {
    const backing = new Float32Array(32_000).fill(0.5);
    const view = backing.subarray(8_000, 24_000);
    const { worker } = await started(input({ samples: view }));
    const sent = worker.sent[0]!;
    expect(sent.samples).not.toBe(view);
    expect(sent.samples).toEqual(view);
    expect(worker.transfers[0]).toEqual([sent.samples.buffer]);
    expect(worker.transfers[0]?.[0]).not.toBe(backing.buffer);
  });

  it("15초 안에 준비되지 않으면 worker로 끝나고 워커를 끝낸다", async () => {
    const pending = client.run(input());
    pending.catch(() => undefined);
    await flush();
    vi.advanceTimersByTime(T.readyMs);
    await expectCode(pending, "worker");
    expect(workers[0]?.terminated).toBe(1);
    expect(workers[0]?.sent).toHaveLength(0);
  });

  it("워커를 만들 수 없으면 worker다", async () => {
    const failing = createMotionWebtoonWhisperWorkerClient({
      factory: () => {
        throw new Error("Worker is not defined");
      },
    });
    await expectCode(failing.run(input()), "worker");
  });

  it("내려받기 소식이 45초 없으면 timeout이고, 소식이 오면 다시 기다린다", async () => {
    const { pending, worker } = await started();
    vi.advanceTimersByTime(T.downloadStallMs - 1);
    worker.progress("download");
    vi.advanceTimersByTime(T.downloadStallMs - 1);
    expect(worker.terminated).toBe(0);
    vi.advanceTimersByTime(1);
    await expectCode(pending, "timeout");
    expect(worker.terminated).toBe(1);
  });

  it.each([
    ["standard", T.sessionMs],
    ["constrained", T.constrainedSessionMs],
  ] as const)("세션 단계는 %s 기기에서 %i밀리초를 넘기면 timeout이다", async (deviceClass, limit) => {
    const { pending, worker } = await started(input({ deviceClass }));
    worker.progress("session");
    vi.advanceTimersByTime(limit - 1);
    expect(worker.terminated).toBe(0);
    vi.advanceTimersByTime(1);
    await expectCode(pending, "timeout");
  });

  it("전사 창 사이가 180초(메모리가 적은 기기 300초)를 넘기면 timeout이다", async () => {
    expect([T.windowMs, T.constrainedWindowMs]).toEqual([180_000, 300_000]);
    const { pending, worker } = await started();
    worker.progress("transcribe");
    vi.advanceTimersByTime(T.windowMs - 1);
    worker.progress("transcribe");
    vi.advanceTimersByTime(T.windowMs - 1);
    expect(worker.terminated).toBe(0);
    vi.advanceTimersByTime(1);
    await expectCode(pending, "timeout");

    const constrained = await started(input({ deviceClass: "constrained" }));
    constrained.worker.progress("transcribe");
    vi.advanceTimersByTime(T.windowMs);
    expect(constrained.worker.terminated).toBe(0);
    vi.advanceTimersByTime(T.constrainedWindowMs - T.windowMs);
    await expectCode(constrained.pending, "timeout");
  });

  it("세션 뒤에 늦게 온 내려받기 소식은 시간 제한을 줄이지 않는다", async () => {
    const onProgress = vi.fn();
    const { pending, worker } = await started(input({ onProgress }));
    worker.progress("session");
    worker.progress("download");
    vi.advanceTimersByTime(T.downloadStallMs);
    expect(worker.terminated).toBe(0);
    expect(onProgress).toHaveBeenCalledTimes(1);
    worker.result();
    await expect(pending).resolves.toMatchObject({ threads: 1 });
  });

  it("결과 60초 뒤 워커를 끝내고, 그 전에 다시 실행하면 같은 워커를 쓴다", async () => {
    const first = await started();
    first.worker.result();
    await first.pending;
    vi.advanceTimersByTime(T.idleMs - 1);
    const second = client.run(input());
    await flush();
    expect(workers).toHaveLength(1);
    expect(first.worker.sent).toHaveLength(2);
    first.worker.result();
    await second;
    vi.advanceTimersByTime(T.idleMs);
    expect(first.worker.terminated).toBe(1);
    // 끝난 뒤의 실행은 워커를 새로 만든다.
    const third = await started();
    expect(workers).toHaveLength(2);
    third.worker.result();
    await third.pending;
  });

  it("error 메시지는 코드와 상태를 담아 거절하고 워커를 끝낸다", async () => {
    const { pending, worker } = await started();
    worker.emit({ type: "error", protocol: P, id: worker.lastId(), code: "modelLoad", status: 404 });
    await expectCode(pending, "modelLoad", 404);
    expect(worker.terminated).toBe(1);
    const next = await started();
    expect(workers).toHaveLength(2);
    next.worker.result();
    await next.pending;
  });

  it("돌고 있는 동안의 실행은 busy이고 첫 실행에는 영향이 없다", async () => {
    const { pending, worker } = await started();
    await expectCode(client.run(input()), "busy");
    expect(worker.sent).toHaveLength(1);
    worker.result();
    await expect(pending).resolves.toMatchObject({ text: " 안녕하세요." });
  });

  it("취소하면 AbortError로 끝나고 워커를 끝내며, 이미 취소된 신호는 워커를 만들지 않는다", async () => {
    const controller = new AbortController();
    const { pending, worker } = await started(input({ signal: controller.signal }));
    controller.abort();
    await expectAbort(pending);
    expect(worker.terminated).toBe(1);

    const aborted = new AbortController();
    aborted.abort();
    await expectAbort(client.run(input({ signal: aborted.signal })));
    expect(workers).toHaveLength(1);
  });

  it("준비를 기다리는 동안 취소해도 AbortError다", async () => {
    const controller = new AbortController();
    const pending = client.run(input({ signal: controller.signal }));
    await flush();
    controller.abort();
    await expectAbort(pending);
    expect(workers[0]?.terminated).toBe(1);
  });

  it("onerror는 기본 동작을 막고 worker로, onmessageerror도 worker로 끝난다", async () => {
    const preventDefault = vi.fn();
    const first = await started();
    first.worker.onerror?.({ message: "boom", preventDefault });
    await expectCode(first.pending, "worker");
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(first.worker.terminated).toBe(1);

    const second = await started();
    second.worker.onmessageerror?.({ data: null } as MessageEvent<unknown>);
    await expectCode(second.pending, "worker");
  });

  it("다른 요청의 늦은 응답은 무시하고, 형식이 깨진 메시지는 worker로 끝난다", async () => {
    const first = await started();
    first.worker.result(first.worker.lastId() + 10);
    first.worker.emit({ type: "error", protocol: P, id: first.worker.lastId() + 10, code: "memory" });
    first.worker.result();
    await expect(first.pending).resolves.toMatchObject({ threads: 1 });

    const second = client.run(input());
    second.catch(() => undefined);
    await flush();
    first.worker.emit({ type: "result", protocol: 2, id: first.worker.lastId() });
    await expectCode(second, "worker");
    expect(first.worker.terminated).toBe(1);
  });

  it("실행 중에 dispose하면 AbortError로 끝난다", async () => {
    const { pending, worker } = await started();
    client.dispose();
    await expectAbort(pending);
    expect(worker.terminated).toBe(1);
  });
});
