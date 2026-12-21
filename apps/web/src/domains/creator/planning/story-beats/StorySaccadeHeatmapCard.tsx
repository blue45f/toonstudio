/**
 * 375px 모바일 시선 도약(Saccade) 궤적 SVG 미니맵 · 우하단 엄지 가림 회피 ·
 * 엄지 관성 스크롤 운동학(ODE) & 812px 뷰포트 클라이맥스 조기 노출(Spoiler Peek) 차단 여백 조율 ·
 * 힘 기반 말풍선 얼굴 회피·Z-Flow 청사진(`.svg`) 및 W3C EPUB 3.3 Guided View(`region-nav.xhtml`) 카드.
 */
import { ArrowDownUp, BookOpen, Download, Eye, Hand, MessageSquare, TabletSmartphone } from "lucide-react";
import { useMemo } from "react";
import {
  buildEpub33RegionNavXhtml,
  exportBalloonZFlowBlueprintSvg,
  solveEpisodeBalloonAndGuidedEpub,
} from "./story-balloon-spring-and-guided-epub";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  analyzeBiomechanicalThumbAndFoldableBreakpoints,
  exportMultiFormFactorViewportMatrixSvg,
  optimizeCutFramingForMultiFormFactor,
} from "./story-fitts-thumb-ergonomics-and-svg-slices";
import {
  MOBILE_SACCADE_VIEWPORT_W,
  analyzeMobileSaccadeEyeFlow,
  reflowEpisodeForThumbSafeEyeFlow,
} from "./story-mobile-saccade-heatmap";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  calibrateEpisodeVerticalScrollPacing,
  exportVerticalScrollPacingStripSvg,
  simulateWebtoonThumbScrollKinematics,
} from "./story-scroll-velocity-gutter-director";
import {
  auditBalloonTailPointerCollisions,
  exportBalloonTailAttributionSvg,
  uncrossEpisodeBalloonTailPointers,
} from "./story-balloon-tail-pointer-collision-solver";
import { analyzePanelHeightDramaticHierarchy, exportPanelHeightHierarchySvg, orchestrateDramaticPanelHeightHierarchy } from "./story-panel-aspect-dramatic-weight-composer";
import {
  auditEpisodeSfxLettering,
  exportEpisodeVectorSfxDecalSheetSvg,
  orchestrateEpisodeSfxLettering,
} from "./story-sfx-vector-lettering-composer";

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
  const scrollKinematics = useMemo(
    () => simulateWebtoonThumbScrollKinematics(document),
    [document],
  );
  const formFactorQa = useMemo(
    () => analyzeBiomechanicalThumbAndFoldableBreakpoints(document),
    [document],
  );
  const sfxAudit = useMemo(() => auditEpisodeSfxLettering(document), [document]);
  const tailAudit = useMemo(() => auditBalloonTailPointerCollisions(document), [document]);
  const panelWeights = useMemo(() => analyzePanelHeightDramaticHierarchy(document), [document]);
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
  const hasScrollPacingIssues =
    scrollKinematics.spoilerPeekViolationCount > 0 ||
    scrollKinematics.rushedTransitionCount > 0;

  const handleReflow = () => {
    onUpdateDocument(
      (prev) => reflowEpisodeForThumbSafeEyeFlow(prev).nextDocument,
      "우하단 엄지 가림 구역과 급격한 좌우 시선 도약을 S자 안전 동선으로 정돈했어요.",
    );
  };

  const handleCalibrateScrollPacing = () => {
    onUpdateDocument(
      (prev) => calibrateEpisodeVerticalScrollPacing(prev).nextDocument,
      "812px 모바일 뷰포트 하단 클라이맥스 스포일러 노출을 차단하고 장소·회상 여백 호흡을 조율했어요.",
    );
  };

  const handleExportScrollPacingSvg = () => {
    const svg = exportVerticalScrollPacingStripSvg(document.title, scrollKinematics);
    triggerStoryTextDownload(
      `${safeBaseName}-scroll-kinematics.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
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
          <span>375px 시선 도약 · 엄지 관성 스크롤 여백 · EPUB 3.3 Guided View</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span
            data-testid="story-panel-height-hierarchy-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              panelWeights.needsSplashHierarchy ? "border-warn/45 bg-warn/10 text-warn" : "border-good/45 bg-good/10 text-good"
            }`}
          >
            {panelWeights.summaryKo}
          </span>
          <span
            data-testid="story-balloon-tail-collision-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              tailAudit.allTailsUncrossed
                ? "border-good/45 bg-good/10 text-good"
                : "border-warn/45 bg-warn/10 text-warn"
            }`}
          >
            {tailAudit.summaryKo}
          </span>
          <span
            data-testid="story-sfx-lettering-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              sfxAudit.needsSfxOrchestration
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            {sfxAudit.needsSfxOrchestration
              ? `의성어 보완 ${sfxAudit.silentImpactCutNumbers.length + sfxAudit.monotonousRepeatCutNumbers.length}컷`
              : `의성어 조화 ${sfxAudit.sfxHarmonyScore}점`}
          </span>
          <span
            data-testid="story-multiform-foldable-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              formFactorQa.foldableClippedCutNumbers.length > 0
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-line bg-panel text-fg-2"
            }`}
          >
            {formFactorQa.foldableClippedCutNumbers.length > 0
              ? `폴더블 잘림 ${formFactorQa.foldableClippedCutNumbers.length}컷`
              : `멀티기기 ${formFactorQa.crossDeviceScore}점`}
          </span>
          <span
            data-testid="story-scroll-kinematics-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              hasScrollPacingIssues
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            스크롤 {scrollKinematics.totalScrollDurationSec}초 ·{" "}
            {scrollKinematics.spoilerPeekViolationCount > 0
              ? `스포일러 노출 ${scrollKinematics.spoilerPeekViolationCount}곳`
              : "스포일러 격리"}
          </span>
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
        {report.summaryKo} · {scrollKinematics.summaryKo}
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
          data-testid="story-calibrate-scroll-pacing-btn"
          onClick={handleCalibrateScrollPacing}
          className={`${BTN} ${
            hasScrollPacingIssues
              ? "border-warn/50 bg-warn/10 text-warn"
              : "border-line bg-panel text-fg hover:bg-raised"
          }`}
        >
          <ArrowDownUp className="size-3.5 text-accent" aria-hidden="true" />
          <span>스크롤 여백·스포일러 조율</span>
        </button>
        <button
          type="button"
          data-testid="story-export-scroll-pacing-svg-btn"
          onClick={handleExportScrollPacingSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>스크롤 호흡도(.svg)</span>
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
        {(formFactorQa.foldableClippedCutNumbers.length > 0 ||
          formFactorQa.highFittsStrainCutNumbers.length > 0) ? (
          <button
            type="button"
            data-testid="story-optimize-foldable-framing-btn"
            onClick={() =>
              onUpdateDocument(
                (prev) => optimizeCutFramingForMultiFormFactor(prev).nextDocument,
                "폴더블(672×840) 한화면 세로 잘림과 Fitts 엄지 탭 부담을 안전 비율로 조율했어요.",
              )
            }
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <TabletSmartphone className="size-3.5" aria-hidden="true" />
            <span>폴더블·멀티기기 비율 조율</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-multiform-svg-btn"
          onClick={() =>
            triggerStoryTextDownload(
              `${safeBaseName}-multiform-viewport-qa.svg`,
              exportMultiFormFactorViewportMatrixSvg(document.title, formFactorQa),
              "image/svg+xml;charset=utf-8",
            )
          }
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <TabletSmartphone className="size-3.5 text-accent" aria-hidden="true" />
          <span>폴더블·3기기 QA(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-orchestrate-sfx-lettering-btn"
          onClick={() =>
            onUpdateDocument(
              (prev) => orchestrateEpisodeSfxLettering(prev).nextDocument,
              "고긴장 무음 컷과 연속 중복 의성어를 대사 손실 없이 맥락별 음향 궤적으로 조율했어요.",
            )
          }
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Eye className="size-3.5 text-accent" aria-hidden="true" />
          <span>의성어 음향 아크 조율</span>
        </button>
        <button
          type="button"
          data-testid="story-export-sfx-decal-svg-btn"
          onClick={() =>
            triggerStoryTextDownload(
              `${safeBaseName}-vector-sfx-sheet.sfx.svg`,
              exportEpisodeVectorSfxDecalSheetSvg(document),
              "image/svg+xml;charset=utf-8",
            )
          }
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Eye className="size-3.5 text-accent" aria-hidden="true" />
          <span>의성어 벡터 시트(.sfx.svg)</span>
        </button>
        {!tailAudit.allTailsUncrossed ? (
          <button
            type="button"
            data-testid="story-uncross-balloon-tails-btn"
            onClick={() =>
              onUpdateDocument(
                (prev) => uncrossEpisodeBalloonTailPointers(prev).nextDocument,
                `말풍선 꼬리가 X자로 교차하던 ${tailAudit.crossedTailCutIds.length}컷의 좌우 배우 위치와 카메라 측면을 정합했어요.`,
              )
            }
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <MessageSquare className="size-3.5" aria-hidden="true" />
            <span>말풍선 꼬리 X교차 해소</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-balloon-tails-svg-btn"
          onClick={() =>
            triggerStoryTextDownload(
              `${safeBaseName}-balloon-tails.svg`,
              exportBalloonTailAttributionSvg(document),
              "image/svg+xml;charset=utf-8",
            )
          }
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <MessageSquare className="size-3.5 text-accent" aria-hidden="true" />
          <span>말풍선 꼬리 시트(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-orchestrate-panel-weights-btn"
          onClick={() =>
            onUpdateDocument(
              (prev) => orchestrateDramaticPanelHeightHierarchy(prev).nextDocument,
              "원본 픽셀과 대사 손실 없이 클라이맥스 컷 스플래시와 리액션 컷 세로 비중 위계를 조율했어요.",
            )
          }
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <ArrowDownUp className="size-3.5 text-accent" aria-hidden="true" />
          <span>세로 스플래시 위계 조율</span>
        </button>
        <button
          type="button"
          data-testid="story-export-panel-weights-svg-btn"
          onClick={() =>
            triggerStoryTextDownload(
              `${safeBaseName}-panel-weights.panel-weights.svg`,
              exportPanelHeightHierarchySvg(document.title, document),
              "image/svg+xml;charset=utf-8",
            )
          }
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>스플래시 위계도(.svg)</span>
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
