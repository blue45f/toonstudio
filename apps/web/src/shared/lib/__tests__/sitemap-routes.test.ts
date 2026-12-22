import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const script = readFileSync(join(process.cwd(), "scripts/build-static-catalog.ts"), "utf8");
const staticRoutes = script.match(/const STATIC_ROUTES = \[([\s\S]*?)\];/)?.[1] ?? "";

// canonical 공개 표면이 사이트맵 색인에서 다시 빠지거나 utility URL이 섞이는 회귀를 막는다.
describe("sitemap static routes", () => {

  it("keeps the Remotion brand film in the sitemap static routes", () => {
    expect(staticRoutes).toContain('"/brand-film"');
  });

  it("keeps the canonical creator showcase in the sitemap static routes", () => {
    expect(staticRoutes).toContain('"/showcase"');
    expect(staticRoutes).not.toContain('"/create"');
  });

  it("keeps indexable discovery routes and excludes search utilities", () => {
    for (const route of ['"/"', '"/ranking"', '"/explore"', '"/calendar"']) {
      expect(staticRoutes).toContain(route);
    }
    for (const route of ['"/search"', '"/compare"', '"/random"', '"/shaper"']) {
      expect(staticRoutes).not.toContain(route);
    }
  });

  it("keeps the creator market landing and discovery routes indexable", () => {
    expect(staticRoutes).toContain('"/market"');
    expect(staticRoutes).toContain('"/market/browse"');
    expect(staticRoutes).not.toContain('"/market/compare"');
  });

  it("keeps the engineering story hub and reusable formats indexable", () => {
    for (const route of [
      '"/about/technology"',
      '"/about/technology/architecture"',
      '"/about/technology/libraries"',
      '"/about/technology/story"',
      '"/about/technology/guides"',
      '"/about/technology/references"',
      '"/about/technology/field-notes"',
      '"/about/technology/deck"',
      '"/about/technology/videos"',
      '"/about/technology/licenses"',
      '"/about/technology/glossary"',
      '"/about/technology/drawing-compare"',
      '"/about/technology/atlas"',
      '"/about/technology/playbook"',
    ]) {
      expect(staticRoutes).toContain(route);
    }
  });
});

describe("sitemap output shape", () => {
  it("writes a sitemap index with separately chunked pages, titles and authors", () => {
    expect(script).toContain("<sitemapindex");
    expect(script).toContain('writeChunkedSitemaps("pages"');
    expect(script).toContain('writeChunkedSitemaps("titles"');
    expect(script).toContain('writeChunkedSitemaps("authors"');
    expect(script).toContain("SITEMAP_MAX_URLS = 45_000");
  });
});

describe("home creator funnel", () => {
  // "/"는 marketing/UnifiedHomePage → creator-resources/CreatorHomePage →
  // marketing/CreatorHomeExperience 체인으로 렌더링되고, 첫 화면의 이동 링크는 HomeSceneReelHero 가 그린다.
  const home = readFileSync(join(process.cwd(), "apps/web/src/domains/marketing/home-scene-reel/HomeSceneReelHero.tsx"), "utf8");

  it("offers the creation link in the home hero and keeps discovery one step away on the home page", () => {
    // 표지에는 바로 그리기(스크립트가 없으면 /create)와 팀 작업, 두 갈래만 둔다. 내 작업은 전체 메뉴에서 연다.
    const homeDestinations = [...home.matchAll(/<Link\b[^>]*\bhref="([^"]+)"/gu)].map((match) => match[1]);
    expect(homeDestinations).toEqual(["/production"]);
    expect(home).toContain('const START_FALLBACK_HREF = "/create";');
    expect(home).toContain("href={START_FALLBACK_HREF}");
    // 둘러보기(작품 찾기)는 홈 마지막 컷의 ⋯에서 한 번 닿는다.
    const bands = readFileSync(join(process.cwd(), "apps/web/src/domains/marketing/home-bands/home-bands-content.ts"), "utf8");
    const moreLinks = bands.slice(bands.indexOf("export const HOME_MORE_LINKS"));
    expect(moreLinks.match(/\bhref: "\/discover"/gu)).toHaveLength(1);
  });
});
