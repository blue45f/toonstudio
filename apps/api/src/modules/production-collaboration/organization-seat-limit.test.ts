import type { PoolClient } from "pg";
import { describe, expect, it, vi } from "vitest";
import { ORGANIZATION_FREE_POLICY } from "@toonstudio/contracts/production-organization";

import {
  resolveOrganizationMemberLimit,
  resolveOrganizationMemberLimitDetail,
} from "./organization-seat-limit";

function mockClient(row: { status: string; tierId: string | null; seatCount: number } | null) {
  const query = vi.fn(async () => ({ rows: row ? [row] : [], rowCount: row ? 1 : 0 }));
  return { client: { query } as unknown as PoolClient, query };
}

describe("resolveOrganizationMemberLimit", () => {
  it("team_subscription 행을 FOR SHARE로 조회한다", async () => {
    const { client, query } = mockClient({ status: "active", tierId: "team5", seatCount: 5 });
    const limit = await resolveOrganizationMemberLimit(client, "org-1", { billingMode: "paid" });
    expect(limit).toBe(5);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("FROM team_subscription");
    expect(sql).toContain("FOR SHARE");
    expect(params).toEqual(["org-1"]);
  });

  it("billingMode가 free이면 구독 행이 연결되어 있어도 무료 정책(50석)을 반환한다", async () => {
    const { client } = mockClient({ status: "suspended", tierId: "personal", seatCount: 1 });
    const detail = await resolveOrganizationMemberLimitDetail(client, "org-1", { billingMode: "free" });
    expect(detail).toMatchObject({
      limit: ORGANIZATION_FREE_POLICY.membersPerOrganization,
      source: "free-policy",
      billingMode: "free",
      subscriptionStatus: "suspended",
      tierId: "personal",
    });
  });

  it("paid 모드에서 구독 없음·cancelled는 무료 정책(50석)을 반환한다", async () => {
    const none = mockClient(null);
    expect(await resolveOrganizationMemberLimitDetail(none.client, "org-1", { billingMode: "paid" })).toMatchObject({
      limit: 50,
      source: "subscription-none",
    });
    const cancelled = mockClient({ status: "cancelled", tierId: "team5", seatCount: 5 });
    expect(await resolveOrganizationMemberLimitDetail(cancelled.client, "org-1", { billingMode: "paid" })).toMatchObject({
      limit: 50,
      source: "subscription-cancelled",
    });
  });

  it("paid 모드에서 suspended 구독은 좌석 상한을 0으로 차단한다", async () => {
    const { client } = mockClient({ status: "suspended", tierId: "team15", seatCount: 15 });
    expect(await resolveOrganizationMemberLimitDetail(client, "org-1", { billingMode: "paid" })).toMatchObject({
      limit: 0,
      source: "subscription-suspended",
    });
  });

  it("paid 모드에서 active·past_due는 티어 seatCap을 우선하고 없으면 seatCount를 사용한다", async () => {
    for (const status of ["active", "past_due"] as const) {
      const team5 = mockClient({ status, tierId: "team5", seatCount: 99 });
      expect(await resolveOrganizationMemberLimit(team5.client, "org-1", { billingMode: "paid" })).toBe(5);

      const personal = mockClient({ status, tierId: "personal", seatCount: 1 });
      expect(await resolveOrganizationMemberLimit(personal.client, "org-1", { billingMode: "paid" })).toBe(1);

      const studio = mockClient({ status, tierId: "studio", seatCount: 25 });
      expect(await resolveOrganizationMemberLimitDetail(studio.client, "org-1", { billingMode: "paid" })).toMatchObject({
        limit: 25,
        source: "subscription-seats",
      });

      const custom = mockClient({ status, tierId: null, seatCount: 12 });
      expect(await resolveOrganizationMemberLimit(custom.client, "org-1", { billingMode: "paid" })).toBe(12);
    }
  });
});
