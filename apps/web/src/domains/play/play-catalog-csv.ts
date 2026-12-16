import type { PlayGameMeta } from "./play-types";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapePlayCatalogCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
}

export function buildPlayCatalogCsv(
  games: readonly PlayGameMeta[],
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
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
