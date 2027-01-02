import { z } from "zod";

/**
 * 조직 풀 지갑 계약.
 *
 * 베타·파일럿 단계의 조직 공용 Studio Credit이다. 구매로 충전되는 경로는
 * 계약과 DB 스키마 양쪽에서 닫아 두었다. 잔액은 구독 포함분(beta_included),
 * 운영자 파일럿 지급(admin_grant), 환불(refund)로만 늘어난다.
 * 배분은 개인 지갑으로의 이전이 아니라 구성원별 월 사용 상한이다.
 */

export const ORGANIZATION_CREDIT_POOL_SOURCES = [
  "beta_included",
  "admin_grant",
  "refund",
] as const;
export type OrganizationCreditPoolSource =
  (typeof ORGANIZATION_CREDIT_POOL_SOURCES)[number];

export const ORGANIZATION_CREDIT_POOL_LEDGER_KINDS = [
  "grant",
  "reserve",
  "capture",
  "release",
  "expire",
] as const;
export type OrganizationCreditPoolLedgerKind =
  (typeof ORGANIZATION_CREDIT_POOL_LEDGER_KINDS)[number];

export const ORGANIZATION_CREDIT_RESERVATION_STATUSES = [
  "reserved",
  "captured",
  "released",
  "expired",
] as const;
export type OrganizationCreditReservationStatus =
  (typeof ORGANIZATION_CREDIT_RESERVATION_STATUSES)[number];

export type OrganizationCreditPoolTierId = "team5" | "team15" | "studio";

export interface OrganizationCreditPoolTierPolicy {
  readonly tierId: OrganizationCreditPoolTierId;
  readonly monthlyIncludedCredits: number;
  readonly dailyLimitCredits: number;
}

/**
 * 위임 결정 기록의 등급·요금제 대응(초안)을 그대로 옮겼다.
 * 제작사는 협의 하한 20,000을 포함분 하한으로 쓰고, 일 한도는 팀 15석과
 * 같은 5,000을 하한으로 둔다. 협의로 더 큰 값을 정하면 운영자 지급으로
 * 보태며, 이 표를 임의로 올리지 않는다.
 */
export const ORGANIZATION_CREDIT_POOL_TIER_POLICIES: Readonly<
  Record<OrganizationCreditPoolTierId, OrganizationCreditPoolTierPolicy>
> = Object.freeze({
  team5: { tierId: "team5", monthlyIncludedCredits: 6_000, dailyLimitCredits: 1_500 },
  team15: { tierId: "team15", monthlyIncludedCredits: 20_000, dailyLimitCredits: 5_000 },
  studio: { tierId: "studio", monthlyIncludedCredits: 20_000, dailyLimitCredits: 5_000 },
});

/** 구독 등급이 없는 파일럿 조직의 일 한도. 팀 5석 한도를 상한으로 빌린다. */
export const ORGANIZATION_CREDIT_POOL_DEFAULT_DAILY_LIMIT = 1_500;
/** 구독 포함 크레딧은 발급 후 90일 이월 뒤 만료한다(위임 결정). */
export const ORGANIZATION_CREDIT_POOL_INCLUDED_EXPIRY_DAYS = 90;
/** 예약이 확정·해제되지 않으면 이 시간이 지나 만료로 회수한다. */
export const ORGANIZATION_CREDIT_POOL_RESERVATION_TTL_MS = 10 * 60 * 1000;

export function organizationCreditPoolTierPolicy(
  tierId: unknown,
): OrganizationCreditPoolTierPolicy | null {
  if (tierId === "team5" || tierId === "team15" || tierId === "studio") {
    return ORGANIZATION_CREDIT_POOL_TIER_POLICIES[tierId];
  }
  return null;
}

export function organizationCreditPoolDailyLimit(tierId: unknown): number {
  return (
    organizationCreditPoolTierPolicy(tierId)?.dailyLimitCredits
    ?? ORGANIZATION_CREDIT_POOL_DEFAULT_DAILY_LIMIT
  );
}

const creditAmount = z.number().int().min(0).max(1_000_000_000);

export const OrganizationCreditPoolBalanceSchema = z.object({
  available: creditAmount,
  reserved: creditAmount,
  lifetimeGranted: creditAmount,
  lifetimeSpent: creditAmount,
  bySource: z.record(z.string(), creditAmount),
});
export type OrganizationCreditPoolBalance = z.infer<
  typeof OrganizationCreditPoolBalanceSchema
>;

export const OrganizationCreditAllocationSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(["owner", "admin", "manager", "member", "guest"]),
  /** null이면 배분 상한 없음(owner·admin), 0이면 사용 불가. */
  monthlyCap: creditAmount.nullable(),
  usedThisMonth: creditAmount,
  updatedAt: z.string().nullable(),
});
export type OrganizationCreditAllocation = z.infer<
  typeof OrganizationCreditAllocationSchema
>;

export const OrganizationCreditPoolOverviewSchema = z.object({
  organizationId: z.string().min(1),
  role: z.enum(["owner", "admin", "manager", "member", "guest"]),
  beta: z.literal(true),
  balance: OrganizationCreditPoolBalanceSchema,
  dailyLimitCredits: creditAmount,
  usedTodayCredits: creditAmount,
  tierId: z.enum(["team5", "team15", "studio"]).nullable(),
  monthlyIncludedCredits: creditAmount,
  myAllocation: OrganizationCreditAllocationSchema.nullable(),
  allocations: z.array(OrganizationCreditAllocationSchema),
});
export type OrganizationCreditPoolOverview = z.infer<
  typeof OrganizationCreditPoolOverviewSchema
>;

export const OrganizationCreditPoolLedgerEntrySchema = z.object({
  id: z.string().min(1),
  kind: z.enum(ORGANIZATION_CREDIT_POOL_LEDGER_KINDS),
  amount: z.number().int(),
  userId: z.string().nullable(),
  reference: z.string(),
  createdAt: z.string(),
});
export type OrganizationCreditPoolLedgerEntry = z.infer<
  typeof OrganizationCreditPoolLedgerEntrySchema
>;
