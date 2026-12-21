/**
 * 듀얼 지하철 타임라인 내 장기 결장(`3화+` 공백) 서사선 감사·재결속·히트맵 SVG 출고 리프 툴바.
 */
import { Download, GitCommitHorizontal } from "lucide-react";
import { useMemo } from "react";
import type { DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  auditSubwayTrackColdAbsenceGaps,
  bridgeSubwayTrackColdGaps,
  exportSubwayTrackPresenceHeatmapSvg,
} from "./story-subway-track-absence-gap-reweaver";

export interface StorySubwayTrackGapToolbarProps {
  readonly document: DualSubwayTimelineDocument;
  readonly onChange: (next: DualSubwayTimelineDocument, feedbackKo: string) => void;
}

const BTN_BASE =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StorySubwayTrackGapToolbar({
  document,
  onChange,
}: StorySubwayTrackGapToolbarProps) {
  const report = useMemo(() => auditSubwayTrackColdAbsenceGaps(document), [document]);
  const safeTitle = (document.title.trim() || "subway-timeline").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  return (
    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-line pt-1.5 text-xs tabular-nums [word-break:keep-all]">
      <span data-testid="subway-track-gap-badge" className="font-semibold text-fg-2">
        {report.summaryKo}
      </span>
      <div className="flex flex-wrap gap-1.5">
        {report.hasColdTrackGap ? (
          <button
            type="button"
            data-testid="subway-bridge-track-gaps-btn"
            onClick={() => {
              const bridged = bridgeSubwayTrackColdGaps(document);
              onChange(
                bridged.nextDocument,
                `작중 시간순은 보존한 채 장기 결장 노선 ${bridged.bridgedCount}건을 공백 중간 회차 역에 재결속했어요.`,
              );
            }}
            className={`${BTN_BASE} border-accent/50 bg-accent-soft text-accent`}
          >
            <GitCommitHorizontal className="size-3.5" aria-hidden="true" />
            <span>장기 결장 노선 재결속 ({report.findings.length}건)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="subway-export-track-heatmap-svg-btn"
          disabled={document.events.length === 0}
          onClick={() => {
            triggerStoryTextDownload(
              `${safeTitle}-track-presence.track-heatmap.svg`,
              exportSubwayTrackPresenceHeatmapSvg(document),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN_BASE} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>등장 히트맵(.svg)</span>
        </button>
      </div>
    </div>
  );
}
