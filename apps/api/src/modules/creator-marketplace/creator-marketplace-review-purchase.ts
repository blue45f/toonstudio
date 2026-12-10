import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { db } from "../../platform/database";
import {
  commerceEntitlements,
  commerceOrders,
} from "../../platform/database/schema/commerce.schema";

import { creatorMarketplaceCatalogProductId } from "./creator-marketplace-catalog-metrics";

interface ReviewPurchaseIdentity {
  readonly publisherId: string;
  readonly packageId: string;
}

export interface MarketplaceReviewPurchaseEvidence {
  readonly entitlement: {
    readonly userId: string;
    readonly productType: string;
    readonly productId: string;
    readonly sourceOrderId: string | null;
    readonly revokedAt: Date | null;
  };
  readonly order: {
    readonly id: string;
    readonly userId: string;
    readonly productType: string;
    readonly productId: string;
    readonly provider: string;
    readonly providerMode: string;
    readonly providerStatus: string;
    readonly paymentKeyPresent: boolean;
    readonly amount: number;
    readonly balanceAmount: number;
    readonly currency: string;
    readonly approvedAt: Date | null;
    readonly canceledAt: Date | null;
  };
}

/** 소장·설치 자격과 분리하여 현재 유효한 실제 유료 주문만 인증한다. */
export function isVerifiedMarketplaceReviewPurchase(
  evidence: MarketplaceReviewPurchaseEvidence,
  identity: ReviewPurchaseIdentity,
): boolean {
  const { entitlement, order } = evidence;
  const productId = creatorMarketplaceCatalogProductId(identity.publisherId, identity.packageId);
  return entitlement.userId.length > 0
    && entitlement.userId !== identity.publisherId
    && entitlement.userId === order.userId
    && entitlement.sourceOrderId !== null
    && entitlement.sourceOrderId.length > 0
    && entitlement.sourceOrderId === order.id
    && entitlement.productType === "market-resource"
    && order.productType === "market-resource"
    && entitlement.productId === productId
    && order.productId === productId
    && entitlement.revokedAt === null
    && order.provider === "toss"
    && order.providerMode === "live"
    && order.providerStatus === "DONE"
    && order.paymentKeyPresent === true
    && Number.isSafeInteger(order.amount)
    && order.amount > 0
    && Number.isSafeInteger(order.balanceAmount)
    && order.balanceAmount === order.amount
    && order.currency === "KRW"
    && order.approvedAt instanceof Date
    && Number.isFinite(order.approvedAt.getTime())
    && order.canceledAt === null;
}

/** 공개된 리뷰 작성자만 일괄 확인하며 주문 식별자·금액·결제키는 응답에 싣지 않는다. */
export async function loadVerifiedMarketplaceReviewAuthors(
  identity: ReviewPurchaseIdentity,
  reviewerIds: readonly string[],
): Promise<ReadonlySet<string>> {
  const authorIds = [...new Set(reviewerIds)]
    .filter((id) => id.length > 0 && id !== identity.publisherId);
  if (authorIds.length === 0) return new Set<string>();

  const productId = creatorMarketplaceCatalogProductId(identity.publisherId, identity.packageId);
  const rows = await db
    .select({
      entitlement: {
        userId: commerceEntitlements.userId,
        productType: commerceEntitlements.productType,
        productId: commerceEntitlements.productId,
        sourceOrderId: commerceEntitlements.sourceOrderId,
        revokedAt: commerceEntitlements.revokedAt,
      },
      order: {
        id: commerceOrders.id,
        userId: commerceOrders.userId,
        productType: commerceOrders.productType,
        productId: commerceOrders.productId,
        provider: commerceOrders.provider,
        providerMode: commerceOrders.providerMode,
        providerStatus: commerceOrders.providerStatus,
        paymentKeyPresent: sql<boolean>`coalesce(length(trim(${commerceOrders.paymentKey})), 0) > 0`,
        amount: commerceOrders.amount,
        balanceAmount: commerceOrders.balanceAmount,
        currency: commerceOrders.currency,
        approvedAt: commerceOrders.approvedAt,
        canceledAt: commerceOrders.canceledAt,
      },
    })
    .from(commerceEntitlements)
    .innerJoin(commerceOrders, eq(commerceEntitlements.sourceOrderId, commerceOrders.id))
    .where(and(
      inArray(commerceEntitlements.userId, authorIds),
      eq(commerceEntitlements.productType, "market-resource"),
      eq(commerceEntitlements.productId, productId),
      isNull(commerceEntitlements.revokedAt),
      eq(commerceOrders.userId, commerceEntitlements.userId),
      eq(commerceOrders.productType, commerceEntitlements.productType),
      eq(commerceOrders.productId, commerceEntitlements.productId),
    ));

  const requestedAuthors = new Set(authorIds);
  return new Set(rows
    .filter((row) => requestedAuthors.has(row.entitlement.userId)
      && isVerifiedMarketplaceReviewPurchase(row, identity))
    .map((row) => row.entitlement.userId));
}
