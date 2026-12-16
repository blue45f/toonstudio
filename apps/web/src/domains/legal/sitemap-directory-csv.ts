import type { SITEMAP_DIRECTORY_ENTRIES } from "./site-directory-data";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type SitemapTierFilter = "all" | "core" | "ecosystem" | "labs";

const VALID_TIERS: readonly SitemapTierFilter[] = ["all", "core", "ecosystem", "labs"];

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
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const entry of entries) {
    rows.push([
      escapeCsvCell(entry.href),
      escapeCsvCell(locale === "en" ? entry.label.en : entry.label.ko),
      escapeCsvCell(locale === "en" ? entry.description.en : entry.description.ko),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadSitemapDirectoryCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
