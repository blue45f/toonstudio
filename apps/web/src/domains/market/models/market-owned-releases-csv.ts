import type { CreatorMarketplaceOwnedRelease } from "@/shared/lib/creator-marketplace-resource-contract";

export type OwnedListingStateFilter = "all" | "listed" | "unlisted" | "hidden";

export function resolveListingStateKey(
  item: CreatorMarketplaceOwnedRelease,
): Exclude<OwnedListingStateFilter, "all"> {
  if (item.packageModeration.state === "hidden") return "hidden";
  return item.delistedAt ? "unlisted" : "listed";
}

export function escapeOwnedReleaseCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildOwnedReleasesCsv(items: readonly CreatorMarketplaceOwnedRelease[]): string {
  const rows: string[][] = [
    ["resourceId", "packageId", "name", "kind", "license", "resourceVersion", "releaseOrdinal", "listingState", "manifestBytes", "createdAt"],
  ];
  for (const item of items) {
    const r = item.resource;
    rows.push([
      r.id,
      r.packageId,
      r.name,
      r.kind,
      r.license,
      r.resourceVersion,
      String(item.releaseOrdinal),
      resolveListingStateKey(item),
      String(r.manifestByteSize),
      r.createdAt,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeOwnedReleaseCsvCell).join(",")).join("\r\n")}`;
}
