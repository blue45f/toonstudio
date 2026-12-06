const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const csvRows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      sanitizeCsvCell(row.group),
      sanitizeCsvCell(row.token),
      sanitizeCsvCell(row.label),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadDesignSystemCsv(filename: string, csvContent: string): void {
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
