import type { EngineeringChapter } from "./engineering-story-content";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapeEngineeringStoryCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildEngineeringStoryCsv(
  chapters: readonly EngineeringChapter[],
  locale: string,
): string {
  const header =
    locale === "en"
      ? ["Order", "ChapterId", "Status", "Title", "Thesis", "Technologies", "EvidenceCount"]
      : ["순번", "챕터ID", "상태", "제목", "핵심판단", "관련기술", "근거수"];

  const rows = chapters.map((chapter, idx) => [
    String(idx + 1),
    chapter.id,
    chapter.status,
    locale === "en" ? chapter.title.en : chapter.title.ko,
    locale === "en" ? chapter.thesis.en : chapter.thesis.ko,
    chapter.technologies.join(" | "),
    String(chapter.evidence.length),
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringStoryCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringStoryCsv(
  chapters: readonly EngineeringChapter[],
  locale: string,
  filename = "toonstudio-engineering-story.csv",
): void {
  const csv = buildEngineeringStoryCsv(chapters, locale);
  downloadCsvFile(filename, csv);
}
