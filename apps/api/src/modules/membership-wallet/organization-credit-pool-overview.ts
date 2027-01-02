/**
 * organization-credit-pool-overview.ts — 조직 풀 지갑 조회 응답 조립.
 */
import {
  organizationCreditPoolDailyLimit,
  organizationCreditPoolTierPolicy,
  type OrganizationCreditAllocation,
  type OrganizationCreditPoolOverview,
} from "@toonstudio/contracts/organization-credit-pool";
import {
  asInt,
  kstDayBounds,
  kstMonthBounds,
} from "./membership-wallet-service-helpers";
import type {
  OrganizationCreditAccountState,
  OrganizationRole,
  Queryable,
} from "./organization-credit-pool-types";

export async function buildOrganizationCreditPoolOverview(
client: Queryable,
organizationId: string,
userId: string,
role: OrganizationRole,
account: OrganizationCreditAccountState,
subscription: { status: string | null; tierId: string | null },
now: Date,
organizationUsage: (
  client: Queryable,
  organizationId: string,
  bounds: { start: Date; end: Date },
) => Promise<number>,
): Promise<OrganizationCreditPoolOverview> {
  const bySourceRows = await client.query<{ source: string; total: string | number }>(
    `SELECT source, COALESCE(SUM(remaining_amount), 0)::bigint AS total
     FROM organization_credit_lot WHERE organization_id = $1 GROUP BY source`,
    [organizationId],
  );
  const bySource: Record<string, number> = {};
  for (const row of bySourceRows.rows) bySource[row.source] = asInt(row.total);
  const month = kstMonthBounds(now);
  const allocationRows = await client.query<{
    user_id: string;
    role: OrganizationRole;
    monthly_cap: string | number | null;
    updated_at: Date | string | null;
    used: string | number;
  }>(
    `SELECT member.user_id, member.role, allocation.monthly_cap, allocation.updated_at,
            COALESCE((
              SELECT SUM(CASE WHEN reservation.status = 'captured'
                              THEN reservation.captured_amount ELSE reservation.amount END)
              FROM organization_credit_reservation reservation
              WHERE reservation.organization_id = member.organization_id
                AND reservation.user_id = member.user_id
                AND reservation.status IN ('reserved', 'captured')
                AND reservation.created_at >= $2 AND reservation.created_at < $3
            ), 0)::bigint AS used
     FROM production_organization_member member
     LEFT JOIN organization_credit_allocation allocation
       ON allocation.organization_id = member.organization_id
      AND allocation.user_id = member.user_id
     WHERE member.organization_id = $1
     ORDER BY member.joined_at, member.user_id`,
    [organizationId, month.start, month.end],
  );
  const allocations: OrganizationCreditAllocation[] = allocationRows.rows.map((row) => ({
    userId: row.user_id,
    role: row.role,
    monthlyCap: row.role === "owner" || row.role === "admin"
      ? null
      : row.monthly_cap === null ? 0 : asInt(row.monthly_cap),
    usedThisMonth: asInt(row.used),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  }));
  const policy = organizationCreditPoolTierPolicy(subscription.tierId);
  const visibleAllocations = role === "owner" || role === "admin"
    ? allocations
    : allocations.filter((allocation) => allocation.userId === userId);
  return {
    organizationId,
    role,
    beta: true,
    balance: {
      available: account.available,
      reserved: account.reserved,
      lifetimeGranted: account.lifetimeGranted,
      lifetimeSpent: account.lifetimeSpent,
      bySource,
    },
    dailyLimitCredits: organizationCreditPoolDailyLimit(subscription.tierId),
    usedTodayCredits: await organizationUsage(
      client, organizationId, kstDayBounds(now),
    ),
    tierId: policy?.tierId ?? null,
    monthlyIncludedCredits: policy?.monthlyIncludedCredits ?? 0,
    myAllocation: allocations.find((allocation) => allocation.userId === userId) ?? null,
    allocations: visibleAllocations,
  };
}

