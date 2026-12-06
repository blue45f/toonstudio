import {
  translationStatus,
  type BetaReaderFeedback,
  type ContinuityFact,
  type ContinuityIssue,
  type DialogueRow,
} from "./creator-ecosystem-model";

export const ECOSYSTEM_READER_GENRES = [
  "로맨스",
  "일상",
  "액션",
  "미스터리",
  "판타지",
  "공포",
] as const;

export type EcosystemReaderGenre = (typeof ECOSYSTEM_READER_GENRES)[number];

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeEcosystemCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseEcosystemGenreParam(raw: string | null): EcosystemReaderGenre {
  if (raw && (ECOSYSTEM_READER_GENRES as readonly string[]).includes(raw)) {
    return raw as EcosystemReaderGenre;
  }
  return "로맨스";
}

export function buildContinuityFactsCsv(
  facts: readonly ContinuityFact[],
  issues: readonly ContinuityIssue[],
): string {
  const issueIds = new Set(issues.map((issue) => issue.currentId));
  const header = ["기록ID", "회차", "대상", "필드", "설정값", "변경이유", "충돌경고"];
  const rows = facts.map((fact) => [
    fact.id,
    fact.episode,
    fact.entity,
    fact.field,
    fact.value,
    fact.transitionReason || "",
    issueIds.has(fact.id) ? "설명없는변경경고" : "정상",
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeEcosystemCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function buildLocalizationDialogueCsv(
  dialogue: readonly DialogueRow[],
  locale: string,
): string {
  const header = ["대사ID", "원문", "대상로케일", "번역문", "검토상태", "원문리비전"];
  const rows = dialogue.map((row) => [
    row.id,
    row.source,
    locale,
    row.translations[locale]?.text ?? "",
    translationStatus(row, locale),
    row.sourceRevision,
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeEcosystemCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function buildBetaFeedbackCsv(feedbackList: readonly BetaReaderFeedback[]): string {
  const header = ["응답ID", "페이지ID", "이해도(5점)", "가독성(5점)", "다음기대(5점)", "독자의견"];
  const rows = feedbackList.map((entry) => [
    entry.id,
    entry.pageId,
    entry.clarity,
    entry.readability,
    entry.curiosity,
    entry.comment || "",
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeEcosystemCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEcosystemCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
