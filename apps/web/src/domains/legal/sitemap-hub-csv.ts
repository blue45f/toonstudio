const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const csvRows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      sanitizeCsvCell(row.groupTitle),
      sanitizeCsvCell(row.title),
      sanitizeCsvCell(row.description),
      sanitizeCsvCell(row.href),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadSitemapHubCsv(filename: string, csvContent: string): void {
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
