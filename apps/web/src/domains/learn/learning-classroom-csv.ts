import type { ClassroomPlan } from "./learning-classroom";

export type ClassroomAssignmentFilter = "all" | "todo" | "done";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeClassroomCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseClassroomAssignmentFilterParam(
  raw: string | null,
): ClassroomAssignmentFilter {
  if (raw === "todo" || raw === "done") {
    return raw;
  }
  return "all";
}

export function buildClassroomPlanCsv(
  plan: ClassroomPlan,
  assignmentFilter: ClassroomAssignmentFilter = "all",
): string {
  const header = [
    "구분",
    "수업명",
    "주차",
    "제목",
    "상태또는연결수",
    "마감일또는요약",
  ];
  const weekRows = plan.weeks.map((w) => [
    "커리큘럼주차",
    plan.name,
    w.week,
    w.title,
    `강좌 ${w.lessonIds.length} / 자료 ${w.resourceIds.length}`,
    w.summary,
  ]);
  const filteredAssignments = plan.assignments.filter((a) => {
    if (assignmentFilter === "done") return a.completed;
    if (assignmentFilter === "todo") return !a.completed;
    return true;
  });
  const assignmentRows = filteredAssignments.map((a) => [
    "실습과제",
    plan.name,
    a.week,
    a.title,
    a.completed ? "완료" : "진행대기",
    a.dueDate || "마감미정",
  ]);
  const lines = [header, ...weekRows, ...assignmentRows].map((cols) =>
    cols.map(escapeClassroomCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadClassroomPlanCsv(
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
