import {
  formatPoints,
  getActiveEnrollment,
  getClassLessonIds,
  type ClassEnrollmentState,
  type ClassProduct,
} from "./learning-classes";
import type { LearningLevel } from "./learning-paths";

export type ClassLevelFilter = "all" | LearningLevel;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeLearningClassesCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseClassLevelFilterParam(
  raw: string | null,
): ClassLevelFilter {
  if (raw === "starter" || raw === "growing" || raw === "advanced") {
    return raw;
  }
  return "all";
}

export function buildLearningClassesCsv(
  products: readonly ClassProduct[],
  enrollments: ClassEnrollmentState,
  completedLessonsByClass: Readonly<Record<string, number>>,
): string {
  const header = [
    "클래스ID",
    "클래스명",
    "단계",
    "강사",
    "포인트가격",
    "주차수",
    "완료강좌수",
    "전체강좌수",
    "수강상태",
  ];
  const rows = products.map((product) => {
    const active = getActiveEnrollment(enrollments, product.id);
    const totalLessons = getClassLessonIds(product).length;
    const doneLessons = completedLessonsByClass[product.id] ?? 0;
    return [
      product.id,
      product.title,
      product.level,
      product.instructor,
      product.pointPrice <= 0 ? "무료" : formatPoints(product.pointPrice),
      product.curriculum.length,
      doneLessons,
      totalLessons,
      active ? `수강중(${active.enrolledAt})` : "미등록",
    ];
  });
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeLearningClassesCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadLearningClassesCsv(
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
