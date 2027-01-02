import { describe, expect, it } from "vitest";

import {
  evaluateAccountDeletionReadiness,
  loadAccountDeletionReadiness,
} from "./account-deletion-readiness";

const EMPTY = {
  ownedOrganizationsWithMembers: 0,
  soleMemberOrganizations: 0,
  publishedMarketAssets: 0,
  unsettledSettlements: 0,
  walletBalance: 0,
};

describe("evaluateAccountDeletionReadiness", () => {
  it("정리할 항목이 없으면 탈퇴할 수 있다", () => {
    expect(evaluateAccountDeletionReadiness(EMPTY)).toEqual({
      ready: true,
      blockers: [],
      warnings: [],
    });
  });

  it("조직 대표·판매 상품·미정산은 막고 혼자 쓰는 조직과 잔액은 경고만 한다", () => {
    const result = evaluateAccountDeletionReadiness({
      ownedOrganizationsWithMembers: 1,
      soleMemberOrganizations: 2,
      publishedMarketAssets: 3,
      unsettledSettlements: 1,
      walletBalance: 500,
    });
    expect(result.ready).toBe(false);
    expect(result.blockers.map((item) => item.code)).toEqual([
      "organization_owner",
      "published_market_assets",
      "unsettled_settlement",
    ]);
    expect(result.warnings.map((item) => item.code)).toEqual([
      "sole_member_organization",
      "wallet_balance",
    ]);
  });
});

describe("loadAccountDeletionReadiness", () => {
  it("없는 테이블은 0으로 보고 탈퇴를 막지 않는다", async () => {
    const query = async <T extends Record<string, unknown>>(text: string): Promise<{ rows: T[] }> => {
      if (text.includes("to_regclass")) {
        return { rows: [{ present: false }] as T[] };
      }
      throw new Error("없는 테이블을 조회하면 안 돼요");
    };
    await expect(loadAccountDeletionReadiness("user-1", query)).resolves.toMatchObject({
      ready: true,
    });
  });
});
