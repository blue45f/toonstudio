import type { Title } from "@/shared/lib/types";

export type ReaderThemeId = "dark" | "oled" | "sepia" | "paper";
export type ReaderWidthId = "narrow" | "standard" | "wide";

export interface ReaderComfortUrlOverride {
  readonly theme?: ReaderThemeId;
  readonly width?: ReaderWidthId;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeTitleReaderCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseReaderComfortSearch(search: string): ReaderComfortUrlOverride {
  const params = new URLSearchParams(search);
  const rawTheme = params.get("theme");
  const rawWidth = params.get("width");
  const theme: ReaderThemeId | undefined =
    rawTheme === "dark" || rawTheme === "oled" || rawTheme === "sepia" || rawTheme === "paper"
      ? rawTheme
      : undefined;
  const width: ReaderWidthId | undefined =
    rawWidth === "narrow" || rawWidth === "standard" || rawWidth === "wide"
      ? rawWidth
      : undefined;
  return { theme, width };
}

export function buildReaderEpisodeShareHref(
  origin: string,
  slug: string,
  episode: number,
  theme: ReaderThemeId,
  width: ReaderWidthId,
): string {
  const params = new URLSearchParams();
  if (theme !== "dark") params.set("theme", theme);
  if (width !== "standard") params.set("width", width);
  const query = params.toString();
  return `${origin}/title/${encodeURIComponent(slug)}/read/${episode}${query ? `?${query}` : ""}`;
}

export interface TitleReaderCsvOptions {
  readonly title: Pick<Title, "slug" | "title" | "author" | "status" | "updateDays">;
  readonly currentEpisode: number;
  readonly publishedEpisodes: readonly number[];
  readonly theme: ReaderThemeId;
  readonly width: ReaderWidthId;
}

export function buildTitleReaderEpisodesCsv(options: TitleReaderCsvOptions): string {
  const header = [
    "작품슬러그",
    "작품명",
    "작가",
    "연재상태",
    "연재요일",
    "회차번호",
    "현재열람여부",
    "배경톤",
    "원고폭",
  ];
  const episodes = options.publishedEpisodes.length > 0
    ? options.publishedEpisodes
    : [options.currentEpisode];
  const days = options.title.updateDays?.join("·") ?? "";
  const rows = episodes.map((epNum) => [
    options.title.slug,
    options.title.title,
    options.title.author,
    options.title.status,
    days,
    epNum,
    epNum === options.currentEpisode ? "current" : "published",
    options.theme,
    options.width,
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeTitleReaderCsvCell(cell)).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadTitleReaderEpisodesCsv(options: TitleReaderCsvOptions): void {
  const csv = buildTitleReaderEpisodesCsv(options);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const safeSlug = options.title.slug.replace(/[^a-zA-Z0-9_-]/g, "-") || "title";
  anchor.download = `toonstudio-reader-${safeSlug}-ep${options.currentEpisode}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
