import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface CrawlerPolicyCsvRow {
  category: string;
  title: string;
  detail: string;
}

export function parseCrawlerPolicyQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildCrawlerPolicyCsv(
  rows: readonly CrawlerPolicyCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Section", "Item", "Policy Rule"]
      : ["구분", "항목", "수집·권리 원칙"];
  const csvRows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      escapeCsvCell(row.category),
      escapeCsvCell(row.title),
      escapeCsvCell(row.detail),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadCrawlerPolicyCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
