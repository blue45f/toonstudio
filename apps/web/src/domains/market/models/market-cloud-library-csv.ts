import type {
  CreatorMarketplaceCloudLibraryItem,
} from "@/shared/lib/creator-marketplace-cloud-library-contract";

export function hasNewerCatalogRelease(item: CreatorMarketplaceCloudLibraryItem): boolean {
  if (item.catalog.state !== "available") return false;
  const head = item.catalog.head;
  return (
    head.releaseOrdinal > item.addedFrom.releaseOrdinal
    || head.manifestHash !== item.addedFrom.manifestHash
  );
}

export function escapeCloudLibraryCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildCloudLibraryCsv(items: readonly CreatorMarketplaceCloudLibraryItem[]): string {
  const rows: string[][] = [
    ["id", "packageId", "name", "kind", "membership", "addedVersion", "latestCatalogVersion", "newerRelease", "updateState", "addedAt"],
  ];
  for (const entry of items) {
    const head = entry.catalog.state === "available" ? entry.catalog.head : null;
    rows.push([
      entry.id,
      entry.packageId,
      entry.name,
      entry.kind,
      entry.membership,
      entry.addedFrom.resourceVersion,
      head ? head.resourceVersion : "unavailable",
      String(hasNewerCatalogRelease(entry)),
      entry.updateState,
      entry.addedAt,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeCloudLibraryCsvCell).join(",")).join("\r\n")}`;
}
