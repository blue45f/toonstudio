import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { resolveSeoRoutePolicy } from "../apps/web/src/shared/lib/seo-route-policy";
import {
  getCatalogState,
  replaceCatalogData,
  TITLES,
} from "../apps/web/src/shared/lib/server/catalog-store";

import { runStaticCatalogBuild, selectSitemapTitleSlugs } from "./build-static-catalog";

import type { Title } from "../apps/web/src/shared/lib/types";

const ORIGIN = "https://www.toonstudio.cloud";
const ELIGIBLE_SLUG = "한글 100% & 이야기";
const AUTHOR_NAME = "김 & 별";
const COVER_URL = "/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Ffixture.jpg";

function sampleTitle(overrides: Partial<Title> = {}): Title {
  return {
    id: "eligible-work",
    slug: ELIGIBLE_SLUG,
    title: "사이트맵 회귀 검증용 작품",
    author: AUTHOR_NAME,
    artist: "펜·바다",
    type: "webtoon",
    status: "ongoing",
    ageRating: "all",
    genres: ["판타지"],
    tags: ["액션"],
    synopsis: "네트워크 없이 생성하는 테스트용 작품입니다.",
    cover: ["#112233", "#445566"],
    coverImage: COVER_URL,
    releaseYear: 2026,
    updateDays: ["월"],
    featured: true,
    availability: [{ platformId: "naver-webtoon", pricing: "free" }],
    stats: {
      views: 120_000,
      likes: 4_500,
      bookmarks: 2_100,
      ratingAvg: 4.8,
      ratingCount: 320,
      ratingDist: [0, 0, 0, 64, 256],
      rankDelta: 0,
      trendingScore: 70,
      completionRate: 80,
      bingeIndex: 75,
    },
    ...overrides,
  };
}

function locations(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/gu)].map((match) => match[1]
    .replace(/&quot;/gu, '"')
    .replace(/&gt;/gu, ">")
    .replace(/&lt;/gu, "<")
    .replace(/&amp;/gu, "&"));
}

