import { dbPool } from "../platform/database";

/**
 * 계정 삭제 사전 조건.
 *
 * 분류표(docs/operations/account-deletion-classification.md, 초안)의
 * 공유·조직 항목을 집행한다. 다른 구성원이 있는 조직의 대표, 판매 중인
 * 마켓 상품, 미정산 잔액은 정리·이전 전에는 탈퇴를 막는다. 혼자 쓰는
 * 조직과 개인 크레딧 잔액은 막지 않고 경고로만 알린다. 옮길 상대가 없는
 * 조직까지 막으면 탈퇴 자체가 불가능해지기 때문이다.
 * 제공자 연동 해지 웹훅처럼 외부에서 시작된 삭제는 이 검사를 거치지 않는다.
 */

export type AccountDeletionBlockerCode =
  | "organization_owner"
  | "published_market_assets"
  | "unsettled_settlement";
export type AccountDeletionWarningCode =
  | "sole_member_organization"
  | "wallet_balance";

export interface AccountDeletionReadinessItem<Code extends string> {
  readonly code: Code;
  readonly count: number;
  readonly message: string;
}

export interface AccountDeletionReadiness {
  readonly ready: boolean;
  readonly blockers: readonly AccountDeletionReadinessItem<AccountDeletionBlockerCode>[];
  readonly warnings: readonly AccountDeletionReadinessItem<AccountDeletionWarningCode>[];
}

export interface AccountDeletionReadinessCounts {
  readonly ownedOrganizationsWithMembers: number;
  readonly soleMemberOrganizations: number;
  readonly publishedMarketAssets: number;
  readonly unsettledSettlements: number;
  readonly walletBalance: number;
}

export function evaluateAccountDeletionReadiness(
  counts: AccountDeletionReadinessCounts,
): AccountDeletionReadiness {
  const blockers: AccountDeletionReadinessItem<AccountDeletionBlockerCode>[] = [];
  if (counts.ownedOrganizationsWithMembers > 0) {
    blockers.push({
      code: "organization_owner",
      count: counts.ownedOrganizationsWithMembers,
      message: `다른 구성원이 있는 조직 ${counts.ownedOrganizationsWithMembers}개의 대표예요. 대표를 넘긴 뒤 탈퇴해 주세요.`,
    });
  }
  if (counts.publishedMarketAssets > 0) {
    blockers.push({
      code: "published_market_assets",
      count: counts.publishedMarketAssets,
      message: `판매 중인 마켓 상품이 ${counts.publishedMarketAssets}개 있어요. 판매를 내린 뒤 탈퇴해 주세요.`,
    });
  }
  if (counts.unsettledSettlements > 0) {
    blockers.push({
      code: "unsettled_settlement",
      count: counts.unsettledSettlements,
      message: `아직 정산되지 않은 판매 대금이 ${counts.unsettledSettlements}건 있어요. 정산이 끝난 뒤 탈퇴해 주세요.`,
    });
  }
  const warnings: AccountDeletionReadinessItem<AccountDeletionWarningCode>[] = [];
  if (counts.soleMemberOrganizations > 0) {
    warnings.push({
      code: "sole_member_organization",
      count: counts.soleMemberOrganizations,
      message: `혼자 쓰는 조직 ${counts.soleMemberOrganizations}개는 탈퇴 뒤 파기 단계에서 정리돼요.`,
    });
  }
  if (counts.walletBalance > 0) {
    warnings.push({
      code: "wallet_balance",
      count: counts.walletBalance,
      message: `남은 크레딧 ${counts.walletBalance.toLocaleString("ko-KR")}개는 탈퇴하면 쓸 수 없어요.`,
    });
  }
  return { ready: blockers.length === 0, blockers, warnings };
}

type Query = <T extends Record<string, unknown>>(text: string, params: readonly unknown[]) => Promise<{ rows: T[] }>;

async function countIfTableExists(
  query: Query,
  table: string,
  sql: string,
  userId: string,
): Promise<number> {
  const exists = await query<{ present: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS present`,
    [`public.${table}`],
  );
  if (!exists.rows[0]?.present) return 0;
  const result = await query<{ count: string | number }>(sql, [userId]);
  const count = Number(result.rows[0]?.count ?? 0);
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

export async function loadAccountDeletionReadiness(
  userId: string,
  query: Query = async <T extends Record<string, unknown>>(
    text: string,
    params: readonly unknown[],
  ) => dbPool.query<T>(text, [...params]),
): Promise<AccountDeletionReadiness> {
  const [
    ownedOrganizationsWithMembers,
    soleMemberOrganizations,
    publishedMarketAssets,
    unsettledSettlements,
    walletBalance,
  ] = await Promise.all([
    countIfTableExists(query, "production_organization", `
      SELECT count(*)::int AS count
      FROM production_organization organization
      WHERE organization.owner_user_id = $1
        AND EXISTS (
          SELECT 1 FROM production_organization_member member
          WHERE member.organization_id = organization.id
            AND member.user_id <> $1
        )`, userId),
    countIfTableExists(query, "production_organization", `
      SELECT count(*)::int AS count
      FROM production_organization organization
      WHERE organization.owner_user_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM production_organization_member member
          WHERE member.organization_id = organization.id
            AND member.user_id <> $1
        )`, userId),
    countIfTableExists(query, "creator_asset", `
      SELECT count(*)::int AS count
      FROM creator_asset
      WHERE "userId" = $1 AND hidden = false
        AND "moderationStatus" = 'published'`, userId),
    countIfTableExists(query, "marketplace_seller_settlement", `
      SELECT count(*)::int AS count
      FROM marketplace_seller_settlement
      WHERE "sellerId" = $1 AND status <> 'paid' AND "netAmountKrw" > 0`, userId),
    countIfTableExists(query, "wallet_account", `
      SELECT COALESCE(SUM("availableAmount"), 0)::bigint AS count
      FROM wallet_account WHERE "userId" = $1`, userId),
  ]);
  return evaluateAccountDeletionReadiness({
    ownedOrganizationsWithMembers,
    soleMemberOrganizations,
    publishedMarketAssets,
    unsettledSettlements,
    walletBalance,
  });
}
