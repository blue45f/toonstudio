/**
 * studio-credit-refund.service.ts — 확정된 AI 크레딧 예약의 자동 환불
 * 라이브 배선. 판정·멱등·만료 계산은 studio-credit-refund.ts(순수)가
 * 맡고, 이 서비스는 예약 조회와 환불 lot 적립만 연결한다.
 *
 * 적립은 지갑 서비스의 공개 경로(`grantAsset`, studio_credit)를 쓴다.
 * source는 `refund`, 원장 entryType도 `refund`로 남겨 사용 내역에서
 * 환불로 보인다. 관리자 신원을 빌리지 않는다.
 */
import { Inject, Injectable, Optional } from "@nestjs/common";

import { dbPool } from "../../platform/database";
import { MembershipWalletService } from "./membership-wallet.service";
import { OrganizationCreditPoolRefundService } from "./organization-credit-pool-refund.service";
import {
  STUDIO_CREDIT_REFUND_SOURCE,
  refundCapturedStudioCredit,
  type CapturedStudioCreditReservation,
  type StudioCreditRefundResult,
} from "./studio-credit-refund";

interface ReservationLookupRow {
  id: string;
  userId: string;
  featureKey: string | null;
  capturedAmount: string | number;
  status: string;
}

@Injectable()
export class StudioCreditRefundService {
  constructor(
    @Inject(MembershipWalletService)
    private readonly wallet: MembershipWalletService,
    @Optional()
    @Inject(OrganizationCreditPoolRefundService)
    private readonly organizationPoolRefund?: OrganizationCreditPoolRefundService,
  ) {}

  async refundCapturedStudioCredit(input: {
    userId: string;
    idempotencyKey: string;
    reason: string;
    metadata?: Record<string, unknown>;
    organizationId?: string;
  }): Promise<StudioCreditRefundResult> {
    if (input.organizationId) {
      if (!this.organizationPoolRefund) {
        throw new Error("organization_pool_refund_unavailable");
      }
      return this.organizationPoolRefund.refundCaptured({
        organizationId: input.organizationId,
        userId: input.userId,
        idempotencyKey: input.idempotencyKey,
        reason: input.reason,
        metadata: input.metadata,
      });
    }
    return refundCapturedStudioCredit(
      {
        findReservation: (lookup) => this.#findReservation(lookup),
        grantRefund: async (grant) => {
          const result = await this.wallet.grantAsset({
            userId: grant.userId,
            asset: "studio_credit",
            amount: grant.amount,
            source: STUDIO_CREDIT_REFUND_SOURCE,
            sourceKey: grant.sourceKey,
            sourceRef: grant.sourceRef,
            expiresAt: grant.expiresAt,
            reason: grant.reason,
            metadata: grant.metadata,
            entryType: "refund",
          });
          return { granted: result.granted };
        },
      },
      input,
    );
  }

  async #findReservation(input: {
    userId: string;
    idempotencyKey: string;
  }): Promise<CapturedStudioCreditReservation | null> {
    const result = await dbPool.query<ReservationLookupRow>(
      `SELECT id, "userId", "featureKey", "capturedAmount", status
       FROM wallet_reservation
       WHERE "userId" = $1 AND "idempotencyKey" = $2`,
      [input.userId, input.idempotencyKey],
    );
    const row = result.rows[0];
    if (!row) return null;
    const lots = await dbPool.query<{ expiresAt: Date | null }>(
      `SELECT wl."expiresAt" AS "expiresAt"
       FROM wallet_reservation_allocation wra
       JOIN wallet_lot wl ON wl.id = wra."lotId"
       WHERE wra."reservationId" = $1 AND wra."capturedAmount" > 0`,
      [row.id],
    );
    return {
      id: row.id,
      userId: row.userId,
      featureKey: row.featureKey,
      capturedAmount: Number(row.capturedAmount),
      status: row.status,
      lotExpiresAt: lots.rows.map((lot) =>
        lot.expiresAt === null ? null : new Date(lot.expiresAt),
      ),
    };
  }
}
