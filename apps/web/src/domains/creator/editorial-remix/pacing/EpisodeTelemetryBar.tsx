/**
 * Live Episode Telemetry Strip for StudioFreshIdeasV2WorkbenchCard.
 * Displays real cut count, average dialogue length, 3D background ratio, and silent action cut ratio.
 */

import { memo } from "react";

import type { FreshIdeasEpisodeTelemetrySnapshot } from "./episode-cut-telemetry";

export const StudioFreshIdeasTelemetryBar = memo(function StudioFreshIdeasTelemetryBar({
  telemetry,
}: {
  readonly telemetry: FreshIdeasEpisodeTelemetrySnapshot;
}) {
  return (
    <div
      data-testid="fresh-ideas-v3-episode-telemetry-badge"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          data-testid="fresh-ideas-v3-telemetry-mode"
          className={`rounded border px-2 py-0.5 font-mono text-xs font-medium ${
            telemetry.isEmptyDocument
              ? "border-warn/40 bg-warn/10 text-warn"
              : "border-accent/40 bg-raised text-fg"
          }`}
        >
          {telemetry.modeLabelKo}
        </span>
        <span className="text-xs text-fg-3">{telemetry.diagnosticNoteKo}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-fg-2">
        <span data-testid="fresh-ideas-v3-metric-cuts" className="rounded border border-line bg-card px-2 py-0.5">
          컷 {telemetry.metricsDisplayKo.cutCountKo}
        </span>
        <span data-testid="fresh-ideas-v3-metric-dialogue" className="rounded border border-line bg-card px-2 py-0.5">
          평균 대사 {telemetry.metricsDisplayKo.averageDialogueCharsKo}
        </span>
        <span data-testid="fresh-ideas-v3-metric-bg3d" className="rounded border border-line bg-card px-2 py-0.5">
          3D 배경 {telemetry.metricsDisplayKo.bg3dCutRatioKo}
        </span>
        <span data-testid="fresh-ideas-v3-metric-silent" className="rounded border border-line bg-card px-2 py-0.5">
          무대사 액션 {telemetry.metricsDisplayKo.silentActionCutRatioKo}
        </span>
      </div>
    </div>
  );
});
