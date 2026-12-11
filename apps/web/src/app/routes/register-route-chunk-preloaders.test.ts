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
