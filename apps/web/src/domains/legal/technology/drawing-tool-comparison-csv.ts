import {
  DRAWING_TOOL_PROFILES,
  type BilingualText,
  type DRAWING_COMPARISON_CATEGORIES,
  type DrawingToolId,
} from "./drawing-tool-comparison-data";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

function pickLocale(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "en" ? text.en : text.ko;
}

export function parseDrawingFocusToolParam(raw: string | null): DrawingToolId | "" {
  if (!raw) return "";
  return DRAWING_TOOL_PROFILES.some((profile) => profile.id === raw)
    ? (raw as DrawingToolId)
    : "";
}

export function buildDrawingToolComparisonCsv(
  categories: typeof DRAWING_COMPARISON_CATEGORIES,
  profiles: typeof DRAWING_TOOL_PROFILES,
  locale: "ko" | "en",
): string {
  const baseHeaders =
    locale === "en"
      ? ["Domain", "Criterion ID", "Criterion"]
      : ["기술 영역", "항목 ID", "세부 비교 항목"];
  const toolHeaders = profiles.map((p) => p.name);
  const rows: string[][] = [[...baseHeaders, ...toolHeaders].map((h) => escapeCsvCell(h))];

  for (const category of categories) {
    const domainName = pickLocale(category.title, locale);
    for (const criterion of category.criteria) {
      const cells = profiles.map((profile) => {
        const cell = criterion.cells[profile.id];
        return escapeCsvCell(`${cell.status}: ${pickLocale(cell.label, locale)}`);
      });
      rows.push([
        escapeCsvCell(domainName),
        escapeCsvCell(criterion.id),
        escapeCsvCell(pickLocale(criterion.title, locale)),
        ...cells,
      ]);
    }
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadDrawingToolComparisonCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
