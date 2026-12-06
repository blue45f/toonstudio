const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const csvRows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      sanitizeCsvCell(row.id),
      sanitizeCsvCell(row.label),
      sanitizeCsvCell(row.summary),
      sanitizeCsvCell(row.href),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadBusinessInquiryCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
