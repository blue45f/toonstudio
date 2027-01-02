import { ConflictException } from "@nestjs/common";
import type { PoolClient } from "pg";

import type { CreditFeatureKey, WalletAsset } from "@toonstudio/contracts/membership-wallet";

import { asInt, kstDayBounds } from "./membership-wallet-service-helpers";

/** 호출자의 계정 잠금과 거래 안에서 AI 생성의 일일 공정사용 한도를 확인한다. */
export async function enforceStudioGenerationDailyLimit(
  client: Pick<PoolClient, "query">,
  input: { asset: WalletAsset; featureKey?: CreditFeatureKey | null; dailyLimit?: number },
  accountId: string,
  amountToReserve: number,
): Promise<void> {
  // 일일 한도는 AI 생성 공정사용 한도다. 구매한 크레딧으로 소재를 사는
  // 마켓 구매는 한도 검사와 사용량 집계 모두에서 제외한다.
  if (
    input.asset === "studio_credit"
    && input.featureKey !== "market.purchase"
    && Number.isSafeInteger(input.dailyLimit)
    && Number(input.dailyLimit) > 0
  ) {
    const { start, end } = kstDayBounds();
    const daily = await client.query<{ used: string | number }>(
      `SELECT COALESCE(SUM(
           CASE
             WHEN status = 'reserved' THEN "requestedAmount"
             WHEN status = 'captured' THEN "capturedAmount"
             ELSE 0
           END
         ), 0)::bigint AS used
       FROM wallet_reservation
       WHERE "accountId" = $1
         AND "featureKey" IS DISTINCT FROM 'market.purchase'
         AND "createdAt" >= $2
         AND "createdAt" < $3
         AND NOT EXISTS (SELECT 1 FROM wallet_ledger_entry refund_entry WHERE refund_entry."accountId" = wallet_reservation."accountId" AND refund_entry."entryType" = 'refund' AND refund_entry."referenceKey" = wallet_reservation.id)`,
      [accountId, start, end],
    );
    const used = asInt(daily.rows[0]?.used ?? 0);
    const dailyLimit = Number(input.dailyLimit);
    if (used + amountToReserve > dailyLimit) {
      throw new ConflictException({
        code: "studio_credit_daily_limit_exceeded",
        dailyLimit,
        used,
        requested: amountToReserve,
        remaining: Math.max(0, dailyLimit - used),
        nextResetAt: end.toISOString(),
        message: "오늘 사용할 수 있는 Studio Credit 한도를 초과했어요.",
      });
    }
  }
}
