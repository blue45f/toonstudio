import type { EngineeringStatus, LocalizedText } from "./engineering-story-content";
import type { EngineeringReferenceRelation } from "./engineering-story-deep-dive-content";

export interface EngineeringReferenceExportItem {
  readonly id: string;
  readonly relation: EngineeringReferenceRelation;
  readonly status: EngineeringStatus;
  readonly category: LocalizedText;
  readonly title: string;
  readonly summary: LocalizedText;
  readonly applied: LocalizedText;
  readonly caution: LocalizedText;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringReferencesCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringReferencesCsv(
  references: readonly EngineeringReferenceExportItem[],
  locale: "ko" | "en",
): string {
  const header =
    locale === "en"
      ? ["ID", "Relation", "Status", "Category", "Title", "Summary", "AppliedLesson", "Caution"]
      : ["식별자", "참고관계", "상태", "분류", "기술·자료명", "요약", "가져온원칙", "과장방지경계"];

  const rows = references.map((item) => [
    item.id,
    item.relation,
    item.status,
    locale === "en" ? item.category.en : item.category.ko,
    item.title,
    locale === "en" ? item.summary.en : item.summary.ko,
    locale === "en" ? item.applied.en : item.applied.ko,
    locale === "en" ? item.caution.en : item.caution.ko,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringReferencesCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringReferencesCsv(
  references: readonly EngineeringReferenceExportItem[],
  locale: "ko" | "en",
  filename = "toonstudio-engineering-references.csv",
): void {
  const csv = buildEngineeringReferencesCsv(references, locale);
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
