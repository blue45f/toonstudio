import type { EngineeringGuide } from "./engineering-story-content";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapeEngineeringGuidesCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildEngineeringGuidesCsv(
  guides: readonly EngineeringGuide[],
  locale: string,
): string {
  const header =
    locale === "en"
      ? ["ID", "Status", "Title", "Summary", "Outcome", "StepCount", "CheckCount"]
      : ["식별자", "상태", "제목", "요약", "완성결과", "구현단계수", "완료체크수"];

  const rows = guides.map((guide) => [
    guide.id,
    guide.status,
    locale === "en" ? guide.title.en : guide.title.ko,
    locale === "en" ? guide.summary.en : guide.summary.ko,
    locale === "en" ? guide.outcome.en : guide.outcome.ko,
    String(guide.steps.length),
    String(guide.checklist.length),
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringGuidesCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringGuidesCsv(
  guides: readonly EngineeringGuide[],
  locale: string,
  filename = "toonstudio-engineering-guides.csv",
): void {
  const csv = buildEngineeringGuidesCsv(guides, locale);
  downloadCsvFile(filename, csv);
}
