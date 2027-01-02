import { ConflictException } from "@nestjs/common";

import type { CommerceOrderStatus } from "@toonstudio/contracts/commerce";

/**
 * 같은 생성 멱등키로 다른 상품 주문을 만들려 하면 거부한다.
 * 키만으로 기존 주문을 돌려주면 저렴한 상품 주문이 비싼 상품 결제로 둔갑할 수 있다.
 */
export function assertCommerceCreateKeyMatchesProduct(
  existing: { productId: string; resourceId: string | null },
  product: { productId: string; resourceId: string },
): void {
  if (existing.productId !== product.productId || existing.resourceId !== product.resourceId) {
    throw new ConflictException({
      code: "commerce_create_idempotency_mismatch",
      message: "같은 요청 식별자로 다른 상품 주문이 이미 있어요. 새 요청으로 다시 시도해 주세요.",
    });
  }
}

const TERMINAL_STATUSES: ReadonlySet<CommerceOrderStatus> = new Set([
  "DONE",
  "CANCELED",
  "PARTIAL_CANCELED",
  "ABORTED",
  "EXPIRED",
]);

/**
 * 오래된 webhook·조회 결과가 확정된 주문 상태를 뒤로 되돌리지 못하게 한다.
 * DONE 이후에는 취소 계열 전이만 허용한다.
 */
export function assertCommerceStatusTransition(
  current: CommerceOrderStatus,
  next: CommerceOrderStatus,
): void {
  if (current === next) return;
  if (!TERMINAL_STATUSES.has(current)) return;
  const allowedFromDone = current === "DONE"
    && (next === "CANCELED" || next === "PARTIAL_CANCELED");
  const allowedFromPartial = current === "PARTIAL_CANCELED" && next === "CANCELED";
  if (!allowedFromDone && !allowedFromPartial) {
    throw new ConflictException({
      code: "commerce_status_regression",
      message: "이미 확정된 결제 상태를 이전 상태로 되돌릴 수 없어요.",
    });
  }
}
