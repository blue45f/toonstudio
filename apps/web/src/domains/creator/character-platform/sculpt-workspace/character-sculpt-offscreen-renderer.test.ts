import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CHARACTER_SHAPER_OFFSCREEN_CANCELLED,
  CharacterShaperThumbnailCache,
  acquireCharacterShaperOffscreenRenderer,
  enqueueCharacterShaperOffscreenJob,
  resetCharacterShaperOffscreenRenderer,
} from "./character-sculpt-offscreen-renderer";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

afterEach(() => {
  resetCharacterShaperOffscreenRenderer();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("카드 썸네일 공유 오프스크린 큐(A-07 · G11)", () => {
  it("요청을 한 줄로 세워 차례로, 한 번에 하나씩 실행한다", async () => {
    const log: string[] = [];
    let running = 0;
    let overlap = 0;
    const gates = [deferred<void>(), deferred<void>(), deferred<void>()];
    const jobs = gates.map((gate, index) => enqueueCharacterShaperOffscreenJob(async () => {
      running += 1;
      overlap = Math.max(overlap, running);
      log.push(`start:${index}`);
      await gate.promise;
      log.push(`end:${index}`);
      running -= 1;
      return index;
    }, { idle: index === 1 }));
    // 뒤 작업을 먼저 풀어도 앞 작업이 끝나기 전에는 시작하지 않는다.
    gates[2].resolve();
    gates[1].resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(log).toEqual(["start:0"]);
    gates[0].resolve();
    await expect(Promise.all(jobs)).resolves.toEqual([0, 1, 2]);
    expect(log).toEqual(["start:0", "end:0", "start:1", "end:1", "start:2", "end:2"]);
    expect(overlap).toBe(1);
  });

  it("시작 전에 취소된 요청은 그리지 않고 건너뛰며, 오류가 나도 큐는 이어진다", async () => {
    const ran: number[] = [];
    const blocker = deferred<void>();
    const first = enqueueCharacterShaperOffscreenJob(async () => {
      await blocker.promise;
      ran.push(0);
      throw new Error("렌더 실패");
    });
    const controller = new AbortController();
    const cancelled = enqueueCharacterShaperOffscreenJob(() => {
      ran.push(1);
      return 1;
    }, { signal: controller.signal });
    const last = enqueueCharacterShaperOffscreenJob(() => {
      ran.push(2);
      return 2;
    });
    controller.abort();
    blocker.resolve();
    await expect(first).rejects.toThrow("렌더 실패");
    await expect(cancelled).resolves.toBe(CHARACTER_SHAPER_OFFSCREEN_CANCELLED);
    await expect(last).resolves.toBe(2);
    expect(ran).toEqual([0, 2]);
  });

  it("캐시는 LRU 로 밀어내고 밀려난 객체 URL 을 해제한다", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const cache = new CharacterShaperThumbnailCache(2);
    cache.set("a", Promise.resolve("blob:a"));
    cache.set("b", Promise.resolve("blob:b"));
    // a 를 읽어 가장 최근으로 올리면 다음에 밀려나는 것은 b 다.
    expect(cache.get("a")).toBeDefined();
    cache.set("c", Promise.resolve("blob:c"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cache.get("b")).toBeUndefined();
    expect(cache.size).toBe(2);
    expect(revoke).toHaveBeenCalledWith("blob:b");
    cache.delete("a");
    cache.clear();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(revoke.mock.calls.map(([url]) => url).sort()).toEqual(["blob:a", "blob:b", "blob:c"]);
    expect(cache.size).toBe(0);
  });

  it("브라우저가 WebGL2 생성을 거부하면 다른 카드도 도해로 바꾸고 같은 시도를 반복하지 않는다", () => {
    const getContext = vi.fn(() => null);
    const createElement = vi.fn(() => ({ getContext }));
    const error = vi.spyOn(console, "error");
    vi.stubGlobal("document", { createElement });
    const size = { width: 240, height: 300 };
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBeNull();
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBeNull();
    expect(createElement).toHaveBeenCalledOnce();
    expect(getContext).toHaveBeenCalledExactlyOnceWith("webgl2", expect.objectContaining({ alpha: true, antialias: true }));
    expect(error).not.toHaveBeenCalled();
    resetCharacterShaperOffscreenRenderer();
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBeNull();
    expect(getContext).toHaveBeenCalledTimes(2);
  });

  it("WebGL 이 없는 환경(문서 없음)에서는 렌더러 없이 null 을 돌려준다", () => {
    expect(acquireCharacterShaperOffscreenRenderer({ width: 240, height: 300 })).toBeNull();
  });
});
