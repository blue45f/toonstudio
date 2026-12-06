import { summarizeLearningProgress } from "./learning-backup";
import type { LearningProgress } from "./learning-model";

export type LearningRecordMetricFilter =
  | "all"
  | "completed"
  | "in-progress"
  | "notes"
  | "bookmarks";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeLearningRecordsCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseLearningRecordMetricParam(
  raw: string | null,
): LearningRecordMetricFilter {
  if (
    raw === "completed" ||
    raw === "in-progress" ||
    raw === "notes" ||
    raw === "bookmarks"
  ) {
    return raw;
  }
  return "all";
}

export function buildLearningRecordsSummaryCsv(
  progress: LearningProgress,
): string {
  const summary = summarizeLearningProgress(progress);
  const inProgress = Math.max(
    summary.activeLessons - summary.completedLessons,
    0,
  );
  const header = ["구분", "항목또는레슨ID", "수치또는상태", "북마크여부", "메모유무"];
  const overviewRows = [
    ["요약", "완료한 레슨", summary.completedLessons, "-", "-"],
    ["요약", "학습 중인 레슨", inProgress, "-", "-"],
    ["요약", "작성한 메모", summary.notes, "-", "-"],
    ["요약", "북마크", summary.bookmarks, "-", "-"],
  ];
  const bookmarkSet = new Set(progress.bookmarks);
  const lessonRows = Object.entries(progress.lessons).map(([lessonId, item]) => [
    "레슨기록",
    lessonId,
    item.completed ? "완료" : "진행중",
    bookmarkSet.has(lessonId) ? "북마크됨" : "아니오",
    item.notes.trim() ? "있음(로컬전용)" : "없음",
  ]);
  const lines = [header, ...overviewRows, ...lessonRows].map((cols) =>
    cols.map(escapeLearningRecordsCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadLearningRecordsCsv(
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
