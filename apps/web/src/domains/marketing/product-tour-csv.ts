import {
  formatProductTourTime,
  type ProductTourChapter,
  type ProductTourVisual,
} from "./product-tour-content";

export type ProductTourVisualFilter = "all" | ProductTourVisual;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeProductTourCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseProductTourVisualParam(
  raw: string | null,
): ProductTourVisualFilter {
  if (raw === "capture" || raw === "concept") {
    return raw;
  }
  return "all";
}

export function filterProductTourChapters(
  chapters: readonly ProductTourChapter[],
  visualFilter: ProductTourVisualFilter,
): readonly ProductTourChapter[] {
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
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
