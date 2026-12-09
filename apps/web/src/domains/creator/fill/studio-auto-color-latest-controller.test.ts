import { describe, expect, it, vi } from "vitest";

import { StudioAutoColorLatestController, type StudioAutoColorLatestState } from "./studio-auto-color-latest-controller";

function deferred<T>() {
  let resolveValue: ((value: T) => void) | undefined;
  const promise = new Promise<T>(resolve => { resolveValue = resolve; });
  return { promise, resolve(value: T) {
    if (!resolveValue) throw new Error("대기 작업이 준비되지 않았어요.");
    resolveValue(value);
  } };
}

describe("자동 밑색의 최신 완료 입력 실행", () => {
  it("기본 자동 꺼짐을 지키고 실행 중 변경은 직렬로 최신 한 건만 적용한다", async () => {
    const first = deferred<string>(), last = deferred<string>();
    const signals: AbortSignal[] = [], states: StudioAutoColorLatestState[] = [];
    const prepare = vi.fn((input: string, signal: AbortSignal) => {
      signals.push(signal);
      return input === "first" ? first.promise : last.promise;
    });
    const accept = vi.fn(() => true), onError = vi.fn();
    const controller = new StudioAutoColorLatestController({ prepare, accept, onError, onState: state => states.push(state) });
    expect(controller.submit("first", "1", true)).toBe(false);
    controller.setAutomatic(true);
    expect(controller.submit("first", "1", true)).toBe(true);
    expect(controller.submit("obsolete", "2", true)).toBe(true);
    expect(controller.submit("latest", "3", true)).toBe(true);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(signals[0]?.aborted).toBe(true);
    expect(states.some(state => state.running && state.queued)).toBe(true);
    first.resolve("old pixels");
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
    expect(prepare.mock.calls.map(call => call[0])).toEqual(["first", "latest"]);
    expect(accept).not.toHaveBeenCalled();
    last.resolve("latest pixels");
    await controller.whenIdle();
    expect(accept).toHaveBeenCalledExactlyOnceWith("latest pixels", "latest", true);
    expect(controller.submit("latest", "3", true)).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    controller.dispose();
  });

  it("자동 끄기와 문서 폐기는 늦은 완료와 보류 요청을 적용하지 않는다", async () => {
    const first = deferred<number>();
    const accept = vi.fn(() => true), onError = vi.fn();
    const prepare = vi.fn((_input: number, _signal: AbortSignal) => first.promise);
    const controller = new StudioAutoColorLatestController({ prepare, accept, onError, onState: vi.fn() });
    controller.setAutomatic(true);
    controller.submit(1, "1", true);
    controller.submit(2, "2", true);
    controller.cancel();
    first.resolve(1);
    await controller.whenIdle();
    expect(prepare).toHaveBeenCalledOnce();
    expect(accept).not.toHaveBeenCalled();
    expect(controller.submit(3, "3", true)).toBe(false);
    controller.setAutomatic(true);
    controller.submit(4, "4", true);
    controller.dispose();
    await controller.whenIdle();
    expect(accept).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("획 미리보기는 진행 작업을 무효화하지만 새 완료 입력을 기다리는 자동 설정은 유지한다", async () => {
    const old = deferred<string>();
    let current = "old";
    const accept = vi.fn(() => true);
    const states: StudioAutoColorLatestState[] = [];
    const prepare = vi.fn((value: string, _signal: AbortSignal) => value === "old" ? old.promise : Promise.resolve(value));
    const controller = new StudioAutoColorLatestController({
      prepare, accept, isCurrent: input => input === current, onError: vi.fn(), onState: state => states.push(state),
    });
    controller.setAutomatic(true);
    controller.submit("old", "1", true);
    current = "preview";
    controller.invalidate();
    old.resolve("old");
    await controller.whenIdle();
    expect(accept).not.toHaveBeenCalled();
    expect(states.at(-1)?.automatic).toBe(true);
    current = "completed";
    controller.submit("completed", "2", true);
    await controller.whenIdle();
    expect(accept).toHaveBeenCalledExactlyOnceWith("completed", "completed", true);
    controller.dispose();
  });

  it("소유권 거절은 자동을 중단하고 동기 입력 변경도 오래된 성공·오류를 버린다", async () => {
    const pending = deferred<string>();
    let current = true;
    const accept = vi.fn(() => false), onError = vi.fn();
    const prepare = vi.fn((_value: string, _signal: AbortSignal) => pending.promise);
    const states: StudioAutoColorLatestState[] = [];
    const controller = new StudioAutoColorLatestController({
      prepare, accept, isCurrent: () => current, onError, onState: state => states.push(state),
    });
    controller.setAutomatic(true);
    controller.submit("old", "1", true);
    current = false;
    pending.resolve("pixels");
    await controller.whenIdle();
    expect(accept).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    current = true;
    controller.submit("new", "2", true);
    await controller.whenIdle();
    expect(accept).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    expect(states.at(-1)?.automatic).toBe(false);
    expect(controller.submit("again", "3", true)).toBe(false);
    controller.dispose();
  });
});
