import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface AboutCsvRow {
  category: string;
  title: string;
  detail: string;
  href: string;
}

export function parseAboutQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function parseAboutRoleParam(raw: string | null, validHrefs: readonly string[]): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  return validHrefs.includes(trimmed) ? trimmed : "";
}

export function buildAboutOverviewCsv(
  rows: readonly AboutCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Category", "Title", "Description", "Path"]
      : ["구분", "항목명", "핵심 설명", "이동 경로"];
  const csvRows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      escapeCsvCell(row.category),
      escapeCsvCell(row.title),
      escapeCsvCell(row.detail),
      escapeCsvCell(row.href),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadAboutOverviewCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
