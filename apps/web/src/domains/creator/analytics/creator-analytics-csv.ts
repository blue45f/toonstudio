import type { CreatorAnalyticsResponse } from "./types";

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? "");
  if (/[",\n\r]/u.test(str)) return `"${str.replaceAll('"', '""')}"`;
  return str;
}

export function buildAnalyticsCsv(payload: CreatorAnalyticsResponse): string {
  const retentionByEp = new Map(payload.retention.map((pt) => [pt.episode, pt.retentionPct]));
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
  for (const ep of payload.episodes) {
    const ret = retentionByEp.get(ep.episode);
    lines.push(
      [
        "episode",
        ep.episode,
        ep.title,
        ep.views,
        ep.likes,
        ep.comments,
        ret !== undefined ? Math.round(ret * 1000) / 10 : "",
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}`;
}
