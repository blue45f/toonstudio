import { describe, expect, it, vi } from "vitest";

import { createReleasedStrokeQueue } from "./released-stroke-queue";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("뗀 획을 차례대로 저장하는 줄", () => {
  it("앞 획이 저장된 뒤에 다음 획을 시작하고, 하나도 버리지 않는다", async () => {
    const queue = createReleasedStrokeQueue();
    const first = deferred(), order: string[] = [];
    const a = queue.add("혼색", async () => { order.push("1 시작"); await first.promise; order.push("1 끝"); });
    const b = queue.add("혼색", async () => { order.push("2"); });
    const c = queue.add("문지르기", async () => { order.push("3"); });
    await Promise.resolve();
    expect([order, queue.size()]).toEqual([["1 시작"], 3]);
    first.resolve();
    await Promise.all([a, b, c]);
    expect([order, queue.size()]).toEqual([["1 시작", "1 끝", "2", "3"], 0]);
  });

  it("앞 획이 실패해도 다음 획은 저장한다", async () => {
    const queue = createReleasedStrokeQueue();
    const failed = queue.add("혼색", async () => { throw new Error("저장 실패"); });
    const next = vi.fn(async () => undefined);
    const saved = queue.add("혼색", next);
    await expect(failed).rejects.toThrow("저장 실패");
    await saved;
    expect(next).toHaveBeenCalledOnce();
  });

  it("되돌리기는 가장 늦게 뗀 획만 취소한다: 기다리던 획은 시작하지 않고, 저장하던 획은 신호로 멈춘다", async () => {
    const queue = createReleasedStrokeQueue();
    const first = deferred(), waiting = vi.fn(async () => undefined);
    let signal!: AbortSignal;
    const a = queue.add("혼색", async (given) => { signal = given; await first.promise; });
    const b = queue.add("혼색", waiting);
    await Promise.resolve();

    expect(queue.cancelLatest()).toBe(true);
    expect([signal.aborted, queue.size()]).toEqual([false, 1]);
    expect(queue.cancelLatest()).toBe(true);
    expect([signal.aborted, queue.size()]).toEqual([true, 0]);
    expect(queue.cancelLatest()).toBe(false);
    first.resolve();
    await Promise.all([a, b]);
    expect(waiting).not.toHaveBeenCalled();
  });

  // 문서에 들어간 획을 취소했다고 하면 되돌리기 한 번이 사라진다. 그 획은 문서의 실행 취소가 되돌린다.
  it("이미 문서에 들어간 획은 취소하지 않는다. 다음 획은 그래도 화면이 다시 그려진 뒤에 시작한다", async () => {
    const queue = createReleasedStrokeQueue();
    const redrawn = deferred(), next = vi.fn(async () => undefined);
    let signal!: AbortSignal;
    const a = queue.add("혼색", async (given, entered) => { signal = given; entered(); await redrawn.promise; });
    await Promise.resolve();
    expect([queue.size(), queue.cancelLatest(), signal.aborted]).toEqual([0, false, false]);

    const b = queue.add("혼색", next);
    await Promise.resolve();
    expect([queue.size(), next.mock.calls.length]).toEqual([1, 0]);
    redrawn.resolve();
    await Promise.all([a, b]);
    expect(next).toHaveBeenCalledOnce();
  });

  it("취소하는 순간 바로 알린다: 앞 획의 저장을 기다리지 않는다", async () => {
    const queue = createReleasedStrokeQueue();
    const first = deferred(), cancelled = vi.fn();
    const a = queue.add("혼색", async () => { await first.promise; });
    const b = queue.add("혼색", async () => undefined, cancelled);
    expect(cancelled).not.toHaveBeenCalled();
    queue.cancelLatest();
    expect(cancelled).toHaveBeenCalledOnce();
    first.resolve();
    await Promise.all([a, b]);
    expect(cancelled).toHaveBeenCalledOnce();
  });

  it("취소된 획이 아직 끝나지 않았어도, 새 획은 그것이 멈춘 뒤에 시작한다", async () => {
    const queue = createReleasedStrokeQueue();
    const first = deferred(), order: string[] = [];
    const a = queue.add("혼색", async () => { await first.promise; order.push("멈춤"); });
    await Promise.resolve();
    queue.cancelLatest();
    const b = queue.add("혼색", async () => { order.push("새 획"); });
    first.resolve();
    await Promise.all([a, b]);
    expect(order).toEqual(["멈춤", "새 획"]);
  });

  it("도구마다 저장 중인지 알려 준다: 그 도구의 획이 남아 있는 동안만 켜진다", async () => {
    const changes: [string, boolean][] = [];
    const queue = createReleasedStrokeQueue({ onSavingChange: (tool, saving) => changes.push([tool, saving]) });
    await Promise.all([
      queue.add("혼색", async () => undefined),
      queue.add("혼색", async () => undefined),
      queue.add("문지르기", async () => undefined),
    ]);
    expect(changes).toEqual([["혼색", true], ["문지르기", true], ["혼색", false], ["문지르기", false]]);
  });

  it("편집기를 닫으면 남은 획을 모두 멈춘다", async () => {
    const queue = createReleasedStrokeQueue();
    const first = deferred(), never = vi.fn(async () => undefined);
    let signal!: AbortSignal;
    const a = queue.add("혼색", async (given) => { signal = given; await first.promise; });
    const b = queue.add("혼색", never);
    await Promise.resolve();
    queue.cancelAll();
    first.resolve();
    await Promise.all([a, b]);
    expect([signal.aborted, queue.size(), never.mock.calls.length]).toEqual([true, 0, 0]);
  });
});
