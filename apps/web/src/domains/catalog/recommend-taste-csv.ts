import { GENRES } from "@/shared/lib/taxonomy";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export const RECOMMEND_QUICK_GENRES: readonly string[] = GENRES.slice(0, 6);

export function escapeRecommendCsvCell(raw: string | number | boolean | null | undefined): string {
  return escapeCsvCell(raw);
}

export function toggleRecommendGenre(current: readonly string[], genre: string): string[] {
  const normalized = genre.trim();
  if (!normalized) return [...current];
  if (current.includes(normalized)) {
    return current.filter((entry) => entry !== normalized);
  }
  return [...current, normalized].slice(0, 6);
}

export interface RecommendTasteCsvInput {
  readonly activeGenres: readonly string[];
  readonly savedGenres: readonly string[];
  readonly savedMoods?: readonly string[];
}

export function buildRecommendTasteProfileCsv(input: RecommendTasteCsvInput): string {
  const header = ["구분", "항목값", "적용상태", "비고"];
  const savedSet = new Set(input.savedGenres);
  const activeSet = new Set(input.activeGenres);
  const allGenres = [...new Set([...input.activeGenres, ...input.savedGenres])];

  const genreRows = allGenres.map((genre) => [
    "선호장르",
    genre,
    activeSet.has(genre) ? "현재필터적용" : "저장취향만보유",
    savedSet.has(genre) ? "내취향저장됨" : "임시URL선택",
  ]);

  const moodRows = (input.savedMoods ?? []).map((mood) => [
    "선호분위기",
    mood,
    "저장취향보유",
    "맞춤추천반영",
  ]);

  const rows =
    genreRows.length + moodRows.length > 0
      ? [...genreRows, ...moodRows]
      : [["선호장르", "전체추천", "기본탐색", "선택된장르없음"]];

  const lines = [header, ...rows].map((cols) => cols.map(escapeRecommendCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadRecommendCsv(filename: string, csvContent: string): void {
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
