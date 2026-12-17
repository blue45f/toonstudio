import { buildCsvDocument } from "@/shared/lib/csv";

import type { CreatorAnalyticsResponse } from "./types";

export function buildAnalyticsCsv(payload: CreatorAnalyticsResponse, options: { sample?: boolean } = {}): string {
  const retentionByEp = new Map(payload.retention.map((point) => [point.episode, point.retentionPct]));
  const headers = [
    "section",
    "episode_or_key",
    "title_or_label",
    "views_or_value",
    "likes",
    "comments",
    "retention_pct",
  ];
  const rows = [
    ["meta", "source", options.sample ? "sample" : "live", "", "", "", ""] as const,
    ["meta", "generated_at", payload.generatedAt, "", "", "", ""] as const,
    ["meta", "period", payload.period, "", "", "", ""] as const,
    ...payload.kpis.map((kpi) => ["kpi", kpi.key, kpi.key, kpi.value, "", "", ""] as const),
    ...payload.episodes.map((episode) => {
      const retention = retentionByEp.get(episode.episode);
      return [
        "episode",
        episode.episode,
        episode.title,
        episode.views,
        episode.likes,
        episode.comments,
        retention !== undefined ? retention : "",
      ] as const;
    }),
  ];
  return buildCsvDocument(headers, rows, { lineEnding: "\n" });
}
