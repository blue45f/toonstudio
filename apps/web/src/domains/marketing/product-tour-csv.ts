import {
  formatProductTourTime,
  type ProductTourChapter,
  type ProductTourVisual,
} from "./product-tour-content";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type ProductTourVisualFilter = "all" | ProductTourVisual;

export function escapeProductTourCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
}

export function parseProductTourVisualParam(
  raw: string | null,
): ProductTourVisualFilter {
  if (raw === "capture" || raw === "concept") {
    return raw;
  }
  return "all";
}

export function filterProductTourChapters<T extends ProductTourChapter>(
  chapters: readonly T[],
  visualFilter: ProductTourVisualFilter,
): readonly T[] {
  if (visualFilter === "all") return chapters;
  return chapters.filter((chapter) => chapter.visual === visualFilter);
}

export function buildProductTourChaptersCsv(
  chapters: readonly ProductTourChapter[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["챕터ID", "구간시작", "구간종료", "챕터명", "화면구분", "대표기능경로", "요약"]
    : ["Chapter ID", "Start", "End", "Title", "Visual Type", "Feature Route", "Summary"];

  const rows = chapters.map((chapter) => [
    chapter.id,
    formatProductTourTime(chapter.start),
    formatProductTourTime(chapter.end),
    isKo ? chapter.ko : chapter.en,
    chapter.visual === "capture"
      ? isKo
        ? "제품화면캡처"
        : "Capture"
      : isKo
        ? "개념도해"
        : "Concept",
    chapter.feature.href,
    isKo ? chapter.summary.ko : chapter.summary.en,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeProductTourCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadProductTourCsv(
  filename: string,
  csvContent: string,
): void {
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
