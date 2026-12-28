/**
 * organization-seat-limit.ts — 조직 좌석 상한(memberLimit) 단일 계산기.
 *
 * 전제: 호출자가 쓰기 트랜잭션에서 `production_organization` 행을 먼저 `FOR UPDATE`로
 * 잠근 뒤 이 함수를 호출한다(읽기 트랜잭션의 요약 조회에서는 `FOR SHARE`).
 * 이 순서를 지키고 `team_subscription`을 `FOR SHARE`로만 읽으면
 * 조직 초대·수락·SSO JIT와 구독 갱신 사이의 잠금 역전 데드락을 피할 수 있다.
 */
import type { PoolClient } from "pg";
import { ORGANIZATION_FREE_POLICY } from "@toonstudio/contracts/production-organization";

import { getAppConfig, type BillingMode } from "../../server/app-config";
import { getSubscriptionTier } from "../team-subscription-billing/team-subscription-pricing";
import type { TeamSubscriptionStatus } from "../team-subscription-billing/team-subscription-billing.store";

interface TeamSubscriptionSeatRow {
  readonly status: TeamSubscriptionStatus;
  readonly tierId: string | null;
  readonly seatCount: number;
}

export type OrganizationMemberLimitSource =
  | "free-policy"
  | "subscription-cancelled"
  | "subscription-none"
  | "subscription-suspended"
  | "subscription-tier"
  | "subscription-seats";

export interface OrganizationMemberLimitResolution {
  readonly limit: number;
  readonly source: OrganizationMemberLimitSource;
  readonly billingMode: BillingMode;
  readonly subscriptionStatus: TeamSubscriptionStatus | "none";
  readonly tierId: string | null;
}

export interface ResolveOrganizationMemberLimitOptions {
  /** 테스트·호출부에서 과금 모드를 명시할 때 전달한다. 생략하면 `AppConfig.billingMode`를 읽는다. */
  readonly billingMode?: BillingMode;
}

/**
 * 조직에 적용되는 구성원 좌석 상한과 판정 근거를 함께 돌려준다.
 *
 * - `billingMode === "free"` 환경 정책에서는 구독 행이 있더라도 무료 조직 정책(50석)을 반환한다.
 * - 유료 모드(`billingMode === "paid"`)에서는:
 *   - 구독 없음 / `cancelled` → `ORGANIZATION_FREE_POLICY.membersPerOrganization` (50)
 *   - `suspended` → `0` (신규 초대·수락·JIT 차단)
 *   - `active` / `past_due` → `tier.seatCap ?? subscription.seatCount`
 */
export async function resolveOrganizationMemberLimitDetail(
  client: PoolClient,
  organizationId: string,
  options: ResolveOrganizationMemberLimitOptions = {},
): Promise<OrganizationMemberLimitResolution> {
  const billingMode = options.billingMode ?? (await getAppConfig(client)).billingMode;
  const result = await client.query<TeamSubscriptionSeatRow>(
    `SELECT status, "tierId", "seatCount"
     FROM team_subscription
     WHERE "organizationId" = $1
     FOR SHARE`,
    [organizationId],
  );
  const subscription = result.rows[0] ?? null;
  const subscriptionStatus = subscription?.status ?? "none";
  const tierId = subscription?.tierId ?? null;

  // 단일 환경 정책 분기: 무료 과금 모드(billingMode === "free")에서는 유료 구독 좌석 한도를 강제하지 않는다.
  if (billingMode === "free") {
    return {
      limit: ORGANIZATION_FREE_POLICY.membersPerOrganization,
      source: "free-policy",
      billingMode,
      subscriptionStatus,
      tierId,
    };
  }

  if (!subscription) {
    return {
      limit: ORGANIZATION_FREE_POLICY.membersPerOrganization,
      source: "subscription-none",
      billingMode,
      subscriptionStatus,
      tierId,
    };
  }
  if (subscription.status === "cancelled") {
    return {
      limit: ORGANIZATION_FREE_POLICY.membersPerOrganization,
      source: "subscription-cancelled",
      billingMode,
      subscriptionStatus,
      tierId,
    };
  }
  if (subscription.status === "suspended") {
    return {
      limit: 0,
      source: "subscription-suspended",
      billingMode,
      subscriptionStatus,
      tierId,
    };
  }
  const tier = tierId ? getSubscriptionTier(tierId) : null;
  if (tier?.seatCap !== null && tier?.seatCap !== undefined) {
    return {
      limit: tier.seatCap,
      source: "subscription-tier",
      billingMode,
      subscriptionStatus,
      tierId,
    };
  }
  return {
    limit: subscription.seatCount,
    source: "subscription-seats",
    billingMode,
    subscriptionStatus,
    tierId,
  };
}

/** 조직의 현재 구성원 좌석 상한 숫자만 돌려주는 편의 함수. */
export async function resolveOrganizationMemberLimit(
  client: PoolClient,
  organizationId: string,
  options: ResolveOrganizationMemberLimitOptions = {},
): Promise<number> {
  const resolution = await resolveOrganizationMemberLimitDetail(client, organizationId, options);
  return resolution.limit;
}
