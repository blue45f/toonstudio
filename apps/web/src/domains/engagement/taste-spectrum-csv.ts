import type { ContentIntensity } from "./engagement-model";

export type TasteFormat = "all" | "webtoon" | "webnovel";
export type TasteStatus = "all" | "ongoing" | "completed";

export interface TasteSpectrumCsvInput {
  exportedAt: string;
  genres: readonly string[];
  codes: readonly string[];
  contentIntensity: ContentIntensity;
  format: TasteFormat;
  status: TasteStatus;
  avoidTags: readonly string[];
  selectedTitleIds: readonly string[];
  recommendedTitles: ReadonlyArray<{ id: string; title: string; author: string; genres: readonly string[] }>;
}

export function escapeTasteCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildTasteSpectrumCsv(input: TasteSpectrumCsvInput): string {
  const rows: string[][] = [
    ["category", "key", "value", "extra"],
    ["meta", "exportedAt", input.exportedAt, "ISO-8601"],
    ["preference", "genres", input.genres.join(" | "), String(input.genres.length)],
    ["preference", "codes", input.codes.join(" | "), String(input.codes.length)],
    ["preference", "contentIntensity", input.contentIntensity, ""],
    ["preference", "format", input.format, ""],
    ["preference", "status", input.status, ""],
    ["preference", "avoidTags", input.avoidTags.join(" | "), String(input.avoidTags.length)],
    ["preference", "selectedTitleIds", input.selectedTitleIds.join(" | "), String(input.selectedTitleIds.length)],
  ];

  for (const item of input.recommendedTitles) {
    rows.push([
      "recommendedTitle",
      item.id,
      item.title,
      `${item.author} | ${item.genres.join("·")}`,
    ]);
  }

  const body = rows
    .map((cols) => cols.map((cell) => escapeTasteCsvCell(cell)).join(","))
    .join("\r\n");
  return `\uFEFF${body}`;
}
