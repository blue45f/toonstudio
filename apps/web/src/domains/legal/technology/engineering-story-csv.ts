import type { EngineeringChapter } from "./engineering-story-content";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringStoryCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringStoryCsv(
  chapters: readonly EngineeringChapter[],
  locale: "ko" | "en",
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
  locale: "ko" | "en",
  filename = "toonstudio-engineering-story.csv",
): void {
  const csv = buildEngineeringStoryCsv(chapters, locale);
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
