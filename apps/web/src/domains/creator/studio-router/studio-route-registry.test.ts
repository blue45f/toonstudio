import { describe, expect, it } from "vitest";

import {
  STUDIO_DISCOVERY_ROUTE_IDS,
  STUDIO_ROUTE_REGISTRY,
  resolveStudioRouteRegistration,
  studioRoutePath,
  studioRouteRegistration,
} from "../workspace/route-registry";
import { auditStudioRouteRegistry, canonicalStudioRoutePath, studioProjectSectionPath } from "../workspace/route-links";

describe("Studio route registry", () => {
  it("keeps one valid canonical owner for every Studio route", () => {
    expect(auditStudioRouteRegistry()).toEqual([]);
    expect(new Set(STUDIO_ROUTE_REGISTRY.map((route) => route.id)).size)
      .toBe(STUDIO_ROUTE_REGISTRY.length);
    expect(new Set(STUDIO_ROUTE_REGISTRY.map((route) => route.pattern)).size)
      .toBe(STUDIO_ROUTE_REGISTRY.length);
  });

  it("builds canonical product and project destinations", () => {
    expect(studioRoutePath("home")).toBe("/studio");
    expect(studioRoutePath("personal-space")).toBe("/studio/space");
    expect(studioRoutePath("story-tools")).toBe("/studio/story-tools");
    expect(studioRoutePath("project-document")).toBe("/studio/p/:projectId/d/:documentId");
    expect(studioProjectSectionPath("series/한글", "story"))
      .toBe("/studio/p/series%2F%ED%95%9C%EA%B8%80/story");
  });

  it("uses the registry as the single authority for specialist Studio discovery routes", () => {
    expect(STUDIO_DISCOVERY_ROUTE_IDS).toEqual([
      "generate",
      "ai-lab",
      "story-tools",
      "character-convert",
      "ecosystem",
      "growth-ip",
      "environment-guide",
      "jobs",
      "pdf-workbench",
    ]);
    expect(studioRoutePath("ai-runtime")).toBe("/studio/ai-runtime");
    expect(STUDIO_DISCOVERY_ROUTE_IDS).not.toContain("ai-runtime");
    for (const id of STUDIO_DISCOVERY_ROUTE_IDS) {
      const registration = studioRouteRegistration(id);
      expect(studioRoutePath(id)).toBe(registration.pattern);
      expect(resolveStudioRouteRegistration(registration.pattern)?.id).toBe(id);
    }
  });

  it("registers the experimental anchor lab without adding it to Studio discovery", () => {
    expect(studioRoutePath("anchor-lab")).toBe("/studio/anchor-lab");
    expect(resolveStudioRouteRegistration("/studio/anchor-lab/")?.id).toBe("anchor-lab");
    expect(studioRouteRegistration("anchor-lab")).toMatchObject({ shell: "studio", resource: "none", preserveRuntimeBy: null });
    expect(STUDIO_DISCOVERY_ROUTE_IDS).not.toContain("anchor-lab");
  });

  it("집필 도구를 문서 식별자가 필요 없는 정식 제작 경로로 찾는다", () => {
    expect(resolveStudioRouteRegistration("/studio/story-tools/?from=ai-lab")?.id).toBe("story-tools");
    expect(studioRouteRegistration("story-tools")).toMatchObject({
      shell: "studio", resource: "none", preserveRuntimeBy: null,
      titleKo: "집필 도구", titleEn: "Writing tools",
    });
  });

  it("resolves canonical and legacy entry points to the same route owner", () => {
    expect(resolveStudioRouteRegistration("/studio/new")?.id).toBe("new");
    expect(resolveStudioRouteRegistration("/studio/space")?.id).toBe("personal-space");
    // /make는 시작 시트(/create)의 별칭이라 스튜디오 진입점으로 해소되지 않는다.
    expect(resolveStudioRouteRegistration("/make?from=home")).toBeNull();
    expect(resolveStudioRouteRegistration("/brush-lab")?.id).toBe("asset-brush-new");
    expect(resolveStudioRouteRegistration("/studio/p/project-1/review")?.id)
      .toBe("project-review");
    expect(resolveStudioRouteRegistration("/studio/p/project-1/d/document-4")?.preserveRuntimeBy)
      .toBe("documentId");
  });

  it("returns static canonical replacements without leaking implementation routes", () => {
    // /make는 시작 시트(/create)의 별칭으로 옮겨가 스튜디오 레지스트리에서는 해소되지 않는다.
    expect(canonicalStudioRoutePath("/make")).toBeNull();
    expect(canonicalStudioRoutePath("/creator-hub/")).toBe("/studio");
    expect(canonicalStudioRoutePath("/studio/assets")).toBe("/studio/assets");
    expect(canonicalStudioRoutePath("/unrelated")).toBeNull();
  });

  it("rejects unsafe project identities", () => {
    expect(() => studioProjectSectionPath("..", "overview"))
      .toThrow("valid Studio project id");
    expect(() => studioProjectSectionPath("", "overview"))
      .toThrow("valid Studio project id");
  });
});
