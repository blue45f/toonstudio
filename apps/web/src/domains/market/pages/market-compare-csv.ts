import type { MarketComparisonRow } from "../models/market-comparison";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeMarketCompareCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseMarketCompareDiffOnlyParam(raw: string | null): boolean {
  return raw === "1" || raw === "true";
}

export function parseMarketCompareRowQueryParam(raw: string | null): string {
  return (raw ?? "").trim().slice(0, 60);
}

export function filterMarketComparisonRows(
  rows: readonly MarketComparisonRow[],
  onlyDiffs: boolean,
  rowQuery: string,
): MarketComparisonRow[] {
  const diffFiltered = onlyDiffs ? rows.filter((row) => row.different) : [...rows];
  const normalized = rowQuery.trim().toLowerCase();
  if (!normalized) return diffFiltered;
  return diffFiltered.filter(
    (row) =>
      row.label.toLowerCase().includes(normalized) ||
      row.values.some((val) => val.toLowerCase().includes(normalized)),
  );
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\\/gu, "\\\\").replace(/\|/gu, "\\|").replace(/\r?\n/gu, " / ");
}

export function buildComparisonMarkdown(
  items: readonly CreatorMarketplaceResourceRecord[],
  rows: readonly MarketComparisonRow[],
  headerLabel: string,
): string {
  const header = `| ${escapeMarkdownCell(headerLabel)} | ${items.map((item) => escapeMarkdownCell(item.name)).join(" | ")} |`;
  const divider = `| --- | ${items.map(() => "---").join(" | ")} |`;
  const body = rows.map(
    (row) =>
      `| ${escapeMarkdownCell(row.label)} | ${row.values.map((val) => escapeMarkdownCell(val)).join(" | ")} |`,
  );
  return [header, divider, ...body].join("\n");
}

export function buildMarketCompareCsv(
  items: readonly CreatorMarketplaceResourceRecord[],
  rows: readonly MarketComparisonRow[],
  headerLabel: string,
): string {
  const header = [headerLabel, ...items.map((item) => item.name)];
  const bodyRows = rows.map((row) => [row.label, ...row.values]);
  const lines = [header, ...bodyRows].map((cols) =>
    cols.map(escapeMarketCompareCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadMarketCompareCsv(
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
