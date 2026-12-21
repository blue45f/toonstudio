/**
 * 컷 일괄 작업 영역 내 회차 샷 스케일 변주(토킹헤드 연속 고착 타파) 리프 툴바.
 */
import { Camera, Download } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditEpisodeShotScaleVariety,
  diversifyMonotonousShotRuns,
  exportEpisodeShotVarietyMatrixTsv,
} from "./story-episode-shot-rhythm-variety-director";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";

export interface StoryEpisodeShotVarietyToolbarProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryEpisodeShotVarietyToolbar({
  document: storyDoc,
  disabled = false,
  onUpdateDocument,
}: StoryEpisodeShotVarietyToolbarProps) {
  const report = useMemo(() => auditEpisodeShotScaleVariety(storyDoc), [storyDoc]);
  const safeName = (storyDoc.title.trim() || "episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs [word-break:keep-all]">
      <span data-testid="story-shot-variety-badge" className="font-semibold text-fg-2 tabular-nums">
        {report.summaryKo}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {report.hasTalkingHeadMonotony ? (
          <button
            type="button"
            data-testid="story-diversify-shot-runs-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => diversifyMonotonousShotRuns(prev).nextDocument,
                "대사와 이미지는 그대로 보존하고 연속 동일 프레이밍 구간에 텐션 맞춤 샷 변주를 배치했어요.",
              );
            }}
            className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
          >
            <Camera className="size-3.5" aria-hidden="true" />
            <span>연속 동일 샷 변주 ({report.monotonousRuns.length}구간)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-shot-variety-tsv-btn"
          disabled={disabled || storyDoc.cuts.length === 0}
          onClick={() => {
            if (disabled || storyDoc.cuts.length === 0) return;
            triggerStoryTextDownload(
              `${safeName}-shot-variety.shot-variety.tsv`,
              exportEpisodeShotVarietyMatrixTsv(storyDoc),
              "text/tab-separated-values;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>샷 변주표(.tsv)</span>
        </button>
      </div>
    </div>
  );
}
