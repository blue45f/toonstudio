import { afterEach, describe, expect, it, vi } from "vitest";

import { scheduleIdleRouteChunkPreload } from "./register-route-chunk-preloaders";
import * as preloads from "@/shared/lib/route-chunk-preload";

describe("route chunk preload mapping", () => {
  it.each([
    ["/create", true],
    ["/create/challenges", true],
    ["/create?lane=template", true],
    ["/studio/new", true],
    ["/studio/new?template=webtoon-standard", true],
    ["/studio/poser", true],
    ["/studio/publish", true],
    ["/pricing", true],
    ["/community", true],
    ["/community/events", true],
    ["/discover", true],
    ["/explore", true],
    ["/search", true],
    ["/library", true],
    ["/ranking", true],
  ])("%s는 진입 청크 로더를 가진다", (href, expected) => {
    expect(preloads.resolveRouteChunkLoader(href) !== null).toBe(expected);
  });

  it.each([
    ["/create-foo"],
    ["/studio"],
    ["/studio/space"],
    ["/studio/bg3d"],
    ["/market"],
    ["/home"],
    ["https://example.com/create"],
    ["//create"],
    [""],
  ])("%s는 진입 청크 로더를 가지지 않는다", (href) => {
    expect(preloads.resolveRouteChunkLoader(href)).toBeNull();
  });

  it("진입마다 다른 로더를 돌려준다", () => {
    expect(preloads.resolveRouteChunkLoader("/create")).not.toBe(preloads.resolveRouteChunkLoader("/pricing"));
    expect(preloads.resolveRouteChunkLoader("/studio/new")).not.toBe(preloads.resolveRouteChunkLoader("/studio/poser"));
    expect(preloads.resolveRouteChunkLoader("/community/events")).toBe(preloads.resolveRouteChunkLoader("/community"));
  });
});

describe("idle publication preload", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(["/", "/discover/", "/search?q=ink", "/market", "/research", "/learn", "/integrations", "/u/artist"])(
    "%s에서는 사용자가 고르기 전까지 다른 제작 화면을 받지 않는다",
    (path) => {
      const idle = vi.fn();
      vi.stubGlobal("window", { location: new URL(path, "https://studio.example"), requestIdleCallback: idle });
      const preload = vi.spyOn(preloads, "preloadRouteChunkForHref").mockReturnValue(true);
      const cancel = scheduleIdleRouteChunkPreload();
      expect(idle).not.toHaveBeenCalled();
      expect(preload).not.toHaveBeenCalled();
      expect(preloads.resolveRouteChunkLoader("/create")).toBeTypeOf("function");
      cancel();
    },
  );

  it.each([
    "/studio/bg3d",
    "/studio/bg3d?view=pro#camera",
    "/studio/work/work-1/bg3d",
    "/studio/remix/source-1/bg3d",
  ])("%s에서 다른 제작 화면의 자동 유휴 프리로드를 예약하지 않는다", (path) => {
    const idle = vi.fn();
    vi.stubGlobal("window", { location: new URL(path, "https://studio.example"), requestIdleCallback: idle });
    const preload = vi.spyOn(preloads, "preloadRouteChunkForHref").mockReturnValue(true);
    const cancel = scheduleIdleRouteChunkPreload();
    expect(idle).not.toHaveBeenCalled();
    expect(preload).not.toHaveBeenCalled();
    // Registration remains available to explicit pointer/focus intent.
    expect(preloads.resolveRouteChunkLoader("/create")).toBeTypeOf("function");
    cancel();
  });

  it("예약 후 3D 편집기로 이동하면 다음 자동 요청을 보내지 않는다", () => {
    vi.useFakeTimers();
    const location = new URL("/create", "https://studio.example");
    vi.stubGlobal("window", { location });
    const preload = vi.spyOn(preloads, "preloadRouteChunkForHref").mockReturnValue(true);
    scheduleIdleRouteChunkPreload({ routes: ["/create", "/studio/easy-comic", "/studio/motion-webtoon"] });
    vi.advanceTimersByTime(120);
    location.pathname = "/studio/work/work-1/bg3d";
    vi.runAllTimers();
    expect(preload.mock.calls).toEqual([["/create"]]);
  });

  it("3D 경로의 유휴 큐를 중단한 뒤 다른 경로에서 새 큐를 시작할 수 있다", () => {
    vi.useFakeTimers();
    const location = new URL("/studio/bg3d", "https://studio.example");
    vi.stubGlobal("window", { location });
    const preload = vi.spyOn(preloads, "preloadRouteChunkForHref").mockReturnValue(true);
    scheduleIdleRouteChunkPreload({ routes: ["/create", "/story-lab"] });
    vi.runAllTimers();
    expect(preload).not.toHaveBeenCalled();
    location.pathname = "/create";
    scheduleIdleRouteChunkPreload({ routes: ["/create", "/story-lab"] });
    vi.runAllTimers();
    expect(preload.mock.calls).toEqual([["/create"], ["/story-lab"]]);
  });

  it("작품 목록으로 떠나면 새 작품 화면에서 예약한 다음 요청도 멈춘다", () => {
    vi.useFakeTimers();
    const location = new URL("/create", "https://studio.example");
    vi.stubGlobal("window", { location });
    const preload = vi.spyOn(preloads, "preloadRouteChunkForHref").mockReturnValue(true);
    scheduleIdleRouteChunkPreload({ routes: ["/story-lab", "/studio/publish"], stepDelayMs: 120 });
    vi.advanceTimersByTime(120);
    location.pathname = "/discover";
    vi.runAllTimers();
    expect(preload.mock.calls).toEqual([["/story-lab"]]);
  });

  it.each([
    ["/studio?id=work", ["/create", "/story-lab"]],
    ["/studio/work/work/canvas", ["/create", "/story-lab"]],
    ["/studio", ["/create", "/studio/publish", "/story-lab"]],
    ["/create", ["/create", "/studio/publish", "/story-lab"]],
  ] as const)("%s에서 원고 열기와 무관한 게시 일정 예열을 구분한다", (path, expected) => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { location: new URL(path, "https://studio.example") });
    const preload = vi.spyOn(preloads, "preloadRouteChunkForHref").mockReturnValue(true);
    scheduleIdleRouteChunkPreload({ routes: ["/create", "/studio/publish", "/story-lab"] });
    vi.runAllTimers();
    expect(preload.mock.calls.map(([href]) => href)).toEqual(expected);
  });
});
