import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface BusinessInquiryPathCsvRow {
  id: string;
  label: string;
  summary: string;
  href: string;
}

export function parseBusinessQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildBusinessInquiryPathsCsv(
  rows: readonly BusinessInquiryPathCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Type ID", "Inquiry Path", "Description", "Direct Path"]
      : ["유형 ID", "문의 경로", "안내 설명", "직접 경로"];
  const csvRows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      escapeCsvCell(row.id),
      escapeCsvCell(row.label),
      escapeCsvCell(row.summary),
      escapeCsvCell(row.href),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadBusinessInquiryCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
