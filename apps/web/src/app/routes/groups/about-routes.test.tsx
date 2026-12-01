import { describe, expect, it } from "vitest";

import { shouldAppRouterOwnDocumentTitle } from "../app-route-title-ownership";
import { resolveBreadcrumbTrail } from "../route-breadcrumb";
import { resolveRouteStageDesign } from "../route-stage-design";
import { resolveRouteTitle, STATIC_TITLES } from "../route-titles";
import { legalRoutes } from "./legal.routes";

import { isPublicCreativeRoute } from "@/shared/components/site-public-routes";

const ABOUT_ROUTE_FAMILY = [
  { id: "legal-about", path: "/about" },
  { id: "legal-about-workflow", path: "/about/workflow" },
  { id: "legal-about-technology", path: "/about/technology" },
  { id: "legal-about-technology-architecture", path: "/about/technology/architecture" },
  { id: "legal-about-technology-libraries", path: "/about/technology/libraries" },
  { id: "legal-about-technology-story", path: "/about/technology/story" },
  { id: "legal-about-technology-guides", path: "/about/technology/guides" },
  { id: "legal-about-technology-references", path: "/about/technology/references" },
  { id: "legal-about-technology-field-notes", path: "/about/technology/field-notes" },
  { id: "legal-about-technology-deck", path: "/about/technology/deck" },
  { id: "legal-about-technology-videos", path: "/about/technology/videos" },
  { id: "legal-about-technology-licenses", path: "/about/technology/licenses" },
  { id: "legal-about-technology-glossary", path: "/about/technology/glossary" },
  { id: "legal-about-technology-atlas", path: "/about/technology/atlas" },
  { id: "legal-about-principles", path: "/about/principles" },
] as const;

describe("ToonStudio introduction route family", () => {
  it("registers the service, workflow, engineering-story and product-principles pages explicitly", () => {
    for (const expectedRoute of ABOUT_ROUTE_FAMILY) {
      expect(legalRoutes).toContainEqual(expect.objectContaining(expectedRoute));
    }
  });

  it("keeps every introduction page inside the public creative experience", () => {
    for (const { path } of ABOUT_ROUTE_FAMILY) {
      expect(isPublicCreativeRoute(path), path).toBe(true);
      expect(isPublicCreativeRoute(`${path}/`), `${path}/`).toBe(true);
    }
  });

  it("keeps generic route-title ownership while each page applies its specific document title", () => {
    // 소개 패밀리는 페이지별 전용 문서 제목을 갖는다(브라우저 제목 분리). 루트만 공용 키를 쓴다.
    const specificTitles: Record<string, string> = {
      "/about/workflow": "route.aboutWorkflow",
      "/about/technology": "route.technology",
      "/about/technology/architecture": "route.technologyArchitecture",
      "/about/technology/libraries": "route.technologyLibraries",
      "/about/technology/story": "route.technologyStory",
      "/about/technology/guides": "route.technologyGuides",
      "/about/technology/references": "route.technologyReferences",
      "/about/technology/field-notes": "route.technologyFieldNotes",
      "/about/technology/deck": "route.technologyDeck",
      "/about/technology/videos": "route.technologyVideos",
      "/about/technology/licenses": "route.technologyLicenses",
      "/about/technology/glossary": "route.technologyGlossary",
      "/about/technology/atlas": "route.technologyAtlas",
      "/about/principles": "route.aboutPrinciples",
    };
    for (const { path } of ABOUT_ROUTE_FAMILY) {
      expect(STATIC_TITLES[path], path).toBe(specificTitles[path] ?? "route.about");
    }
  });

  it("registers /about/technology/drawing-compare with child-owned title, breadcrumb and learn stage design", () => {
    const pathname = "/about/technology/drawing-compare";
    const translate = ((key: string) => key) as unknown as Parameters<typeof resolveRouteTitle>[1];
    expect(legalRoutes).toContainEqual(
      expect.objectContaining({ id: "legal-about-technology-drawing-compare", path: pathname }),
    );
    expect(isPublicCreativeRoute(pathname)).toBe(true);
    expect(resolveRouteTitle(pathname, translate)).toBe("드로잉 툴 8종 기술 비교");
    expect(shouldAppRouterOwnDocumentTitle({ pathname })).toBe(false);
    expect(resolveRouteStageDesign(pathname)).toMatchObject({ domain: "learn", artPlacement: "chrome" });
    expect(resolveBreadcrumbTrail(pathname).map((item) => item.ko)).toEqual([
      "홈",
      "소개",
      "기술",
      "드로잉 비교",
    ]);
  });

  it("registers /about/technology/3d-benchmarks with child-owned title, breadcrumb and learn stage design", () => {
    const pathname = "/about/technology/3d-benchmarks";
    const translate = ((key: string) => key) as unknown as Parameters<typeof resolveRouteTitle>[1];
    expect(legalRoutes).toContainEqual(
      expect.objectContaining({ id: "legal-about-technology-3d-benchmarks", path: pathname }),
    );
    expect(isPublicCreativeRoute(pathname)).toBe(true);
    expect(resolveRouteTitle(pathname, translate)).toBe("웹툰·창작 3D 보조 서비스 19종 상호 비교 벤치마크");
    expect(shouldAppRouterOwnDocumentTitle({ pathname })).toBe(false);
    expect(resolveRouteStageDesign(pathname)).toMatchObject({ domain: "learn", artPlacement: "chrome" });
    expect(resolveBreadcrumbTrail(pathname).map((item) => item.ko)).toEqual([
      "홈",
      "소개",
      "기술",
      "3D 서비스 비교",
    ]);
  });

  it.each([
    [
      "legal-about-technology-ai-benchmarks",
      "/about/technology/ai-benchmarks",
      "웹툰·창작 AI 보조·생성 서비스 9종 상호 비교",
      "AI 서비스 비교",
    ],
    [
      "legal-about-technology-collab-benchmarks",
      "/about/technology/collab-benchmarks",
      "웹툰·콘텐츠 실시간 협업·리뷰 서비스 7종 상호 비교",
      "협업 서비스 비교",
    ],
    [
      "legal-about-technology-market-benchmarks",
      "/about/technology/market-benchmarks",
      "웹툰·3D 소재 마켓플레이스 8종 상호 비교",
      "마켓 서비스 비교",
    ],
    [
      "legal-about-technology-virtual-office-benchmarks",
      "/about/technology/virtual-office-benchmarks",
      "가상 오피스·공간 협업 서비스 6종 상호 비교",
      "가상 오피스 비교",
    ],
  ] as const)(
    "registers %s (%s) with child-owned title, breadcrumb and learn stage design",
    (id, pathname, expectedTitle, leafBreadcrumb) => {
      const translate = ((key: string) => key) as unknown as Parameters<typeof resolveRouteTitle>[1];
      expect(legalRoutes).toContainEqual(expect.objectContaining({ id, path: pathname }));
      expect(isPublicCreativeRoute(pathname)).toBe(true);
      expect(resolveRouteTitle(pathname, translate)).toBe(expectedTitle);
      expect(shouldAppRouterOwnDocumentTitle({ pathname })).toBe(false);
      expect(resolveRouteStageDesign(pathname)).toMatchObject({ domain: "learn", artPlacement: "chrome" });
      expect(resolveBreadcrumbTrail(pathname).map((item) => item.ko)).toEqual([
        "홈",
        "소개",
        "기술",
        leafBreadcrumb,
      ]);
    },
  );
});
