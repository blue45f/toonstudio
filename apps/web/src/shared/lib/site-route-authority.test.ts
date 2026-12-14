import { describe, expect, it } from "vitest";

import {
  canonicalSitePath,
  primarySiteRouteAuthority,
  resolveSiteRouteAuthority,
  SITE_PRIMARY_ROUTE_IDS,
  SITE_ROUTE_AUTHORITIES,
  SITE_ROUTE_ALIASES,
} from "./site-route-authority";

describe("site route authority", () => {
  it("keeps ids and patterns unique", () => {
    const ids = SITE_ROUTE_AUTHORITIES.map((route) => route.id);
    const patterns = SITE_ROUTE_AUTHORITIES.map((route) => route.pattern);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(patterns).size).toBe(patterns.length);
  });

  it.each(Object.entries(SITE_ROUTE_ALIASES))("normalizes %s to %s", (alias, canonical) => {
    expect(canonicalSitePath(`${alias}?source=legacy#top`)).toBe(canonical);
  });

  it("resolves exact routes before family routes", () => {
    expect(resolveSiteRouteAuthority("/studio")?.id).toBe("studio-home");
    expect(resolveSiteRouteAuthority("/studio/new")?.id).toBe("studio-new");
    expect(resolveSiteRouteAuthority("/studio/p/project-1/review")?.id).toBe("studio-project");
    expect(resolveSiteRouteAuthority("/production/projects/project-1/episodes/ep-1")?.id)
      .toBe("production-project");
  });

  it("assigns core, ecosystem and labs visibility at the route authority", () => {
    expect(resolveSiteRouteAuthority("/production")?.tier).toBe("core");
    expect(resolveSiteRouteAuthority("/team")?.tier).toBe("ecosystem");
    expect(resolveSiteRouteAuthority("/automation")?.tier).toBe("labs");
  });

  it("declares the character anchor lab as an experimental labs authority with a keyed title", () => {
    const lab = resolveSiteRouteAuthority("/studio/anchor-lab");
    expect(lab).toMatchObject({
      id: "studio-anchor-lab",
      kind: "static",
      canonicalPath: "/studio/anchor-lab",
      titleKey: "route.anchorLab",
      maturity: "experimental",
      tier: "labs",
      access: "public",
      projectContext: "none",
    });
    expect(lab?.label.ko).toBe("캐릭터 앵커 연구실");
    expect(resolveSiteRouteAuthority("/studio/anchor-lab/")?.id).toBe("studio-anchor-lab");
    expect(SITE_ROUTE_AUTHORITIES.filter((route) => route.tier === "labs").map((route) => route.id)).toContain("studio-anchor-lab");
  });

  it("provides every current primary navigation destination", () => {
    expect(SITE_PRIMARY_ROUTE_IDS.map((id) => primarySiteRouteAuthority(id).canonicalPath))
      .toEqual([
        "/home",
        "/team",
        "/hub",
        "/production",
        "/studio",
        "/studio/new",
        "/studio/assets",
        "/studio/publish",
        "/publish",
      ]);
  });

  it("내 작업의 정본 라벨을 바꿔도 주소와 접근·프로젝트 문맥을 바꾸지 않는다", () => {
    expect(primarySiteRouteAuthority("studio-home")).toMatchObject({
      canonicalPath: "/studio",
      label: { ko: "내 작업", en: "My work" },
      purpose: "manage",
      access: "public",
      projectContext: "optional",
    });
  });

  it("registers the 7 core product hubs in SITE_ROUTE_AUTHORITIES with canonical roles", () => {
    expect(resolveSiteRouteAuthority("/create")).toMatchObject({
      id: "create-start", product: "studio", purpose: "create", tier: "core", access: "public",
    });
    expect(resolveSiteRouteAuthority("/my")).toMatchObject({
      id: "my-space", product: "studio", purpose: "manage", tier: "core", access: "sign-in",
      label: { ko: "내 공간", en: "My Space" },
    });
    expect(resolveSiteRouteAuthority("/discover")).toMatchObject({
      id: "discover-hub", product: "spectrum", purpose: "discover", tier: "ecosystem", access: "public",
    });
    expect(resolveSiteRouteAuthority("/explore")).toMatchObject({
      id: "explore-catalog", product: "spectrum", purpose: "discover", tier: "ecosystem", access: "public",
    });
    expect(resolveSiteRouteAuthority("/market")).toMatchObject({
      id: "asset-market", product: "studio", purpose: "create", tier: "ecosystem", access: "public",
    });
    expect(resolveSiteRouteAuthority("/community")).toMatchObject({
      id: "community-plaza", product: "spectrum", purpose: "connect", tier: "ecosystem", access: "public",
    });
    expect(resolveSiteRouteAuthority("/learn")).toMatchObject({
      id: "learn-academy", product: "studio", purpose: "learn", tier: "ecosystem", access: "public",
    });
  });
});
