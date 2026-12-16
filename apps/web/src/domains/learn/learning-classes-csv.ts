import {
  formatPoints,
  getActiveEnrollment,
  getClassLessonIds,
  type ClassEnrollmentState,
  type ClassProduct,
} from "./learning-classes";
import type { LearningLevel } from "./learning-paths";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type ClassLevelFilter = "all" | LearningLevel;

export function escapeLearningClassesCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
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
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
