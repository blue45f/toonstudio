import type { EpisodeSortOrder } from "./title-episodes";

export const EPISODE_WINDOW_SIZE = 8;
export const MAX_EPISODE_QUERY_LENGTH = 120;
type EpisodeViewMode = "list" | "compact";

export function readTitleEpisodeOptions(search: string) {
  const params = new URLSearchParams(search);
  const order: EpisodeSortOrder = params.get("episodeOrder") === "oldest" ? "oldest" : "latest";
  const viewMode: EpisodeViewMode = params.get("episodeView") === "compact" ? "compact" : "list";
  const query = (params.get("episodeQ") ?? "").slice(0, MAX_EPISODE_QUERY_LENGTH);
  const rows = Number(params.get("episodeRows"));
  const rowCount = Number.isSafeInteger(rows) && rows >= EPISODE_WINDOW_SIZE ? rows : EPISODE_WINDOW_SIZE;
  return { order, viewMode, query, rowCount };
}

/** 회차 안내에서는 작품 목록 복귀에 필요한 값만 보존한다. */
export function titleEpisodeReturnSearch(search: string | null): string {
  if (!search || search.length > 2_048) return "";
  const { query, order, viewMode, rowCount } = readTitleEpisodeOptions(search);
  const retained = new URLSearchParams();
  if (query) retained.set("episodeQ", query);
  if (order === "oldest") retained.set("episodeOrder", order);
  if (viewMode === "compact") retained.set("episodeView", viewMode);
  if (rowCount > EPISODE_WINDOW_SIZE) retained.set("episodeRows", String(rowCount));
  return retained.toString();
}

export function titleEpisodeGuideHref(slug: string, episode: number, returnSearch = "") {
  const pathname = `/title/${encodeURIComponent(slug)}/read/${episode}`;
  return returnSearch ? `${pathname}?${new URLSearchParams({ fromEpisodes: returnSearch })}` : pathname;
}

export function titleEpisodeDetailHref(slug: string, returnSearch: string) {
  const pathname = `/title/${encodeURIComponent(slug)}`;
  return returnSearch ? `${pathname}?${returnSearch}` : pathname;
}

export function titleEpisodeRowId(number: number) {
  return `title-episode-row-${number}`;
}

export function titleEpisodeRowState(slug: string, number: number) {
  return { fromEpisodeRow: { slug, number } };
}

export function readTitleEpisodeRowState(state: unknown, slug: string | undefined): number | null {
  if (!slug || !state || typeof state !== "object" || !("fromEpisodeRow" in state)) return null;
  const row = state.fromEpisodeRow;
  if (!row || typeof row !== "object" || !("slug" in row) || row.slug !== slug || !("number" in row)) return null;
  return typeof row.number === "number" && Number.isSafeInteger(row.number) && row.number > 0 ? row.number : null;
}
