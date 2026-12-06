const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const csvRows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      sanitizeCsvCell(row.id),
      sanitizeCsvCell(row.title),
      sanitizeCsvCell(row.description),
      sanitizeCsvCell(row.links),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadSupportPathsCsv(filename: string, csvContent: string): void {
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
