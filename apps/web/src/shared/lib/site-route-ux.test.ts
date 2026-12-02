import { describe, expect, it } from "vitest";

import {
  BANNED_USER_FACING_ROUTE_TERMS,
  SITE_ROUTE_UX_OVERRIDES,
  resolveSiteRouteUxContract,
} from "./site-route-ux";

describe("site route UX contracts", () => {
  it("provides clear purpose, action, recovery and device policy for key journeys", () => {
    for (const path of [
      "/",
      "/story-lab",
      "/studio",
      "/studio/new",
      "/studio/bg3d",
      "/studio/assets",
      "/production",
      "/production/projects/sample-project/review",
      "/studio/publish",
      "/market",
      "/collaborate",
      "/learn",
    ]) {
      const contract = resolveSiteRouteUxContract(path);
      expect(contract.canonicalPath).toMatch(/^\//u);
      expect(contract.pagePurpose).toMatch(/^legacyUi\.siteRouteUx\./u);
      expect(contract.helpPath).toMatch(/^\/help/u);
      expect(contract.audiences.length).toBeGreaterThan(0);
    }
  });

  it("resolves historical aliases to the same user-facing destination", () => {
    // 구 시작 별칭 /make는 시작 시트(/create)로 수렴한다 (b81ff1d04).
    expect(resolveSiteRouteUxContract("/make?from=legacy").canonicalPath).toBe("/create");
    expect(resolveSiteRouteUxContract("/publishing#check").canonicalPath).toBe("/studio/publish");
    expect(resolveSiteRouteUxContract("/creator-hub").canonicalPath).toBe("/studio");
  });

  it("keeps expert implementation vocabulary out of visible route copy", () => {
    const visibleCopy = JSON.stringify(
      SITE_ROUTE_UX_OVERRIDES.map((contract) => ({
        pagePurpose: contract.pagePurpose,
        primaryAction: contract.primaryAction,
        helpPath: contract.helpPath,
      })),
    );
    for (const term of BANNED_USER_FACING_ROUTE_TERMS) {
      expect(visibleCopy).not.toContain(term);
    }
  });

  it("uses the account contract instead of the discovery contract for login", () => {
    const auth = resolveSiteRouteUxContract("/auth/login?next=%2Fstudio");
    expect(auth.primaryAction).toBeNull();
    expect(auth.contextLevel).toBe("global");
    expect(auth.recoveryPolicy).toBe("none");
    expect(auth.pagePurpose).not.toBe(resolveSiteRouteUxContract("/discover").pagePurpose);
  });

  it("supports the scene assistant on mobile without hiding review workflows", () => {
    expect(resolveSiteRouteUxContract("/studio/bg3d").mobilePolicy).toBe("full");
    expect(resolveSiteRouteUxContract("/studio/publish").mobilePolicy).toBe("review");
    expect(resolveSiteRouteUxContract("/production/projects/sample/review").mobilePolicy).toBe("review");
  });
});
