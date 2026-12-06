import type { PlayGameEntry } from "./game-registry";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapePlayCatalogCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildPlayCatalogCsv(
  games: readonly PlayGameEntry[],
  favoriteIds: readonly string[],
  todayCompletedCount: number,
  totalCompletedCount: number,
): string {
  const favSet = new Set(favoriteIds);
  const header = [
    "게임ID",
    "콘텐츠명",
    "분류",
    "소요시간",
    "실행방식",
    "즐겨찾기여부",
    "오늘완료합계",
    "누적완료합계",
  ];
  const rows = games.map((game) => [
    game.id,
    game.label,
    game.category,
    game.duration ?? "3–5분",
    game.localOnly ? "로컬창작" : "카탈로그미니게임",
    favSet.has(game.id) ? "예" : "아니오",
    todayCompletedCount,
    totalCompletedCount,
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapePlayCatalogCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadPlayCatalogCsv(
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
