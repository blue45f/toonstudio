import { type CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

export function escapeStorefrontCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildStorefrontCatalogCsv(
  publisherId: string,
  publisherName: string,
  items: readonly CreatorMarketplaceResourceRecord[],
): string {
  const rows: string[][] = [
    ["publisherId", "publisherName", "resourceId", "packageId", "name", "kind", "license", "containsAi", "resourceVersion", "minimumStudioVersion", "updatedAt"],
  ];
  for (const item of items) {
    rows.push([
      publisherId,
      publisherName,
      item.id,
      item.packageId,
      item.name,
      item.kind,
      item.license,
      String(item.containsAi),
      item.resourceVersion,
      item.minimumStudioVersion,
      item.updatedAt,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeStorefrontCsvCell).join(",")).join("\r\n")}`;
}
