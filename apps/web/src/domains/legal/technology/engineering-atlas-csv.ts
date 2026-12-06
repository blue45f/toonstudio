import type { EngineeringAtlasEntry } from "./engineering-atlas-types";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringAtlasCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringAtlasCsv(
  entries: readonly EngineeringAtlasEntry[],
  locale: "ko" | "en",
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
  locale: "ko" | "en",
  filename = "toonstudio-engineering-atlas.csv",
): void {
  const csv = buildEngineeringAtlasCsv(entries, locale);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
