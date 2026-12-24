import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { expectStudioLateArt, waitForStudioLateArt } from "./studio-late-art";

const live = () => new AbortController().signal;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** 기다림이 끝났는지. 끝났으면 기다렸는지도 함께 돌려준다. */
async function look(waiting: Promise<boolean>): Promise<boolean | "기다리는 중"> {
  await vi.advanceTimersByTimeAsync(0);
  return Promise.race([waiting, Promise.resolve("기다리는 중" as const)]);
}

describe("늦게 오는 그림 기다리기", () => {
  it("받는 중인 것이 없으면 바로 뜬다", async () => {
    expectStudioLateArt("panel")();
    expect(await waitForStudioLateArt(new Set(["panel"]), 1000, live())).toBe(false);
  });

  it("뜨는 페이지에 그릴 것이 모두 올 때까지 기다린다. 다른 페이지의 그림은 기다리지 않는다", async () => {
    const [first, second, other] = [expectStudioLateArt("a"), expectStudioLateArt("b"), expectStudioLateArt("다른 페이지")];
    const waiting = waitForStudioLateArt(new Set(["a", "b"]), 1000, live());
    first();
    expect(await look(waiting)).toBe("기다리는 중");
    second();
    expect(await look(waiting)).toBe(true);
    expect(await waitForStudioLateArt(new Set(["a", "b"]), 1000, live())).toBe(false);
    other();
  });

  it("어느 요소의 것인지 적지 않은 것은 누구나 기다린다", async () => {
    const arrived = expectStudioLateArt();
    const waiting = waitForStudioLateArt(new Set(["a"]), 1000, live());
    expect(await look(waiting)).toBe("기다리는 중");
    arrived();
    arrived();
    expect(await look(waiting)).toBe(true);
  });

  it("끝내 오지 않으면 정한 시간까지만, 그만두라고 하면 바로 그친다", async () => {
    const arrived = expectStudioLateArt("a");
    const stop = new AbortController();
    const [timed, stopped] = [waitForStudioLateArt(new Set(["a"]), 1000, live()), waitForStudioLateArt(new Set(["a"]), 60_000, stop.signal)];
    await vi.advanceTimersByTimeAsync(999);
    expect(await look(timed)).toBe("기다리는 중");
    await vi.advanceTimersByTimeAsync(1);
    expect(await look(timed)).toBe(true);
    expect(await look(stopped)).toBe("기다리는 중");
    stop.abort();
    expect(await look(stopped)).toBe(true);
    arrived();
  });
});
