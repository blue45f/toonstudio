import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface SupportPathCsvRow {
  id: string;
  title: string;
  description: string;
  links: string;
}

export function parseSupportQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.slice(0, 120);
}

export function buildSupportPathsCsv(
  rows: readonly SupportPathCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Path ID", "Topic", "Troubleshooting Scope", "Direct Screens"]
      : ["식별자", "해결 주제", "안내 범위", "바로가기 경로"];
  const csvRows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      escapeCsvCell(row.id),
      escapeCsvCell(row.title),
      escapeCsvCell(row.description),
      escapeCsvCell(row.links),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadSupportPathsCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
