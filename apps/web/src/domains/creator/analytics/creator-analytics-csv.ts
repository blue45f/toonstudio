import type { CreatorAnalyticsResponse } from "./types";

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? "");
  if (/[",\n\r]/u.test(str)) return `"${str.replaceAll('"', '""')}"`;
  return str;
}

export function buildAnalyticsCsv(payload: CreatorAnalyticsResponse): string {
  const retentionByEp = new Map(payload.retention.map((point) => [point.episode, point.retentionPct]));
  const lines: string[] = [
    ["section", "episode_or_key", "title_or_label", "views_or_value", "likes", "comments", "retention_pct"]
      .map(escapeCsvCell)
      .join(","),
  ];
  for (const kpi of payload.kpis) {
    lines.push(
      ["kpi", kpi.key, kpi.key, kpi.value, "", "", ""]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  for (const episode of payload.episodes) {
    const retention = retentionByEp.get(episode.episode);
    lines.push(
      [
        "episode",
        episode.episode,
        episode.title,
        episode.views,
        episode.likes,
        episode.comments,
        retention !== undefined ? retention : "",
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}`;
}
