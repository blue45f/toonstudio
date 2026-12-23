import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { acquireRetouchLiveWorker } from "./retouch-live-worker-client";

class StubWorker {
  static made: StubWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminate = vi.fn();
  postMessage = vi.fn();
  constructor() { StubWorker.made.push(this); }
}

beforeEach(() => {
  vi.useFakeTimers();
  StubWorker.made = [];
  vi.stubGlobal("Worker", StubWorker);
  vi.stubGlobal("OffscreenCanvas", class {});
  vi.stubGlobal("createImageBitmap", () => undefined);
});
afterEach(() => {
  vi.runAllTimers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("픽셀 획 Worker 빌리기", () => {
  it("그림을 바꿔 열어도 같은 Worker 를 이어 쓰고, 앞에서 빌린 쪽은 더는 답을 받지 않는다", () => {
    const first = acquireRetouchLiveWorker()!, heard = vi.fn();
    first.onmessage = heard;
    first.release();
    const second = acquireRetouchLiveWorker()!, now = vi.fn();
    second.onmessage = now;
    expect(StubWorker.made).toHaveLength(1);
    StubWorker.made[0]!.onmessage!({ data: { type: "failure", message: "" } } as MessageEvent);
    expect([heard.mock.calls.length, now.mock.calls.length]).toEqual([0, 1]);
    second.release();
  });

  it("다 쓰고 45초가 지나면 그림이 차지한 메모리까지 놓아준다", () => {
    acquireRetouchLiveWorker()!.release();
    vi.advanceTimersByTime(44_000);
    expect(StubWorker.made[0]!.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    expect(StubWorker.made[0]!.terminate).toHaveBeenCalledOnce();
    acquireRetouchLiveWorker()!.release();
    expect(StubWorker.made).toHaveLength(2);
  });

  it("오류가 난 Worker 는 버리고 다음에는 새로 만든다", () => {
    const first = acquireRetouchLiveWorker()!, failed = vi.fn();
    first.onerror = failed;
    StubWorker.made[0]!.onerror!({ message: "불러오지 못함" } as ErrorEvent);
    expect(failed).toHaveBeenCalledOnce();
    expect(StubWorker.made[0]!.terminate).toHaveBeenCalledOnce();
    acquireRetouchLiveWorker()!.release();
    expect(StubWorker.made).toHaveLength(2);
  });

  it("필요한 기능이 없는 브라우저에서는 빌려주지 않는다", () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    expect(acquireRetouchLiveWorker()).toBeNull();
    expect(StubWorker.made).toHaveLength(0);
  });
});
