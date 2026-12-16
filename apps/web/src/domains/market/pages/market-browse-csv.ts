import type { MarketDisplaySortMode } from "../models/market-similar-resources";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapeMarketBrowseCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
}

export function parseMarketBrowseDisplaySortParam(
  raw: string | null,
): MarketDisplaySortMode {
  if (
    raw === "server" ||
    raw === "updatedDesc" ||
    raw === "nameAsc" ||
    raw === "byteSizeAsc" ||
    raw === "entriesDesc" ||
    raw === "commercialSafeFirst" ||
    raw === "relevanceBoost"
  ) {
    return raw;
  }
  return "server";
}

export function buildMarketBrowseShareSearch(
  currentSearch: string,
  displaySort: MarketDisplaySortMode,
): string {
  const params = new URLSearchParams(currentSearch);
  if (displaySort === "server") params.delete("displaySort");
  else params.set("displaySort", displaySort);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function buildMarketBrowseResultsCsv(
  items: readonly CreatorMarketplaceResourceRecord[],
  displaySort: MarketDisplaySortMode,
  isKo: boolean,
): string {
  const header = isKo
    ? ["소재ID", "소재명", "종류", "버전", "배포자", "라이선스", "AI포함", "표시정렬"]
    : ["Resource ID", "Name", "Kind", "Version", "Publisher", "License", "AI Disclosure", "Display Sort"];

  const rows = items.map((item) => [
    item.id,
    item.name ?? item.id,
    item.kind ?? "",
    item.resourceVersion ?? "",
    item.publisher?.name ?? "",
    item.license ?? "",
    item.containsAi === false ? "No-AI" : item.containsAi === true ? "AI" : "",
    displaySort,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeMarketBrowseCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadMarketBrowseCsv(
  filename: string,
  csvContent: string,
): void {
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
