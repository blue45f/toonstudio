import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface SitemapHubCsvRow {
  groupTitle: string;
  title: string;
  description: string;
  href: string;
}

export function parseSitemapHubQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.slice(0, 80);
}

export function parseSitemapHubGroupParam(
  raw: string | null,
  validGroupIds: readonly string[],
): string {
  if (!raw || raw === "all") return "all";
  return validGroupIds.includes(raw) ? raw : "all";
}

export function buildSitemapHubCsv(
  rows: readonly SitemapHubCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Purpose Group", "Feature", "Description", "Path"]
      : ["목적 분류", "기능 이름", "설명", "이동 경로"];
  const csvRows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      escapeCsvCell(row.groupTitle),
      escapeCsvCell(row.title),
      escapeCsvCell(row.description),
      escapeCsvCell(row.href),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadSitemapHubCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
