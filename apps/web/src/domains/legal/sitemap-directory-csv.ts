import type { SITEMAP_DIRECTORY_ENTRIES } from "./site-directory-data";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export type SitemapTierFilter = "all" | "core" | "ecosystem" | "labs";

const VALID_TIERS: readonly SitemapTierFilter[] = ["all", "core", "ecosystem", "labs"];

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseSitemapTierParam(raw: string | null): SitemapTierFilter {
  if (raw && (VALID_TIERS as readonly string[]).includes(raw)) {
    return raw as SitemapTierFilter;
  }
  return "all";
}

export function buildSitemapDirectoryCsv(
  entries: typeof SITEMAP_DIRECTORY_ENTRIES,
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Path", "Title", "Description"]
      : ["경로", "화면 이름", "설명"];
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const entry of entries) {
    rows.push([
      sanitizeCsvCell(entry.href),
      sanitizeCsvCell(locale === "en" ? entry.label.en : entry.label.ko),
      sanitizeCsvCell(locale === "en" ? entry.description.en : entry.description.ko),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadSitemapDirectoryCsv(filename: string, csvContent: string): void {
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
