import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function parseAccessibilityQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildAccessibilityPrinciplesCsv(
  items: readonly (readonly [string, string])[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en" ? ["Order", "Principle", "Support Scope"] : ["순번", "접근성 원칙", "지원 범위"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  items.forEach(([title, body], idx) => {
    rows.push([
      escapeCsvCell(idx + 1),
      escapeCsvCell(title),
      escapeCsvCell(body),
    ]);
  });

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadAccessibilityCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
