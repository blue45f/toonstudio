import type { EngineeringGuide } from "./engineering-story-content";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringGuidesCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringGuidesCsv(
  guides: readonly EngineeringGuide[],
  locale: "ko" | "en",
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
  locale: "ko" | "en",
  filename = "toonstudio-engineering-guides.csv",
): void {
  const csv = buildEngineeringGuidesCsv(guides, locale);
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
