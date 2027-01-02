import type { commerceOrders } from "../../platform/database/schema/commerce.schema";
import { creatorMarketplaceLibraryItems } from "../../platform/database/creator-marketplace-library.schema";

type CommerceOrderRow = typeof commerceOrders.$inferSelect;

export const LIBRARY_CONSUMPTION_FIELDS = {
  publisherId: creatorMarketplaceLibraryItems.publisherId,
  packageId: creatorMarketplaceLibraryItems.packageId,
  addedFromReleaseId: creatorMarketplaceLibraryItems.addedFromReleaseId,
  lastConfirmedReleaseId: creatorMarketplaceLibraryItems.lastConfirmedReleaseId,
  addedAt: creatorMarketplaceLibraryItems.addedAt,
  archivedAt: creatorMarketplaceLibraryItems.archivedAt,
  lastConfirmedAt: creatorMarketplaceLibraryItems.lastConfirmedAt,
  updatedAt: creatorMarketplaceLibraryItems.updatedAt,
} as const;

type LibraryConsumptionItem = Pick<
  typeof creatorMarketplaceLibraryItems.$inferSelect,
  keyof typeof LIBRARY_CONSUMPTION_FIELDS
>;

export function isOrderConsumedInLibrary(row: Pick<CommerceOrderRow, "productId" | "resourceId" | "approvedAt" | "createdAt">, items: readonly LibraryConsumptionItem[]): boolean {
  const slashIdx = row.productId.indexOf("/");
  const publisherId = slashIdx > 0 && slashIdx < row.productId.length - 1 ? row.productId.slice(0, slashIdx) : null;
  const packageId = publisherId ? row.productId.slice(slashIdx + 1) : null;
  const purchasedAt = (row.approvedAt ?? row.createdAt).getTime();
  return items.some((item) => (
    (publisherId !== null && item.publisherId === publisherId && item.packageId === packageId)
    || (Boolean(row.resourceId) && (item.addedFromReleaseId === row.resourceId || item.lastConfirmedReleaseId === row.resourceId))
  ) && (
    item.addedAt.getTime() >= purchasedAt
    || (item.lastConfirmedAt !== null && item.lastConfirmedAt.getTime() >= purchasedAt)
    || (item.archivedAt === null && item.updatedAt.getTime() >= purchasedAt)
  ));
}
