const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const csvRows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      sanitizeCsvCell(row.category),
      sanitizeCsvCell(row.title),
      sanitizeCsvCell(row.detail),
      sanitizeCsvCell(row.href),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadAboutOverviewCsv(filename: string, csvContent: string): void {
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
