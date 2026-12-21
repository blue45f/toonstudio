/**
 * 375px 모바일 시선 도약(Saccade) 궤적 SVG 미니맵 · 인지 체류 시간 · 우하단 엄지 가림 회피 카드.
 */
import { Eye, Hand } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  MOBILE_SACCADE_VIEWPORT_W,
  analyzeMobileSaccadeEyeFlow,
  reflowEpisodeForThumbSafeEyeFlow,
} from "./story-mobile-saccade-heatmap";

export interface StorySaccadeHeatmapCardProps {
  readonly document: PlotrDocumentState;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StorySaccadeHeatmapCard({
  document,
  onUpdateDocument,
}: StorySaccadeHeatmapCardProps) {
  const report = useMemo(() => analyzeMobileSaccadeEyeFlow(document), [document]);
  if (document.cuts.length === 0) return null;

  const previewH = 92;
  const totalH = Math.max(1, report.totalStripHeightPx);
  const projectY = (y: number) => Number(Math.max(8, Math.min(previewH - 8, (y / totalH) * (previewH - 12) + 6)).toFixed(1));
  const polylinePoints = report.fixations
    .map((f) => `${f.x},${projectY(f.y)}`)
    .join(" ");

  const hasIssues = report.whiplashJumpCount > 0 || report.thumbOcclusionCount > 0;

  const handleReflow = () => {
    onUpdateDocument(
      (prev) => reflowEpisodeForThumbSafeEyeFlow(prev).nextDocument,
      "우하단 엄지 가림 구역과 급격한 좌우 시선 도약을 S자 안전 동선으로 정돈했어요.",
    );
  };

  return (
    <div
      data-testid="story-saccade-heatmap-card"
      className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-bold text-fg">
          <Eye className="size-3.5 text-accent" aria-hidden="true" />
          <span>375px 시선 도약(Saccade) 히트맵 · 엄지 가림 진단</span>
        </span>
        <span
          data-testid="story-saccade-score-badge"
          className={`font-semibold tabular-nums ${hasIssues ? "text-warn" : "text-good"}`}
        >
          시선 흐름 {report.eyeFlowScore}점 · 체류 {report.totalDwellSec}초
        </span>
      </div>

      <svg
        role="img"
        aria-label={`모바일 시선 도약 경로: 고정점 ${report.fixations.length}개, 흐름 ${report.eyeFlowScore}점`}
        data-testid="story-saccade-trail-svg"
        viewBox={`0 0 ${MOBILE_SACCADE_VIEWPORT_W} ${previewH}`}
        className="block h-20 w-full rounded-lg border border-line bg-panel"
      >
        <path
          d={`M 262 ${previewH} A 110 68 0 0 1 ${MOBILE_SACCADE_VIEWPORT_W} 32 L ${MOBILE_SACCADE_VIEWPORT_W} ${previewH} Z`}
          fill="var(--color-warn)"
          opacity={0.14}
        />
        {report.fixations.length >= 2 ? (
          <polyline
            points={polylinePoints}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.82}
          />
        ) : null}
        {report.fixations.map((f, idx) => {
          const cy = projectY(f.y);
          const radius = Math.max(3.2, Math.min(7.5, f.dwellMs / 150));
          return (
            <circle
              key={`${f.cutId}-${f.kind}-${idx}`}
              cx={f.x}
              cy={cy}
              r={radius}
              fill={f.thumbOccluded || f.whiplashFromPrev ? "var(--color-warn)" : "var(--color-accent)"}
              fillOpacity={0.78}
              stroke="var(--color-card)"
              strokeWidth={1}
            />
          );
        })}
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-fg-2 tabular-nums">{report.summaryKo}</p>
        <button
          type="button"
          data-testid="story-reflow-saccade-thumb-btn"
          onClick={handleReflow}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Hand className="size-3.5 text-accent" aria-hidden="true" />
          <span>엄지 회피 · S자 시선 자동 정돈</span>
        </button>
      </div>
    </div>
  );
}
