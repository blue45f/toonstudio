import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * /pricing은 app/routes/pricing-page.tsx 한 곳에서만 그린다.
 * (예전에 marketing/PricingPage.tsx가 같은 화면의 두 번째 구현으로 남아 있었고 어떤 라우트도 쓰지 않아 삭제했다 —
 *  그 파일의 계약 테스트도 사용 중인 구현을 가리키도록 이 파일로 옮긴다.)
 */
const PAGE_SOURCE = "apps/web/src/app/routes/pricing-page.tsx";
const ROUTE_SOURCE = "apps/web/src/app/routes/groups/marketing.routes.tsx";
// lazy 선언은 route-group 줄 수 상한 때문에 marketing-route-pages.ts 가 소유한다.
const ROUTE_PAGES_SOURCE = "apps/web/src/app/routes/groups/marketing-route-pages.ts";

function readSource(path: string): string {
  return readFileSync(path, "utf8");
}

describe("pricing page contracts", () => {
  it("registers /pricing as a public marketing route next to /membership and keeps a single implementation", () => {
    const routeSource = readSource(ROUTE_SOURCE);
    expect(routeSource).toContain('path: "/pricing"');
    expect(routeSource).toContain('id: "marketing-pricing"');
    expect(routeSource).toContain('path: "/pricing", element: <PricingPage />');
    expect(readSource(ROUTE_PAGES_SOURCE)).toContain('import("@/app/routes/pricing-page")');
    expect(existsSync("apps/web/src/domains/marketing/PricingPage.tsx")).toBe(false);
  });

  it("derives plan numbers from the membership policy source, not hardcoded copies", () => {
    const pageSource = readSource(PAGE_SOURCE);
    expect(pageSource).toContain("MEMBERSHIP_PLAN_POLICIES");
    expect(pageSource).toContain("@toonstudio/contracts/membership-wallet");
    expect(pageSource).toContain("MEMBERSHIP_ECONOMY_POLICY.paymentsEnabled");
  });

  it("states clearly that billing is off during the beta and nothing here can be purchased", () => {
    const pageSource = readSource(PAGE_SOURCE);
    expect(pageSource).toContain('nowFree", "지금 무료"');
    expect(pageSource).toContain("그 위 등급은 아직 결제로 열 수 없고");
    expect(pageSource).toContain('paymentsClosed", "결제는 아직 열리지 않았어요"');
    expect(pageSource).toContain('data-testid="pricing-payments-closed"');
    expect(pageSource).not.toContain("결제하기");
    expect(pageSource).not.toContain("checkout");
  });

  it("compares all four tiers and answers the four common questions", () => {
    const pageSource = readSource(PAGE_SOURCE);
    expect(pageSource).toContain('const PLAN_ORDER = ["free", "creator", "pro", "team"]');
    expect(pageSource).toContain("고해상도 내보내기");
    for (const question of [
      "Free 등급으로 무엇을 할 수 있나요?",
      "후원하면 등급이 올라가나요?",
      "등급별 정확한 한도가 궁금해요.",
      "요금은 언제부터 받나요?",
    ]) {
      expect(pageSource).toContain(question);
    }
  });

  it("links to the membership policy, free start and support instead of any checkout", () => {
    const pageSource = readSource(PAGE_SOURCE);
    expect(pageSource).toMatch(/action=\{\{[^}]+to: "\/create"[^}]*\}\}/u);
    expect(pageSource).toContain('icon: ScrollText, to: "/membership"');
    expect(pageSource).toContain('icon: HandHeart, to: "/support-us"');
    expect(pageSource).toContain("more={more}");
  });

  it("keeps the tier finder free of the rainbow top line and other color headlines", () => {
    const css = readSource("apps/web/src/domains/marketing/pricing-workstyle-matcher.css");
    expect(css).not.toContain("linear-gradient");
    expect(css).not.toContain("::before");
  });
});
