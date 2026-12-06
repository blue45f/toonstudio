import {
  DRAWING_TOOL_PROFILES,
  type BilingualText,
  type DRAWING_COMPARISON_CATEGORIES,
  type DrawingToolId,
} from "./drawing-tool-comparison-data";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const rows: string[][] = [[...baseHeaders, ...toolHeaders].map((h) => sanitizeCsvCell(h))];

  for (const category of categories) {
    const domainName = pickLocale(category.title, locale);
    for (const criterion of category.criteria) {
      const cells = profiles.map((profile) => {
        const cell = criterion.cells[profile.id];
        return sanitizeCsvCell(`${cell.level}: ${pickLocale(cell.summary, locale)}`);
      });
      rows.push([
        sanitizeCsvCell(domainName),
        sanitizeCsvCell(criterion.id),
        sanitizeCsvCell(pickLocale(criterion.title, locale)),
        ...cells,
      ]);
    }
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadDrawingToolComparisonCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
