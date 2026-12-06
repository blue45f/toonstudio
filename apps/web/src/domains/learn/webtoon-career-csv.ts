import {
  EDUCATION_GOAL_LABELS,
  processStepTitle,
  type EducationGoal,
  type WebtoonCareerRole,
} from "./learning-reference-data";

export type CareerGoalFilter = "all" | EducationGoal;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

const VALID_GOALS = new Set<string>(Object.keys(EDUCATION_GOAL_LABELS));

export function escapeWebtoonCareerCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseCareerGoalFilterParam(
  raw: string | null,
): CareerGoalFilter {
  if (raw && VALID_GOALS.has(raw)) {
    return raw as EducationGoal;
  }
  return "all";
}

export function buildWebtoonCareerRolesCsv(
  roles: readonly WebtoonCareerRole[],
): string {
  const header = [
    "직무ID",
    "직무명",
    "교육목적",
    "주요업무",
    "필요역량",
    "포트폴리오증거",
    "연결제작단계",
  ];
  const rows = roles.map((role) => [
    role.id,
    role.title,
    EDUCATION_GOAL_LABELS[role.educationGoal],
    role.responsibilities.join(" / "),
    role.skills.join(" / "),
    role.portfolioEvidence.join(" / "),
    role.processStepIds.map(processStepTitle).join(" / "),
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeWebtoonCareerCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadWebtoonCareerCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
