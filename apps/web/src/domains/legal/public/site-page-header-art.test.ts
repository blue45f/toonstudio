import { describe, expect, it } from "vitest";

import {
  SITE_PAGE_HEADER_ART,
  SITE_PAGE_HEADER_BANNER_PATHS,
  sitePageHeaderArtFor,
  sitePageHeaderArtPlacementFor,
  sitePageHeaderArtSource,
} from "./site-page-header-art";

describe("공용 헤더 아트 배정 맵", () => {
  it("생성형 일러스트를 머리 그림으로 배정하지 않는다(제목·설명만으로 머리를 그린다)", () => {
    expect(Object.keys(SITE_PAGE_HEADER_ART)).toEqual([]);
    for (const path of ["/status", "/sitemap", "/features", "/discover", "/library", "/news", "/compare", "/recommend", "/search", "/news/"]) {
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
