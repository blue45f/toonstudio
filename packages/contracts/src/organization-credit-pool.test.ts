import { describe, expect, it } from "vitest";

import {
  ORGANIZATION_CREDIT_POOL_SOURCES,
  organizationCreditPoolDailyLimit,
  organizationCreditPoolTierPolicy,
} from "./organization-credit-pool";

describe("조직 풀 지갑 정책", () => {
  it("구매 충전 출처를 허용하지 않는다", () => {
    expect(ORGANIZATION_CREDIT_POOL_SOURCES).toEqual([
      "beta_included",
      "admin_grant",
      "refund",
    ]);
    expect(ORGANIZATION_CREDIT_POOL_SOURCES).not.toContain("purchase");
  });

  it("위임 결정의 팀 포함분과 일 한도를 따른다", () => {
    expect(organizationCreditPoolTierPolicy("team5")).toMatchObject({
      monthlyIncludedCredits: 6_000,
      dailyLimitCredits: 1_500,
    });
    expect(organizationCreditPoolTierPolicy("team15")).toMatchObject({
      monthlyIncludedCredits: 20_000,
      dailyLimitCredits: 5_000,
    });
    expect(organizationCreditPoolTierPolicy("personal")).toBeNull();
    expect(organizationCreditPoolDailyLimit(null)).toBe(1_500);
  });
});
