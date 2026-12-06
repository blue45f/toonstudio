import { MANUAL_CATEGORIES, type ManualArticle } from "./studio-manual-data";
import { MANUAL_QUERY_LIMIT, manualReadingMinutes } from "./studio-manual-search";

export interface ManualInitialQuery {
  readonly query: string;
  readonly category: string;
}

export function parseManualSearchParams(search: string): ManualInitialQuery {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const rawQuery = (params.get("q") ?? "").slice(0, MANUAL_QUERY_LIMIT);
  const rawCategory = params.get("cat") ?? "all";
  const validCategory =
    rawCategory === "all" || MANUAL_CATEGORIES.some((entry) => entry.id === rawCategory)
      ? rawCategory
      : "all";
  return { query: rawQuery, category: validCategory };
}

export function escapeManualCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 스튜디오 매뉴얼 문서 카탈로그와 예상 읽기 시간·작업실 경로를 UTF-8 BOM CSV로 직렬화한다. */
export function buildManualCatalogCsv(articles: readonly ManualArticle[]): string {
  const rows: string[][] = [
    ["id", "category", "title", "workspace", "sectionCount", "readingMinutes", "keywords"],
  ];
  for (const article of articles) {
    rows.push([
      article.id,
      article.category,
      article.title,
      article.workspace,
      String(article.sections.length),
      String(manualReadingMinutes(article)),
      article.keywords.join(" | "),
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeManualCsvCell).join(",")).join("\r\n")}`;
}
