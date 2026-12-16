import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface DesignTokenCsvRow {
  group: string;
  token: string;
  label: string;
}

export function parseDesignTokenQuery(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("q");
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildDesignTokensCsv(rows: readonly DesignTokenCsvRow[]): string {
  const headers = ["토큰 그룹", "CSS 변수", "역할 설명"];
  const csvRows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      escapeCsvCell(row.group),
      escapeCsvCell(row.token),
      escapeCsvCell(row.label),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadDesignSystemCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
