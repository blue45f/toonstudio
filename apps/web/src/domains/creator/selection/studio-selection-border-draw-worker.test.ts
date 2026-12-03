import { afterEach, describe, expect, it, vi } from "vitest";

import { runStudioSelectionBorderDrawWorker, type StudioSelectionBorderDrawWorkerLike } from "./studio-selection-border-draw-client";
import {
  assertStudioSelectionBorderDrawWorkerRequest,
  STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION,
  studioSelectionBorderDrawResponseTransfers,
  type StudioSelectionBorderDrawWorkerRequest,
  type StudioSelectionBorderDrawWorkerResponseMessage,
  type StudioSelectionBorderDrawWorkerRunMessage,
} from "./studio-selection-border-draw-worker-protocol";
import { executeStudioSelectionBorderDrawRequest } from "./studio-selection-border-draw-worker-runtime";

import type { SelectionMaskPlan } from "../studio-selection-tools";

const version = STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION;

function request(overrides: Partial<StudioSelectionBorderDrawWorkerRequest> = {}): StudioSelectionBorderDrawWorkerRequest {
  return {
    width: 6,
    height: 4,
    widthPx: 1,
    placement: "inside",
    canvasEdge: true,
    selection: { subpaths: [], featherPx: 3, invert: true },
    flipX: false,
    flipY: false,
    ...overrides,
  };
}

class FakeWorker implements StudioSelectionBorderDrawWorkerLike {
  onmessage: StudioSelectionBorderDrawWorkerLike["onmessage"] = null;
  onerror: StudioSelectionBorderDrawWorkerLike["onerror"] = null;
  readonly posted: StudioSelectionBorderDrawWorkerRunMessage[] = [];
  terminated = 0;
  postMessage(message: StudioSelectionBorderDrawWorkerRunMessage): void {
    this.posted.push(message);
  }
  terminate(): void {
    this.terminated += 1;
  }
  emit(message: StudioSelectionBorderDrawWorkerResponseMessage): void {
    this.onmessage?.({ data: message } as MessageEvent<StudioSelectionBorderDrawWorkerResponseMessage>);
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("선택 테두리 그리기 Worker 실행부", () => {
  it("여백 포함 계획을 읽어 캔버스 크기 덮임을 돌려주고, 쓸 선택이 없으면 빈 덮임을 돌려준다", () => {
    const plans: SelectionMaskPlan[] = [];
    const coverage = executeStudioSelectionBorderDrawRequest(request({ canvasEdge: false }), (plan) => {
      plans.push(plan);
      return new Uint8ClampedArray(plan.width * plan.height).fill(255);
    });
    expect(plans[0]).toMatchObject({ width: 12, height: 10, invert: true, featherPx: 0 });
    // 여백까지 선택이 이어져 캔버스 가장자리에 그릴 테두리가 없다.
    expect([...coverage].every((value) => value === 0)).toBe(true);
    const edge = executeStudioSelectionBorderDrawRequest(request(), (plan) => new Uint8ClampedArray(plan.width * plan.height).fill(255));
    expect([...edge.subarray(0, 6)]).toEqual([255, 255, 255, 255, 255, 255]);
    const empty = executeStudioSelectionBorderDrawRequest(request({ selection: { subpaths: [], featherPx: 0, invert: false } }), () => {
      throw new Error("읽으면 안 된다");
    });
    expect(empty).toHaveLength(24);
  });

  it("잘못된 요청은 래스터를 잡기 전에 거절한다", () => {
    for (const invalid of [
      { widthPx: 0 }, { width: 0 }, { placement: "around" as never }, { flipX: 1 as never },
      { selection: null as never }, { selection: { subpaths: [], featherPx: -1, invert: false } },
    ]) {
      expect(() => assertStudioSelectionBorderDrawWorkerRequest(request(invalid))).toThrow(RangeError);
    }
    const coverage = new Uint8ClampedArray(4);
    expect(studioSelectionBorderDrawResponseTransfers({ type: "studio-selection-border-draw/success", version, coverage }))
      .toEqual([coverage.buffer]);
    expect(studioSelectionBorderDrawResponseTransfers({ type: "studio-selection-border-draw/ready", version })).toEqual([]);
  });
});

describe("선택 테두리 그리기 Worker 클라이언트", () => {
  it("준비 신호 뒤에 요청을 보내고 결과를 받으면 Worker 를 끝낸다", async () => {
    const worker = new FakeWorker();
    const pending = runStudioSelectionBorderDrawWorker(request(), { workerFactory: () => worker });
    expect(worker.posted).toEqual([]);
    worker.emit({ type: "studio-selection-border-draw/ready", version });
    expect(worker.posted).toEqual([{ type: "studio-selection-border-draw/run", version, request: request() }]);
    const coverage = new Uint8ClampedArray(24).fill(9);
    worker.emit({ type: "studio-selection-border-draw/success", version, coverage });
    await expect(pending).resolves.toBe(coverage);
    expect(worker.terminated).toBe(1);
  });

  it("실패·크기 어긋남·준비 전 결과·Worker 오류를 거절한다", async () => {
    const cases: ((worker: FakeWorker) => void)[] = [
      (worker) => {
        worker.emit({ type: "studio-selection-border-draw/ready", version });
        worker.emit({ type: "studio-selection-border-draw/failure", version, error: { name: "RangeError", message: "너무 커요" } });
      },
      (worker) => {
        worker.emit({ type: "studio-selection-border-draw/ready", version });
        worker.emit({ type: "studio-selection-border-draw/success", version, coverage: new Uint8ClampedArray(3) });
      },
      (worker) => worker.emit({ type: "studio-selection-border-draw/success", version, coverage: new Uint8ClampedArray(24) }),
      (worker) => worker.onerror?.({ message: "로드 실패" }),
    ];
    for (const drive of cases) {
      const worker = new FakeWorker();
      const pending = runStudioSelectionBorderDrawWorker(request(), { workerFactory: () => worker });
      drive(worker);
      await expect(pending).rejects.toThrow();
      expect(worker.terminated).toBe(1);
    }
    await expect(runStudioSelectionBorderDrawWorker(request(), { workerFactory: () => null })).rejects.toThrow("만들 수 없어요");
    await expect(runStudioSelectionBorderDrawWorker(request({ widthPx: 999 }), { workerFactory: () => new FakeWorker() }))
      .rejects.toThrow(RangeError);
  });

  it("취소하면 Worker 를 끝내고, 준비가 늦으면 시간 초과로 거절한다", async () => {
    const controller = new AbortController();
    const worker = new FakeWorker();
    const pending = runStudioSelectionBorderDrawWorker(request(), { signal: controller.signal, workerFactory: () => worker });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.terminated).toBe(1);
    await expect(runStudioSelectionBorderDrawWorker(request(), { signal: controller.signal, workerFactory: () => new FakeWorker() }))
      .rejects.toMatchObject({ name: "AbortError" });

    vi.useFakeTimers();
    const slow = new FakeWorker();
    const timed = runStudioSelectionBorderDrawWorker(request(), { workerFactory: () => slow });
    const assertion = expect(timed).rejects.toThrow("시간이 초과");
    await vi.advanceTimersByTimeAsync(3_000);
    await assertion;
    expect(slow.terminated).toBe(1);
  });
});
