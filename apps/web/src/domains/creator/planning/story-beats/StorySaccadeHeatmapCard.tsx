/**
 * 375px 모바일 시선 도약(Saccade) 궤적 SVG 미니맵 · 우하단 엄지 가림 회피 ·
 * 힘 기반(Spring-Damper) 말풍선 얼굴 회피·Z-Flow 읽기 순서 청사진(`.svg`) 및
 * W3C EPUB 3.3 Guided View(`region-nav.xhtml`) 탭 투 줌 내비게이션 출고 카드.
 */
import { BookOpen, Eye, Hand, MessageSquare } from "lucide-react";
import { useMemo } from "react";
import {
  buildEpub33RegionNavXhtml,
  exportBalloonZFlowBlueprintSvg,
  solveEpisodeBalloonAndGuidedEpub,
} from "./story-balloon-spring-and-guided-epub";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  MOBILE_SACCADE_VIEWPORT_W,
  analyzeMobileSaccadeEyeFlow,
  reflowEpisodeForThumbSafeEyeFlow,
} from "./story-mobile-saccade-heatmap";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";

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
  const balloonReport = useMemo(
    () => solveEpisodeBalloonAndGuidedEpub(document),
    [document],
  );
  if (document.cuts.length === 0) return null;

  const safeBaseName = (document.title.trim() || "webtoon-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  const previewH = 92;
  const totalH = Math.max(1, report.totalStripHeightPx);
  const projectY = (y: number) =>
    Number(Math.max(8, Math.min(previewH - 8, (y / totalH) * (previewH - 12) + 6)).toFixed(1));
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

  const handleExportBalloonSvg = () => {
    const svg = exportBalloonZFlowBlueprintSvg(document);
    triggerStoryTextDownload(
      `${safeBaseName}-balloon-zflow.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  const handleExportEpub33Nav = () => {
    const xhtml = buildEpub33RegionNavXhtml(document);
    triggerStoryTextDownload(
      `${safeBaseName}-region-nav.xhtml`,
      xhtml,
      "application/xhtml+xml;charset=utf-8",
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
          <span>375px 시선 도약 · 말풍선 얼굴 회피 · EPUB 3.3 Guided View</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span
            data-testid="story-balloon-zflow-badge"
            className="rounded border border-accent/40 bg-accent-soft px-1.5 py-0.5 font-semibold text-accent"
          >
            말풍선 겹침 {balloonReport.totalOverlapAreaPx2}px² ·{" "}
            {balloonReport.allZFlowClean ? "Z-Flow 정순" : "순서 점검"}
          </span>
          <span
            data-testid="story-saccade-score-badge"
            className={`font-semibold ${hasIssues ? "text-warn" : "text-good"}`}
          >
            시선 흐름 {report.eyeFlowScore}점 · 체류 {report.totalDwellSec}초
          </span>
        </div>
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

      <p className="text-fg-2 tabular-nums">
        {report.summaryKo} · {balloonReport.summaryKo}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="story-reflow-saccade-thumb-btn"
          onClick={handleReflow}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Hand className="size-3.5 text-accent" aria-hidden="true" />
          <span>엄지 회피 · S자 시선 정돈</span>
        </button>
        <button
          type="button"
          data-testid="story-export-balloon-zflow-svg-btn"
          onClick={handleExportBalloonSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <MessageSquare className="size-3.5 text-accent" aria-hidden="true" />
          <span>말풍선 Z-Flow 청사진(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-epub33-guided-xhtml-btn"
          onClick={handleExportEpub33Nav}
          className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
        >
          <BookOpen className="size-3.5" aria-hidden="true" />
          <span>EPUB 3.3 탭확대(.xhtml)</span>
        </button>
      </div>
    </div>
  );
}
