import { describe, expect, it } from "vitest";
import { buildCreatorMarketplaceProceduralRecord, CREATOR_MARKETPLACE_PROCEDURAL_RECIPES } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";

import {
  marketProjectAssetShelfHref,
  marketStudioHandoff,
  marketStudioResourceHref,
} from "./market-studio-handoff";

import { parseReturnContext } from "@/shared/navigation/return-context";

import type { CreatorMarketplaceResourceKind } from "@/shared/lib/creator-marketplace-resource-contract";


const RESOURCE_ID = "10000000-0000-4000-8000-000000000001";

describe("market Studio handoff", () => {
  it.each(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES)("$key: 승인된 단일 소재의 장면 준비와 컷 삽입을 구분한다", (recipe) => {
    const record = buildCreatorMarketplaceProceduralRecord(recipe);
    const handoff = marketStudioHandoff(record, "installed-current");
    expect(handoff.mode).toBe("prepare-3d-scene");
    expect(handoff.actionLabel).toBe("Studio에서 3D 장면 준비");
    expect(handoff.summary).toContain("독립 3D 장면");
    expect(handoff.completionEvidence).toContain("별도 상태");
    expect(handoff.href).toContain(`installMarketResource=${recipe.releaseId}`);
  });
  it("승인된 ID여도 다른 종류의 상품을 장면으로 안내하지 않는다", () => {
    expect(marketStudioHandoff({ id: CREATOR_MARKETPLACE_PROCEDURAL_RECIPES[0]!.releaseId, kind: "brush", resourceVersion: "1.0.0" }).mode)
      .toBe("install-tool-pack");
  });
  it("uses the exact installer query and a public-only return receipt", () => {
    const href = new URL(marketStudioResourceHref(RESOURCE_ID), "https://example.test");
    expect(href.pathname).toBe("/studio");
    expect(href.searchParams.get("installMarketResource")).toBe(RESOURCE_ID);
    expect(href.searchParams.get("assetMarket")).toBe("community");
    expect(href.searchParams.get("marketReturn")).toBe(`/market/resource/${RESOURCE_ID}`);

    const spaced = new URL(marketStudioResourceHref("release with spaces"), "https://example.test");
    expect(spaced.searchParams.get("installMarketResource")).toBe("release with spaces");
    expect(spaced.searchParams.get("marketReturn")).toBe("/market/resource/release%20with%20spaces");
  });

  it("also carries the generalized return context for the same resource (S2-8 pilot)", () => {
    const href = new URL(marketStudioResourceHref(RESOURCE_ID), "https://example.test");
    expect(parseReturnContext(href.searchParams)).toEqual({
      returnTo: `/market/resource/${RESOURCE_ID}`,
      intent: "apply-market-resource",
    });
    // 문서 대상이 정해져 있어도 복귀 맥락은 같은 리소스를 가리킨다.
    const targeted = new URL(
      marketStudioResourceHref(RESOURCE_ID, "/studio/p/project-A/d/document-B"),
      "https://example.test",
    );
    expect(parseReturnContext(targeted.searchParams)?.returnTo).toBe(`/market/resource/${RESOURCE_ID}`);
  });

  it("targets the exact remembered Studio document but rejects widened or external targets", () => {
    const exact = new URL(
      marketStudioResourceHref(RESOURCE_ID, "/studio/p/project-A/d/document-B?pageId=page-C"),
      "https://example.test",
    );
    expect(exact.pathname).toBe("/studio/p/project-A/d/document-B");
    expect(exact.searchParams.get("pageId")).toBe("page-C");
    expect(exact.searchParams.get("installMarketResource")).toBe(RESOURCE_ID);

    for (const unsafe of [
      "https://evil.test/studio/p/project-A/d/document-B",
      "/studio/p/project-A/d/document-B?token=secret",
      "/fortune",
    ]) {
      expect(new URL(marketStudioResourceHref(RESOURCE_ID, unsafe), "https://example.test").pathname)
        .toBe("/studio");
    }
  });

  it.each<[
    CreatorMarketplaceResourceKind,
    string,
    string,
  ]>([
    ["asset", "insert-current-canvas", "현재 캔버스"],
    ["brush", "install-tool-pack", "브러시 도구"],
    ["filter", "install-tool-pack", "필터 도구"],
    ["palette", "install-tool-pack", "색상 팔레트"],
    ["template", "open-template-catalog", "장면 템플릿"],
    ["3d-preset", "open-3d-background-catalog", "3D 배경"],
    ["3d-asset", "open-3d-asset-library", "3D 모델"],
  ])("maps %s to its real Studio destination", (kind, mode, destination) => {
    const handoff = marketStudioHandoff({ id: RESOURCE_ID, kind, resourceVersion: "2.0.0" });
    expect(handoff.mode).toBe(mode);
    expect(handoff.destinationLabel).toContain(destination);
    expect(handoff.href).toContain(`installMarketResource=${RESOURCE_ID}`);
  });
  it("adapts installable tool CTAs to the verified local lifecycle", () => {
    const record = { id: RESOURCE_ID, kind: "brush" as const, resourceVersion: "2.0.0" };
    expect(marketStudioHandoff(record).actionLabel).toBe("스튜디오에 브러시 팩 설치");
    expect(marketStudioHandoff(record, "installed-current").actionLabel)
      .toBe("Studio에서 설치 관리");
    expect(marketStudioHandoff(record, "update-available").actionLabel)
      .toBe("Studio에서 v2.0.0 업데이트");
  });

  it("prioritizes activeProjectId over anonymous draft and builds project-aware shelf links", () => {
    const withProject = new URL(
      marketStudioResourceHref(RESOURCE_ID, null, {
        activeProjectId: "proj-99",
        returnTo: "/market/fit?slug=pkg-1",
      }),
      "https://example.test",
    );
    expect(withProject.pathname).toBe("/studio");
    expect(withProject.searchParams.get("project")).toBe("proj-99");
    expect(withProject.searchParams.get("installMarketResource")).toBe(RESOURCE_ID);
    expect(parseReturnContext(withProject.searchParams)).toEqual({
      returnTo: "/market/fit?slug=pkg-1",
      intent: "apply-market-resource",
      projectId: "proj-99",
    });

    expect(marketProjectAssetShelfHref(RESOURCE_ID, "proj-99")).toBe(
      `/studio/assets?project=proj-99&view=library&resource=${RESOURCE_ID}`,
    );
    expect(marketProjectAssetShelfHref(RESOURCE_ID, null)).toBe(
      `/market/library?resource=${RESOURCE_ID}`,
    );
  });

  it.each([
    ["/studio/work/work-1/review", "/studio/work/work-1/canvas"],
    ["/studio/work/work-1/storyworld", "/studio/work/work-1/canvas"],
    ["/studio/work/work-1/bg3d/", "/studio/work/work-1/canvas"],
    ["/studio/work/work-1/canvas", "/studio/work/work-1/canvas"],
    ["/studio/work/work-1/comic", "/studio/work/work-1/comic"],
  ])("rewrites non-editor work route %s to %s while preserving safe query parameters", (target, expectedPath) => {
    const resolved = new URL(
      marketStudioResourceHref(RESOURCE_ID, `${target}?pageId=page-9`),
      "https://example.test",
    );
    expect(resolved.pathname).toBe(expectedPath);
    expect(resolved.searchParams.get("pageId")).toBe("page-9");
    expect(resolved.searchParams.get("installMarketResource")).toBe(RESOURCE_ID);
  });

  it("appends installMarketEntry and normalized installMarketColor when provided and valid", () => {
    const withEntryAndColor = new URL(
      marketStudioResourceHref(RESOURCE_ID, null, {
        entryId: "  palette/sunset-warm  ",
        colorHex: "#F2C078",
      }),
      "https://example.test",
    );
    expect(withEntryAndColor.searchParams.get("installMarketResource")).toBe(RESOURCE_ID);
    expect(withEntryAndColor.searchParams.get("installMarketEntry")).toBe("palette/sunset-warm");
    expect(withEntryAndColor.searchParams.get("installMarketColor")).toBe("#f2c078");

    const shorthandColor = new URL(
      marketStudioResourceHref(RESOURCE_ID, null, {
        colorHex: "AbC",
      }),
      "https://example.test",
    );
    expect(shorthandColor.searchParams.get("installMarketColor")).toBe("#aabbcc");

    const invalidInputs = new URL(
      marketStudioResourceHref(RESOURCE_ID, null, {
        entryId: "   ",
        colorHex: "not-a-hex",
      }),
      "https://example.test",
    );
    expect(invalidInputs.searchParams.has("installMarketEntry")).toBe(false);
    expect(invalidInputs.searchParams.has("installMarketColor")).toBe(false);
  });
});
