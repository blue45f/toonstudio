import {
  STUDIO_TEMPLATE_CATEGORIES,
  studioTemplateStartHref,
  type StudioTemplateCatalogItem,
  type StudioTemplateCategory,
} from "../project/template-catalog";

export type TemplateSpecPreset =
  | "all"
  | "beginner"
  | "webtoon-scroll"
  | "shortform-square"
  | "print-page";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeStudioTemplatesCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseTemplateCategoryParam(raw: string | null): StudioTemplateCategory {
  if (
    raw &&
    (STUDIO_TEMPLATE_CATEGORIES as readonly string[]).includes(raw)
  ) {
    return raw as StudioTemplateCategory;
  }
  return "all";
}

export function parseTemplateSpecPresetParam(raw: string | null): TemplateSpecPreset {
  if (
    raw === "beginner" ||
    raw === "webtoon-scroll" ||
    raw === "shortform-square" ||
    raw === "print-page"
  ) {
    return raw;
  }
  return "all";
}

export function buildStudioTemplatesCsv(
  templates: readonly StudioTemplateCatalogItem[],
  favoriteIds: readonly string[],
): string {
  const header = [
    "템플릿ID",
    "카테고리",
    "제목(KO)",
    "난이도",
    "페이지수",
    "컷수",
    "슬롯수",
    "즐겨찾기",
    "시작경로",
  ];
  const favSet = new Set(favoriteIds);
  const rows = templates.map((tpl) => {
    const pages = tpl.definition.composition?.pages ?? [];
    const panelCount = pages.reduce((sum, p) => sum + p.panelCount, 0);
    return [
      tpl.id,
      tpl.category,
      tpl.titleKo,
      tpl.difficulty,
      pages.length,
      panelCount,
      tpl.definition.slots.length,
      favSet.has(tpl.id) ? "예" : "아니오",
      studioTemplateStartHref(tpl.id),
    ];
  });
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeStudioTemplatesCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadStudioTemplatesCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
