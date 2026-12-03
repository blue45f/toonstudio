import { describe, expect, it } from "vitest";

import { derivePlazaLiveness, isPlazaSlowLoad, LIVE_WINDOW_MS, POLLING_WINDOW_MS, SLOW_LOAD_MS } from "./plaza-liveness";
import type { PlazaResource } from "./plaza-resource";

const NOW = 1_000_000;
const ready = (okAt: number): PlazaResource<unknown> => ({ kind: "ready", data: [1], okAt });
const empty = (okAt: number): PlazaResource<unknown> => ({ kind: "empty", okAt });
const loading = (sinceMs: number, retrying = false): PlazaResource<unknown> => ({ kind: "loading", sinceMs, retrying });
const failed: PlazaResource<unknown> = { kind: "error", error: "server", atMs: NOW };

function live(stream: "connected" | "reconnecting" | "offline", people: PlazaResource<unknown>, posts: PlazaResource<unknown>, online = true) {
  return derivePlazaLiveness({ streamStatus: stream, online, people, posts, now: NOW });
}

describe("plaza-liveness", () => {
  it("live: 스트림 연결 + 두 목록 모두 90초 안", () => {
    expect(live("connected", ready(NOW - LIVE_WINDOW_MS), empty(NOW))).toBe("live");
    expect(live("connected", ready(NOW - LIVE_WINDOW_MS - 1), empty(NOW))).toBe("stale");
  });

  it("polling: 스트림이 끊겼고 70초 안, 넘으면 stale", () => {
    expect(live("reconnecting", ready(NOW - POLLING_WINDOW_MS), ready(NOW))).toBe("polling");
    expect(live("offline", ready(NOW - POLLING_WINDOW_MS - 1), ready(NOW))).toBe("stale");
  });

  it("스트림이 붙어 있어도 한쪽 목록이 서버에서 온 적 없으면 live가 아니다", () => {
    expect(live("connected", ready(NOW), loading(NOW))).toBe("loading");
  });

  it("offline이 가장 먼저다", () => {
    expect(live("connected", ready(NOW), ready(NOW), false)).toBe("offline");
    expect(live("connected", failed, failed, false)).toBe("offline");
  });

  it("down: 성공한 적 없고 두 쪽 다 실패(또는 실패 뒤 재시도 중)", () => {
    expect(live("connected", failed, failed)).toBe("down");
    expect(live("connected", failed, loading(NOW, true))).toBe("down");
    expect(live("connected", failed, loading(NOW))).toBe("loading");
    expect(live("connected", { kind: "error", error: "server", atMs: NOW, prev: [], prevOkAt: NOW }, ready(NOW))).toBe("live");
  });

  it("오래 걸림은 첫 불러오기가 5초를 넘겼을 때만", () => {
    const first = loading(NOW - SLOW_LOAD_MS);
    expect(isPlazaSlowLoad("loading", [first], NOW)).toBe(true);
    expect(isPlazaSlowLoad("loading", [loading(NOW - SLOW_LOAD_MS + 1)], NOW)).toBe(false);
    expect(isPlazaSlowLoad("loading", [loading(NOW - SLOW_LOAD_MS, true)], NOW)).toBe(false);
    expect(isPlazaSlowLoad("live", [first], NOW)).toBe(false);
  });
});
