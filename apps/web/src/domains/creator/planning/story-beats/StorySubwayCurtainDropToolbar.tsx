/**
 * 듀얼 지하철 타임라인 내 회차별 엔딩 커튼드롭(절단신공) 진단·승격·SVG 출고 리프 툴바.
 */
import { Download, Flame } from "lucide-react";
import { useMemo } from "react";
import type { DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  auditSubwayEpisodeCurtainDrops,
  exportSubwayEpisodeCurtainDropsSvg,
  optimizeSubwayEpisodeCurtainDrops,
} from "./story-subway-episode-curtain-cliffhanger-planner";

export interface StorySubwayCurtainDropToolbarProps {
  readonly document: DualSubwayTimelineDocument;
  readonly onChange: (next: DualSubwayTimelineDocument, feedbackKo: string) => void;
}

const BTN_BASE =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StorySubwayCurtainDropToolbar({
  document,
  onChange,
}: StorySubwayCurtainDropToolbarProps) {
  const curtainReport = useMemo(
    () => auditSubwayEpisodeCurtainDrops(document),
    [document],
  );

  const safeTitle = (document.title.trim() || "subway-timeline").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  return (
    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-line pt-1.5 text-xs tabular-nums [word-break:keep-all]">
      <span data-testid="subway-curtain-drop-badge" className="font-semibold text-fg-2">
        {curtainReport.summaryKo}
      </span>
      <div className="flex flex-wrap gap-1.5">
        {curtainReport.needsCurtainPromotion ? (
          <button
            type="button"
            data-testid="subway-optimize-curtain-drops-btn"
            onClick={() => {
              const optimized = optimizeSubwayEpisodeCurtainDrops(document);
              onChange(
                optimized.nextDocument,
                `작중 시간순은 보존한 채 ${optimized.promotedEpisodeCount}개 회차의 고충격 합류 사건을 엔딩 커튼드롭으로 배치했어요.`,
              );
            }}
            className={`${BTN_BASE} border-accent/50 bg-accent-soft text-accent`}
          >
            <Flame className="size-3.5" aria-hidden="true" />
            <span>회차 엔딩 절단신공 승격</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="subway-export-curtain-svg-btn"
          disabled={document.events.length === 0}
          onClick={() => {
            triggerStoryTextDownload(
              `${safeTitle}-curtain-drops.curtain-drops.svg`,
              exportSubwayEpisodeCurtainDropsSvg(document),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN_BASE} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>커튼드롭 차트(.svg)</span>
        </button>
      </div>
    </div>
  );
}
