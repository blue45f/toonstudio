import { describe, expect, it } from "vitest";

import {
  SITE_PAGE_HEADER_ART,
  SITE_PAGE_HEADER_BANNER_PATHS,
  sitePageHeaderArtFor,
  sitePageHeaderArtPlacementFor,
  sitePageHeaderArtSource,
  sitePageHeaderWorkflowFor,
} from "./site-page-header-art";

describe("공용 헤더 아트 배정 맵", () => {
  it("발견과 비교의 목적 그림을 배정하고 실제 상태·검색 결과는 장식으로 대신하지 않는다", () => {
    expect(Object.keys(SITE_PAGE_HEADER_ART)).toHaveLength(6);
    expect(sitePageHeaderArtFor("/news/")).toBe("workflow:learn");
    expect(sitePageHeaderWorkflowFor(sitePageHeaderArtFor("/compare"))).toBe("review");
    expect(sitePageHeaderWorkflowFor("workflow:missing")).toBeUndefined();
    expect(sitePageHeaderWorkflowFor("hero")).toBeUndefined();
    for (const path of ["/status", "/sitemap", "/search", "/title/example", "/admin"]) {
      expect(sitePageHeaderArtFor(path)).toBeUndefined();
    }
  });

  it("배너 배치도 켜지 않아 모든 경로가 기본(측면) 배치로 남는다", () => {
    expect(SITE_PAGE_HEADER_BANNER_PATHS.size).toBe(0);
    for (const path of ["/discover", "/library", "/news/", "/status", "/help"]) {
      expect(sitePageHeaderArtPlacementFor(path)).toBe("aside");
    }
  });

  it("페이지가 직접 넘긴 아트 키는 같은 풀 경로 규칙을 쓴다", () => {
    expect(sitePageHeaderArtSource("hero")).toBe("/brand/illustrated-20260928/hero.webp");
  });
});
