import type { SeriesDetail, WorkSummary } from "@/platform/creator-client";

export type SeriesEpisodeSortOrder = "asc" | "desc";

export function parseSeriesEpisodeSortOrder(raw: string | null): SeriesEpisodeSortOrder {
  return raw === "desc" ? "desc" : "asc";
}

export function escapeSeriesCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 연재 시리즈 회차 목록과 반응 지표를 정산·편성 점검용 UTF-8 BOM CSV로 직렬화한다. */
export function buildSeriesEpisodesCsv(
  series: SeriesDetail,
  episodes: readonly WorkSummary[] = series.episodeList,
): string {
  const rows: string[][] = [
    [
      "seriesId",
      "seriesTitle",
      "seriesStatus",
      "episodeNo",
      "episodeId",
      "episodeTitle",
      "status",
      "views",
      "likes",
      "comments",
      "createdAt",
    ],
  ];
  for (const episode of episodes) {
    rows.push([
      series.id,
      series.title,
      series.status,
      episode.episodeNo != null ? String(episode.episodeNo) : "",
      episode.id,
      episode.title,
      episode.status,
      String(episode.views),
      String(episode.likes),
      String(episode.comments),
      episode.createdAt,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeSeriesCsvCell).join(",")).join("\r\n")}`;
}
