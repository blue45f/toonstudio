import {
  assessGrowthExperiment,
  normalizedGrowthMetrics,
  type GrowthExperiment,
} from "./engagement-model";

export function escapeGrowthCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildGrowthExperimentsCsv(experiments: readonly GrowthExperiment[]): string {
  const rows: string[][] = [
    [
      "experimentId",
      "projectId",
      "experimentName",
      "status",
      "primaryMetric",
      "assessmentState",
      "variantLabel",
      "impressions",
      "opens",
      "starts",
      "completes",
      "subscribes",
    ],
  ];

  for (const experiment of experiments) {
    const assessment = assessGrowthExperiment(experiment);
    for (const variant of experiment.variants) {
      const m = normalizedGrowthMetrics(variant.metrics);
      rows.push([
        experiment.id,
        experiment.projectId,
        experiment.name,
        experiment.status,
        experiment.primaryMetric,
        assessment.state,
        variant.label,
        String(m.impressions),
        String(m.opens),
        String(m.starts),
        String(m.completes),
        String(m.subscribes),
      ]);
    }
  }

  return `\uFEFF${rows.map((cols) => cols.map(escapeGrowthCsvCell).join(",")).join("\r\n")}`;
}
