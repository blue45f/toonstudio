import type { EngineeringAtlasEntry } from "./engineering-atlas-types";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapeEngineeringAtlasCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildEngineeringAtlasCsv(
  entries: readonly EngineeringAtlasEntry[],
  locale: string,
): string {
  const header =
    locale === "en"
      ? ["ID", "Category", "Technology", "Title", "Status", "Tagline", "Stack", "ReviewedAt"]
      : ["식별자", "분야", "기술명", "제목", "상태", "한줄정의", "관련기술", "검토일"];

  const rows = entries.map((entry) => [
    entry.id,
    entry.category,
    entry.name,
    locale === "en" ? entry.title.en : entry.title.ko,
    entry.status,
    locale === "en" ? entry.tagline.en : entry.tagline.ko,
    entry.technologies.join(" | "),
    entry.reviewedAt,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringAtlasCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringAtlasCsv(
  entries: readonly EngineeringAtlasEntry[],
  locale: string,
  filename = "toonstudio-engineering-atlas.csv",
): void {
  const csv = buildEngineeringAtlasCsv(entries, locale);
  downloadCsvFile(filename, csv);
}
