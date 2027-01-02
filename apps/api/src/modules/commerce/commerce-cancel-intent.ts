import { randomUUID } from "node:crypto";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { commerceOrders, db } from "../../platform/database";

type Order = typeof commerceOrders.$inferSelect;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Persist the first exact cancellation request before any provider call.
 * A retry reuses the persisted reason and key; no network in SQL transaction. */
export function claimCommerceCancellation(
  snapshot: Order, reason: string, buyerRequest: boolean,
  hasConsumed: (row: Order, transaction: Transaction) => Promise<boolean>,
): Promise<Order> {
  return db.transaction(async (transaction) => {
    const [row] = await transaction.select().from(commerceOrders)
      .where(eq(commerceOrders.id, snapshot.id)).limit(1).for("update");
    if (!row) throw new NotFoundException("결제 주문을 찾을 수 없어요.");
    if (row.userId !== snapshot.userId || row.orderId !== snapshot.orderId
      || row.productType !== snapshot.productType || row.productId !== snapshot.productId
      || row.resourceId !== snapshot.resourceId || row.provider !== snapshot.provider
      || row.providerMode !== snapshot.providerMode || row.amount !== snapshot.amount
      || row.currency !== snapshot.currency || row.paymentKey !== snapshot.paymentKey) {
      throw new ConflictException("결제 주문 정보가 변경됐어요. 다시 확인해 주세요.");
    }
    if (row.providerStatus === "CANCELED") return row;
    if (row.providerStatus !== "DONE" && (buyerRequest || row.providerStatus !== "PARTIAL_CANCELED")) {
      throw new ConflictException("승인 완료된 결제만 취소할 수 있어요.");
    }
    if (!row.paymentKey) throw new ConflictException("결제 공급자 키가 없어요.");
    if (!Number.isSafeInteger(row.balanceAmount) || row.balanceAmount <= 0 || row.balanceAmount > row.amount) {
      throw new ConflictException("취소 가능한 결제 잔액을 확인할 수 없어요.");
    }
    if (buyerRequest && await hasConsumed(row, transaction)) {
      throw new ConflictException({
        code: "commerce_order_already_consumed",
        message: "이미 내 라이브러리에 추가해 사용한 상품은 직접 취소할 수 없어요.",
      });
    }
    if (row.cancelIdempotencyKey) {
      if (!row.cancelReason.trim() || row.cancelReason.length > 200) {
        throw new ConflictException("기존 취소 요청을 확인할 수 없어요. 관리자 대조가 필요해요.");
      }
      return row;
    }
    if (row.cancelReason || !reason.trim() || reason.length > 200) {
      throw new ConflictException("취소 요청 정보를 확인할 수 없어요.");
    }
    const key = randomUUID();
    const [persisted] = await transaction.update(commerceOrders).set({
      cancelIdempotencyKey: key, cancelReason: reason, updatedAt: new Date(),
    }).where(eq(commerceOrders.id, row.id)).returning();
    if (!persisted || persisted.cancelIdempotencyKey !== key || persisted.cancelReason !== reason) {
      throw new ConflictException("취소 요청을 저장하지 못했어요.");
    }
    return persisted;
  });
}
