import { randomUUID } from "node:crypto";
import { BadGatewayException, ConflictException, NotFoundException } from "@nestjs/common";
import { and, eq, isNull, isNotNull, or } from "drizzle-orm";
import { isCommerceOrderStatus, type CommerceOrderStatus } from "@toonstudio/contracts/commerce";
import { commerceEntitlements, commerceOrders, db } from "../../platform/database";
import type { SupporterTossPayment } from "../supporter-payment/supporter-toss.provider";
import { assertCommerceStatusTransition } from "./commerce-order-guards";

type CommerceOrderRow = typeof commerceOrders.$inferSelect;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function boundedString(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function assertPaymentMatchesOrder(
  row: CommerceOrderRow,
  payment: SupporterTossPayment,
): CommerceOrderStatus {
  if (
    payment.orderId !== row.orderId
    || payment.totalAmount !== row.amount
    || payment.currency !== "KRW"
    || !payment.paymentKey
    || (row.paymentKey && row.paymentKey !== payment.paymentKey)
  ) {
    throw new BadGatewayException({
      code: "commerce_provider_payload_mismatch",
      message: "결제 공급자 응답과 서버 주문이 일치하지 않아요.",
    });
  }
  if (!isCommerceOrderStatus(payment.status)) {
    throw new BadGatewayException({
      code: "commerce_provider_status_unknown",
      message: "지원하지 않는 결제 상태가 반환됐어요.",
    });
  }
  return payment.status;
}

function isEntitledStatus(status: CommerceOrderStatus, balance: number): boolean {
  return status === "DONE" || (status === "PARTIAL_CANCELED" && balance > 0);
}

async function withLockedOrder(
  id: string,
  work: (transaction: Transaction, row: CommerceOrderRow) => Promise<CommerceOrderRow>,
): Promise<CommerceOrderRow> {
  return db.transaction(async (transaction) => {
    const [row] = await transaction.select().from(commerceOrders)
      .where(eq(commerceOrders.id, id)).limit(1).for("update");
    if (!row) throw new NotFoundException("결제 주문을 찾을 수 없어요.");
    return work(transaction, row);
  });
}

async function ensureEntitlement(
  transaction: Transaction,
  row: CommerceOrderRow,
  newGrant: boolean,
): Promise<void> {
  const now = new Date();
  const sameActiveOrder = and(
    eq(commerceEntitlements.sourceOrderId, row.id),
    isNull(commerceEntitlements.revokedAt),
  );
  await transaction.insert(commerceEntitlements).values({
    id: randomUUID(),
    userId: row.userId,
    productType: row.productType,
    productId: row.productId,
    sourceOrderId: row.id,
    grantedAt: row.approvedAt ?? now,
    revokedAt: null,
    updatedAt: now,
  }).onConflictDoUpdate({
    target: [
      commerceEntitlements.userId,
      commerceEntitlements.productType,
      commerceEntitlements.productId,
    ],
    set: {
      sourceOrderId: row.id,
      grantedAt: row.approvedAt ?? now,
      revokedAt: null,
      updatedAt: now,
    },
    // Active wallet (null source) or other-order grants must never be replaced.
    // Only a newly verified grant may take over a previously revoked entitlement.
    setWhere: newGrant
      ? or(sameActiveOrder, isNotNull(commerceEntitlements.revokedAt))
      : sameActiveOrder,
  });
}

async function revokeEntitlement(transaction: Transaction, row: CommerceOrderRow): Promise<void> {
  const now = new Date();
  await transaction.update(commerceEntitlements).set({
    revokedAt: now,
    updatedAt: now,
  }).where(and(
    eq(commerceEntitlements.userId, row.userId),
    eq(commerceEntitlements.productType, row.productType),
    eq(commerceEntitlements.productId, row.productId),
    eq(commerceEntitlements.sourceOrderId, row.id),
  ));
}

/** Recheck the authenticated replay identity and status before any repair. */
export async function repairCommerceDoneOrder(
  id: string,
  expected: { readonly userId: string; readonly orderId: string; readonly paymentKey: string; readonly amount: number },
): Promise<CommerceOrderRow> {
  return withLockedOrder(id, async (transaction, row) => {
    if (row.userId !== expected.userId || row.orderId !== expected.orderId) {
      throw new NotFoundException({
        code: "commerce_order_not_found", message: "결제 주문을 찾을 수 없어요.",
      });
    }
    if (row.amount !== expected.amount) {
      throw new ConflictException({
        code: "commerce_amount_mismatch", message: "서버 주문 금액과 결제 승인 금액이 일치하지 않아요.",
      });
    }
    if (!row.paymentKey || row.paymentKey !== expected.paymentKey) {
      throw new ConflictException({
        code: "commerce_payment_key_mismatch", message: "주문에 연결된 결제 식별자가 일치하지 않아요.",
      });
    }
    if (row.providerStatus === "DONE") await ensureEntitlement(transaction, row, false);
    return row;
  });
}

/** Local database projection only; provider calls happen outside this transaction. */
export async function applyCommerceVerifiedPayment(
  id: string,
  payment: SupporterTossPayment,
  webhookVerified: boolean,
): Promise<CommerceOrderRow> {
  return withLockedOrder(id, async (transaction, row) => {
    const status = assertPaymentMatchesOrder(row, payment);
    try {
      assertCommerceStatusTransition(row.providerStatus, status);
    } catch {
      return row;
    }
    const balanceAmount = Math.max(
      0,
      Math.min(row.amount, payment.balanceAmount ?? (status === "CANCELED" ? 0 : row.amount)),
    );
    // Equal-status partial-cancel replays must not restore a previous larger balance.
    if (row.providerStatus === status
      && (status === "PARTIAL_CANCELED" || status === "CANCELED")
      && balanceAmount > row.balanceAmount) return row;

    const lastCancel = payment.cancels?.at(-1);
    const incomingCanceledAt = parseDate(lastCancel?.canceledAt)
      ?? (status === "CANCELED" && row.providerStatus !== "CANCELED" ? new Date() : null);
    const canceledAt = incomingCanceledAt && (!row.canceledAt || incomingCanceledAt > row.canceledAt)
      ? incomingCanceledAt
      : row.canceledAt;
    const now = new Date();
    const [updated] = await transaction.update(commerceOrders).set({
      providerStatus: status,
      paymentKey: payment.paymentKey,
      balanceAmount,
      method: boundedString(payment.method, 80),
      receiptUrl: boundedString(payment.receipt?.url, 1_000),
      approvedAt: row.approvedAt ?? parseDate(payment.approvedAt),
      canceledAt,
      webhookVerifiedAt: webhookVerified ? now : row.webhookVerifiedAt,
      updatedAt: now,
    }).where(eq(commerceOrders.id, row.id)).returning();
    if (!updated) throw new Error("commerce_order_update_failed");

    if (isEntitledStatus(status, balanceAmount)) {
      await ensureEntitlement(transaction, updated, !isEntitledStatus(row.providerStatus, row.balanceAmount));
    } else if (status === "CANCELED" || balanceAmount === 0) {
      await revokeEntitlement(transaction, updated);
    }
    return updated;
  });
}
