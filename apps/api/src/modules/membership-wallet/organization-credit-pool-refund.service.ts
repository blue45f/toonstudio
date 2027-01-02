/**
 * organization-credit-pool-refund.service.ts — 확정된 조직 풀 차감의
 * 자동 환불. 개인 지갑 환불과 같은 정책을 따른다: AI 단가 키만,
 * 예약 식별자 기준 멱등, 원래 lot 만료 승계(지났으면 90일).
 * 환불은 개인 지갑이 아니라 같은 조직 풀에 refund lot으로 돌아간다.
 */
import { randomUUID } from "node:crypto";

import { Inject, Injectable, Optional } from "@nestjs/common";

import { dbPool } from "../../platform/database";
import { asInt, requireUserId } from "./membership-wallet-service-helpers";
import {
  ORGANIZATION_CREDIT_POOL_DB,
  requiredId,
  type PoolLike,
  type Queryable,
} from "./organization-credit-pool-types";
import {
  isAutoRefundableCreditFeature,
  studioCreditRefundExpiry,
  studioCreditRefundSourceKey,
  type StudioCreditRefundResult,
} from "./studio-credit-refund";

interface ReservationRow {
  id: string;
  feature_key: string | null;
  captured_amount: string | number;
  status: string;
}

@Injectable()
export class OrganizationCreditPoolRefundService {
  private readonly pool: PoolLike;

  constructor(
    @Optional()
    @Inject(ORGANIZATION_CREDIT_POOL_DB)
    pool?: PoolLike,
  ) {
    this.pool = pool ?? (dbPool as unknown as PoolLike);
  }

  async refundCaptured(input: {
    organizationId: unknown;
    userId: string | undefined;
    idempotencyKey: unknown;
    reason: string;
    metadata?: Record<string, unknown>;
    now?: Date;
  }): Promise<StudioCreditRefundResult> {
    const organizationId = requiredId(input.organizationId, "조직");
    const userId = requireUserId(input.userId);
    const idempotencyKey = requiredId(input.idempotencyKey, "지출 요청");
    const now = input.now ?? new Date();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await this.refundInTransaction(client, {
        organizationId,
        userId,
        idempotencyKey,
        reason: input.reason.slice(0, 300),
        metadata: input.metadata,
        now,
      });
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async refundInTransaction(
    client: Queryable,
    input: {
      organizationId: string;
      userId: string;
      idempotencyKey: string;
      reason: string;
      metadata?: Record<string, unknown>;
      now: Date;
    },
  ): Promise<StudioCreditRefundResult> {
    const found = await client.query<ReservationRow>(
      `SELECT id, feature_key, captured_amount, status
       FROM organization_credit_reservation
       WHERE organization_id = $1 AND user_id = $2 AND idempotency_key = $3
       FOR UPDATE`,
      [input.organizationId, input.userId, input.idempotencyKey],
    );
    const reservation = found.rows[0];
    if (!reservation) {
      return { status: "not_found", refunded: false, amount: 0 };
    }
    if (!isAutoRefundableCreditFeature(reservation.feature_key)) {
      return {
        status: "not_ai_feature",
        refunded: false,
        amount: 0,
        reservationId: reservation.id,
      };
    }
    const amount = asInt(reservation.captured_amount);
    if (
      reservation.status !== "captured"
      || !Number.isSafeInteger(amount)
      || amount <= 0
    ) {
      return {
        status: "not_captured",
        refunded: false,
        amount: 0,
        reservationId: reservation.id,
      };
    }
    const sourceKey = studioCreditRefundSourceKey(reservation.id);
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM organization_credit_lot
       WHERE organization_id = $1 AND source_key = $2`,
      [input.organizationId, sourceKey],
    );
    if (existing.rows[0]) {
      return {
        status: "already_refunded",
        refunded: false,
        amount,
        reservationId: reservation.id,
      };
    }
    const lots = await client.query<{ expires_at: Date | string | null }>(
      `SELECT lot.expires_at
       FROM organization_credit_reservation_lot allocation
       JOIN organization_credit_lot lot ON lot.id = allocation.lot_id
       WHERE allocation.reservation_id = $1
         AND allocation.captured_amount > 0`,
      [reservation.id],
    );
    const expiresAt = studioCreditRefundExpiry(
      lots.rows.map((lot) => (
        lot.expires_at === null ? null : new Date(lot.expires_at)
      )),
      input.now,
    );
    await client.query(
      `INSERT INTO organization_credit_account (organization_id) VALUES ($1)
       ON CONFLICT (organization_id) DO NOTHING`,
      [input.organizationId],
    );
    const account = await client.query<{
      available_amount: string | number;
      reserved_amount: string | number;
    }>(
      `SELECT available_amount, reserved_amount
       FROM organization_credit_account
       WHERE organization_id = $1 FOR UPDATE`,
      [input.organizationId],
    );
    const availableAfter = asInt(account.rows[0]!.available_amount) + amount;
    const reservedAfter = asInt(account.rows[0]!.reserved_amount);
    await client.query(
      `INSERT INTO organization_credit_lot
         (id, organization_id, source, source_key, granted_amount,
          remaining_amount, expires_at, created_by, reason, created_at)
       VALUES ($1, $2, 'refund', $3, $4, $4, $5, NULL, $6, $7)`,
      [
        randomUUID(),
        input.organizationId,
        sourceKey,
        amount,
        expiresAt,
        input.reason,
        input.now,
      ],
    );
    await client.query(
      `UPDATE organization_credit_account
       SET available_amount = $2,
           lifetime_granted = lifetime_granted + $3,
           updated_at = $4
       WHERE organization_id = $1`,
      [input.organizationId, availableAfter, amount, input.now],
    );
    await client.query(
      `INSERT INTO organization_credit_ledger
         (organization_id, user_id, kind, amount, available_after,
          reserved_after, reference, metadata)
       VALUES ($1, $2, 'grant', $3, $4, $5, $6, $7::jsonb)`,
      [
        input.organizationId,
        input.userId,
        amount,
        availableAfter,
        reservedAfter,
        sourceKey,
        JSON.stringify({
          source: "refund",
          reason: input.reason,
          refundedReservationId: reservation.id,
          refundedFeatureKey: reservation.feature_key,
          ...(typeof input.metadata?.studio3dJobId === "string"
            ? { studio3dJobId: input.metadata.studio3dJobId.slice(0, 200) }
            : {}),
        }),
      ],
    );
    return {
      status: "refunded",
      refunded: true,
      amount,
      reservationId: reservation.id,
    };
  }
}
