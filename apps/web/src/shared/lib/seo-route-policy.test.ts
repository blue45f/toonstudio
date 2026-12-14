import { describe, expect, it } from "vitest";

import {
  INDEX_ROBOTS,
  NOINDEX_FOLLOW_ROBOTS,
  NOINDEX_PRIVATE_ROBOTS,
  resolveSeoRoutePolicy,
} from "./seo-route-policy";

describe("resolveSeoRoutePolicy", () => {
  it("indexes explicit public content and detail routes", () => {
    expect(resolveSeoRoutePolicy("/title/sample-work")).toEqual({
      canonicalPath: "/title/sample-work",
      robots: INDEX_ROBOTS,
      indexable: true,
    });
    expect(resolveSeoRoutePolicy("/author/sample-author").indexable).toBe(true);
    expect(resolveSeoRoutePolicy("/u/user-1").indexable).toBe(true);
    expect(resolveSeoRoutePolicy("/community/post/post-1").indexable).toBe(true);
    expect(resolveSeoRoutePolicy("/pricing")).toEqual({
      canonicalPath: "/pricing",
      robots: INDEX_ROBOTS,
      indexable: true,
    });
    expect(resolveSeoRoutePolicy("/showcase/work/work-1")).toEqual({
      canonicalPath: "/create/work-1",
      robots: INDEX_ROBOTS,
      indexable: true,
    });
  });

  it.each(["mb-C000079357", "mb-C000079359", "rd-505107661"])("판본별 %s 상세만 같은 대표 주소를 사용한다", (slug) => {
    expect(resolveSeoRoutePolicy(`/title/${slug}/?ref=catalog`)).toEqual({
      canonicalPath: "/title/rd-505107661", robots: INDEX_ROBOTS, indexable: true,
    });
    const episode = `/title/${slug}/read/3`;
    expect(resolveSeoRoutePolicy(episode).canonicalPath).toBe(episode);
    expect(resolveSeoRoutePolicy(`/title/${slug}0`).canonicalPath).toBe(`/title/${slug}0`);
  });

  it("canonicalizes historical aliases before deciding indexability", () => {
    expect(resolveSeoRoutePolicy("/shaper")).toEqual({
      canonicalPath: "/studio/assets/characters/new",
      robots: NOINDEX_PRIVATE_ROBOTS,
      indexable: false,
    });
  });

  it.each(["/collaborate/positions", "/collaborate/gallery"])(
    "공개 협업 목록 %s의 색인 정책을 상세 글과 독립적으로 유지한다",
    (pathname) => {
      expect(resolveSeoRoutePolicy(pathname)).toEqual({
        canonicalPath: pathname,
        robots: INDEX_ROBOTS,
        indexable: true,
      });
    },
  );

  it("협업 작업공간을 공개 글로 색인하지 않는다", () => {
    expect(resolveSeoRoutePolicy("/collaborate/workspace").indexable).toBe(false);
  });

  it("treats the /create start sheet as its own canonical app surface", () => {
    expect(resolveSeoRoutePolicy("/create")).toEqual({
      canonicalPath: "/create",
      robots: NOINDEX_FOLLOW_ROBOTS,
      indexable: false,
    });
    // 갤러리로 일원화된 하위 경로는 여전히 쇼케이스가 정본이다.
    expect(resolveSeoRoutePolicy("/create/challenges")).toEqual({
      canonicalPath: "/showcase/challenges",
      robots: INDEX_ROBOTS,
      indexable: true,
    });
  });

  it("keeps search and comparison utilities crawlable but out of the index", () => {
    for (const pathname of ["/search", "/compare", "/random", "/market/compare"]) {
      expect(resolveSeoRoutePolicy(pathname)).toMatchObject({
        robots: NOINDEX_FOLLOW_ROBOTS,
        indexable: false,
      });
    }
  });

  it("blocks account, admin and editing workspaces from indexing", () => {
    for (const pathname of [
      "/admin/users",
      "/auth/verify",
      "/studio/p/project-1",
      "/production/projects/project-1",
      "/library",
      "/market/checkout/resource-1",
    ]) {
      expect(resolveSeoRoutePolicy(pathname)).toMatchObject({
        robots: NOINDEX_PRIVATE_ROBOTS,
        indexable: false,
      });
    }
  });

  it("fails closed for routes that have not been classified", () => {
    expect(resolveSeoRoutePolicy("/future-unclassified-page")).toEqual({
      canonicalPath: "/future-unclassified-page",
      robots: NOINDEX_FOLLOW_ROBOTS,
      indexable: false,
    });
  });
});