describe("실제 생성한 공개 사이트맵의 색인 계약", () => {
  let directory: string;
  let publicDir: string;
  let sitemapFiles: Map<string, string[]>;
  const previousTitles = [...TITLES];
  const previousCatalogState = getCatalogState();

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "toonstudio-catalog-sitemap-"));
    publicDir = path.join(directory, "public");
    const srcGz = path.join(directory, "catalog.json.gz");
    const eligible = sampleTitle();
    // 두 slug는 실제 보고의 참조 페이지이며 나머지 메타데이터는 격리된 테스트 자료다.
    const titles = [
      eligible,
      sampleTitle({ id: "mb-C000079357", slug: "mb-C000079357" }),
      sampleTitle({ id: "mb-C000079359", slug: "mb-C000079359" }),
      sampleTitle({ id: "rd-505107661", slug: "rd-505107661" }),
      sampleTitle({ id: "adult-a", slug: "nw-846883", ageRating: "19" }),
      sampleTitle({ id: "adult-b", slug: "nw-822640", ageRating: "19" }),
      sampleTitle({
        id: "unrated-work",
        slug: "no-ratings",
        stats: { ...eligible.stats, ratingCount: 0 },
      }),
      sampleTitle({ id: "unknown-author", slug: "plain-work", author: "미상", artist: undefined }),
    ];
    writeFileSync(srcGz, gzipSync(JSON.stringify({ titles })));
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("사이트맵 회귀 테스트에서는 네트워크를 요청하지 않습니다."),
    );
    try {
      await runStaticCatalogBuild({
        srcGz,
        publicDir,
        relatedFile: path.join(directory, "missing-related-info.json"),
        cacheFile: path.join(directory, "cache.json"),
        kstDate: "2026-12-07",
        force: true,
        log: () => {},
        writeNewsImpl: async ({ outFile }) => {
          mkdirSync(path.dirname(outFile), { recursive: true });
          writeFileSync(outFile, JSON.stringify({ items: [] }));
        },
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }

    const index = readFileSync(path.join(publicDir, "sitemap.xml"), "utf8");
    sitemapFiles = new Map(locations(index).map((location) => {
      const url = new URL(location);
      const file = path.join(publicDir, url.pathname.slice(1));
      expect(url.origin).toBe(ORIGIN);
      expect(existsSync(file)).toBe(true);
      const xml = readFileSync(file, "utf8");
      expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      return [url.pathname, locations(xml)];
    }));
  });

  afterAll(() => {
    replaceCatalogData(previousTitles, previousCatalogState);
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  it("인덱스는 존재하는 페이지·작품·작가 XML을 참조하고 각 파일은 중복 없는 절대 URL을 가진다", () => {
    expect([...sitemapFiles.keys()]).toEqual([
      "/sitemaps/pages-1.xml",
      "/sitemaps/titles-1.xml",
      "/sitemaps/authors-1.xml",
    ]);
    for (const urls of sitemapFiles.values()) {
      expect(urls.length).toBeGreaterThan(0);
      expect(urls.length).toBeLessThanOrEqual(45_000);
      expect(new Set(urls).size).toBe(urls.length);
      for (const location of urls) {
        const url = new URL(location);
        expect(url.origin).toBe(ORIGIN);
        expect(url.search).toBe("");
        expect(url.hash).toBe("");
      }
    }
  });

  it("대표작이 순위 밖이어도 한 자리만 쓰고 제외된 대표작은 되살리지 않는다", () => {
    const ranked = ["mb-C000079359", "mb-C000079357", "other", "rd-505107661"].map((slug) => ({ slug }));
    expect(selectSitemapTitleSlugs(ranked, 2)).toEqual(["rd-505107661", "other"]);
    expect(selectSitemapTitleSlugs(ranked.slice(0, 3), 2)).toEqual(["other"]);
  });

  it("성인 작품과 평점 없는 작품을 제외하고 공개 작품 slug를 한 번만 인코딩한다", () => {
    const titleUrls = sitemapFiles.get("/sitemaps/titles-1.xml");
    expect(titleUrls).toEqual([
      `${ORIGIN}/title/${encodeURIComponent(ELIGIBLE_SLUG)}`,
      `${ORIGIN}/title/rd-505107661`,
      `${ORIGIN}/title/plain-work`,
    ]);
    for (const excluded of ["nw-846883", "nw-822640", "no-ratings"]) {
      expect(titleUrls).not.toContain(`${ORIGIN}/title/${excluded}`);
    }
    expect(titleUrls).not.toContain(`${ORIGIN}/title/${encodeURIComponent(encodeURIComponent(ELIGIBLE_SLUG))}`);
  });

  it("작가 이름을 안전하게 인코딩하고 미상 작가를 제외하며 SEO canonical 정책과 일치한다", () => {
    const authorUrls = sitemapFiles.get("/sitemaps/authors-1.xml");
    expect(authorUrls).toEqual([
      `${ORIGIN}/author/${encodeURIComponent(AUTHOR_NAME)}`,
      `${ORIGIN}/author/${encodeURIComponent("펜·바다")}`,
    ]);
    expect(authorUrls).not.toContain(`${ORIGIN}/author/${encodeURIComponent("미상")}`);
    for (const location of authorUrls ?? []) {
      const { pathname } = new URL(location);
      expect(resolveSeoRoutePolicy(pathname)).toMatchObject({ canonicalPath: pathname, indexable: true });
    }
  });

  it("모든 공개 페이지는 색인 가능한 canonical이고 이미지 API·유틸리티·앱·별칭 URL은 내보내지 않는다", () => {
    const pageUrls = sitemapFiles.get("/sitemaps/pages-1.xml");
    expect(pageUrls).toContain(`${ORIGIN}/`);
    for (const location of pageUrls ?? []) {
      const { pathname } = new URL(location);
      expect(resolveSeoRoutePolicy(pathname)).toMatchObject({ canonicalPath: pathname, indexable: true });
    }
    for (const location of [...sitemapFiles.values()].flat()) {
      const { pathname } = new URL(location);
      expect(pathname).not.toMatch(
        /^\/(?:api|search|compare|random|studio|create|auth|admin|account|me|my|settings|new|more|tour|principles|story|canvas|shaper)(?:\/|$)/u,
      );
      expect(location).not.toContain("/api/cover");
      expect(location).not.toContain("fixture.jpg");
    }
  });
});
