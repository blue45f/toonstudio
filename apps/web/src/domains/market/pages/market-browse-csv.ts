import type { MarketDisplaySortMode } from "../models/market-similar-resources";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeMarketBrowseCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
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
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
