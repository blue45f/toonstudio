import { describe, expect, it } from "vitest";

import "./register-route-chunk-preloaders";
import { resolveRouteChunkLoader } from "@/shared/lib/route-chunk-preload";

describe("route chunk preload mapping", () => {
  it.each([
    ["/create", true],
    ["/create/challenges", true],
    ["/create?lane=template", true],
    ["/studio/new", true],
    ["/studio/new?template=webtoon-standard", true],
    ["/studio/poser", true],
    ["/pricing", true],
    ["/community", true],
    ["/community/events", true],
    ["/discover", true],
    ["/explore", true],
    ["/search", true],
    ["/library", true],
    ["/ranking", true],
  ])("%s는 진입 청크 로더를 가진다", (href, expected) => {
    expect(resolveRouteChunkLoader(href) !== null).toBe(expected);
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
    expect(resolveRouteChunkLoader(href)).toBeNull();
  });

  it("진입마다 다른 로더를 돌려준다", () => {
    expect(resolveRouteChunkLoader("/create")).not.toBe(resolveRouteChunkLoader("/pricing"));
    expect(resolveRouteChunkLoader("/studio/new")).not.toBe(resolveRouteChunkLoader("/studio/poser"));
    expect(resolveRouteChunkLoader("/community/events")).toBe(resolveRouteChunkLoader("/community"));
  });
});
