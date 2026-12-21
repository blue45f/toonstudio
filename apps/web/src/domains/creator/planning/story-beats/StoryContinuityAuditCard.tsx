/**
 * 체호프의 총 복선 식재·회수 아크, 발화 인물·소품 에셋 참조 누락, 동일 장소 조명 급변,
 * 다중 에이전트 인식론적 정보 누수·극적 아이러니 서스펜스 및
 * 고전 카메라 연출 문법(180° 시선축·30° 점프컷 방지·샷 스케일 변주)을 통합 감사하는 서사·연출 연속성 카드.
 */
import { Camera, CheckCircle2, ClipboardCheck, Clock, Compass, Eye, GitBranch, MapPin, TableProperties } from "lucide-react";
import { useMemo } from "react";
import {
  exportAllenAlibiProofTableTsv,
  resolveEpisodeAlibiParadoxes,
  verifyEpisodeAllenAlibiTimeline,
} from "./story-allen-alibi-timeline-verifier";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditCinematographyAxisAndJumpCuts,
  exportOverheadFloorplanCameraPlotSvg,
  harmonizeCinematographyGrammarAcrossCuts,
} from "./story-cinematography-axis-jumpcut-director";
import {
  analyzePanelTransitionTaxonomy,
  diversifyMonotonousPanelTransitions,
  exportPanelTransitionTaxonomySvg,
} from "./story-cut-transition-taxonomy-balancer";
import {
  auditEpistemicKnowledgeAndIrony,
  exportEpistemicKnowledgeMatrixSvg,
  repairEpistemicKnowledgeLeaks,
} from "./story-epistemic-knowledge-auditor";
import {
  auditEyelineAndScreenDirection,
  exportEyelineShotReverseDiagramSvg,
  harmonizeEyelineReverseShotPairing,
} from "./story-eyeline-screen-direction-auditor";
import {
  auditEpisodeForeshadowAndContinuity,
  harmonizeEpisodeForeshadowAndContinuity,
} from "./story-foreshadow-continuity-auditor";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  auditSpatialPropAndChronologyState,
  exportSceneStateContinuityTableTsv,
  repairSpatialTransitionsAndPropState,
} from "./story-spatial-continuity-prop-tracker";

export interface StoryContinuityAuditCardProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryContinuityAuditCard({
  document,
  disabled = false,
  onUpdateDocument,
}: StoryContinuityAuditCardProps) {
  const report = useMemo(() => auditEpisodeForeshadowAndContinuity(document), [document]);
  const epistemic = useMemo(() => auditEpistemicKnowledgeAndIrony(document), [document]);
  const cinema = useMemo(() => auditCinematographyAxisAndJumpCuts(document), [document]);
  const supervisor = useMemo(() => auditSpatialPropAndChronologyState(document), [document]);
  const alibi = useMemo(() => verifyEpisodeAllenAlibiTimeline(document), [document]);
  const eyeline = useMemo(() => auditEyelineAndScreenDirection(document), [document]);
  const transitionTax = useMemo(() => analyzePanelTransitionTaxonomy(document), [document]);

  const safeBaseName = (document.title.trim() || "story-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  const handleHarmonize = () => {
    if (disabled || document.cuts.length === 0) return;
    onUpdateDocument(
      (prev) => harmonizeEpisodeForeshadowAndContinuity(prev).nextDocument,
      "미회수 복선 회수, 발화자·소품 에셋 참조 연결, 동일 장소 조명 연속성을 1클릭으로 정합했어요.",
    );
  };

  const handleRepairEpistemicLeaks = () => {
    if (disabled || epistemic.leakFindings.length === 0) return;
    onUpdateDocument(
      (prev) => repairEpistemicKnowledgeLeaks(prev).nextDocument,
      `미목격 비밀 발화(정보 누수) ${epistemic.leakFindings.length}건을 기원 컷 동석 목격 연결로 정합했어요.`,
    );
  };

  const handleHarmonizeCinemaGrammar = () => {
    if (disabled || cinema.grammarClean) return;
    onUpdateDocument(
      (prev) => harmonizeCinematographyGrammarAcrossCuts(prev).nextDocument,
      `180도 시선축 역전·30도 점프컷·단조 샷 사이즈 ${cinema.violations.length}건을 대사 손실 없이 카메라 앵글과 렌즈 배율로 보정했어요.`,
    );
  };

  const handleExportEpistemicMatrixSvg = () => {
    if (disabled || document.cuts.length === 0) return;
    const svg = exportEpistemicKnowledgeMatrixSvg(document.title, epistemic);
    triggerStoryTextDownload(
      `${safeBaseName}-epistemic-matrix.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  const handleExportCameraFloorplanSvg = () => {
    if (disabled || document.cuts.length === 0) return;
    const svg = exportOverheadFloorplanCameraPlotSvg(document.title, document);
    triggerStoryTextDownload(
      `${safeBaseName}-camera-floorplan.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  return (
    <div
      data-testid="story-continuity-audit-card"
      className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 font-bold text-fg">
          <GitBranch className="size-3.5 text-accent" aria-hidden="true" />
          <span>복선 회수 · 인지 알리바이 · 180° 카메라 연출 문법</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span
            data-testid="story-transition-taxonomy-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              transitionTax.needsAspectBreathing
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            {transitionTax.summaryKo}
          </span>
          <span
            data-testid="story-eyeline-match-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              eyeline.isEyelineClean
                ? "border-good/45 bg-good/10 text-good"
                : "border-warn/45 bg-warn/10 text-warn"
            }`}
          >
            {eyeline.summaryKo}
          </span>
          <span
            data-testid="story-allen-alibi-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              alibi.alibiConsistent
                ? "border-good/45 bg-good/10 text-good"
                : "border-warn/45 bg-warn/10 text-warn"
            }`}
          >
            {alibi.alibiConsistent
              ? `알리바이 ${alibi.chronologyScore}점`
              : `알리바이 모순 ${alibi.paradoxes.length}건`}
          </span>
          <span
            data-testid="story-spatial-supervisor-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              supervisor.isSupervisorClean
                ? "border-good/45 bg-good/10 text-good"
                : "border-warn/45 bg-warn/10 text-warn"
            }`}
          >
            {supervisor.isSupervisorClean
              ? "공간·시간·소품 정합"
              : `공간·소품 주의 ${supervisor.findings.length}건`}
          </span>
          <span
            data-testid="story-cinema-grammar-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              cinema.grammarClean
                ? "border-good/45 bg-good/10 text-good"
                : "border-warn/45 bg-warn/10 text-warn"
            }`}
          >
            {cinema.grammarClean
              ? `카메라 문법 ${cinema.grammarScore}점`
              : `180°·점프컷 주의 ${cinema.violations.length}건`}
          </span>
          <span
            data-testid="story-epistemic-audit-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              epistemic.epistemicClean
                ? "border-accent/40 bg-accent-soft text-accent"
                : "border-warn/45 bg-warn/10 text-warn"
            }`}
          >
            {epistemic.epistemicClean
              ? `아이러니 ${epistemic.dramaticIronyWindows.length}구간`
              : `정보 누수 ${epistemic.leakFindings.length}건`}
          </span>
          <span
            data-testid="story-continuity-score-badge"
            className={`font-semibold ${report.isClean ? "text-good" : "text-warn"}`}
          >
            연속성 {report.continuityScore}점 ({report.isClean ? "정합 완료" : "보정 권장"})
          </span>
        </div>
      </div>

      <p className="text-fg-2 tabular-nums">
        {report.summaryKo} · {cinema.summaryKo}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="story-harmonize-continuity-btn"
          disabled={disabled || document.cuts.length === 0 || report.isClean}
          onClick={handleHarmonize}
          className={`${BTN} ${
            report.isClean
              ? "border-line bg-panel text-fg-3"
              : "border-accent/50 bg-accent-soft text-accent"
          }`}
        >
          <CheckCircle2 className="size-3.5" aria-hidden="true" />
          <span>{report.isClean ? "복선·연속성 클린" : "복선·연속성 1클릭 정합"}</span>
        </button>

        {!cinema.grammarClean ? (
          <button
            type="button"
            data-testid="story-harmonize-cinema-grammar-btn"
            disabled={disabled}
            onClick={handleHarmonizeCinemaGrammar}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Camera className="size-3.5" aria-hidden="true" />
            <span>180°·점프컷 연출 보정 ({cinema.violations.length}건)</span>
          </button>
        ) : null}

        {!epistemic.epistemicClean ? (
          <button
            type="button"
            data-testid="story-repair-epistemic-leaks-btn"
            disabled={disabled}
            onClick={handleRepairEpistemicLeaks}
            className={`${BTN} border-accent bg-accent text-on-accent`}
          >
            <Eye className="size-3.5" aria-hidden="true" />
            <span>정보 누수 자동 보정 ({epistemic.leakFindings.length}건)</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-camera-floorplan-svg-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={handleExportCameraFloorplanSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Compass className="size-3.5 text-accent" aria-hidden="true" />
          <span>부감 카메라 동선도(.svg)</span>
        </button>

        {!supervisor.isSupervisorClean ? (
          <button
            type="button"
            data-testid="story-repair-spatial-prop-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => repairSpatialTransitionsAndPropState(prev).nextDocument,
                `급작 공간 이동 설정샷·시간대 역행·파손 소품 상태 모순 ${supervisor.findings.length}건을 정합했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <MapPin className="size-3.5" aria-hidden="true" />
            <span>공간·시간·소품 보정 ({supervisor.findings.length}건)</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-supervisor-tsv-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-script-supervisor.tsv`,
              exportSceneStateContinuityTableTsv(supervisor),
              "text/tab-separated-values;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <ClipboardCheck className="size-3.5 text-accent" aria-hidden="true" />
          <span>슈퍼바이저 점검표(.tsv)</span>
        </button>

        {!alibi.alibiConsistent ? (
          <button
            type="button"
            data-testid="story-resolve-allen-alibi-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => resolveEpisodeAlibiParadoxes(prev).nextDocument,
                `Allen 시간 대수 동시 공간 점유·무전환 이동 모순 ${alibi.paradoxes.length}건을 대사 보존 조건으로 정합했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Clock className="size-3.5" aria-hidden="true" />
            <span>알리바이 시간선 보정 ({alibi.paradoxes.length}건)</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-allen-alibi-tsv-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-allen-alibi.alibi.tsv`,
              exportAllenAlibiProofTableTsv(alibi),
              "text/tab-separated-values;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Clock className="size-3.5 text-accent" aria-hidden="true" />
          <span>알리바이 검증표(.alibi.tsv)</span>
        </button>

        {!eyeline.isEyelineClean ? (
          <button
            type="button"
            data-testid="story-harmonize-eyeline-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => harmonizeEyelineReverseShotPairing(prev).nextDocument,
                `대화 컷 좌우 시선 방향과 고저각 ${eyeline.findings.length}건을 리버스 교차 구도로 정합했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Eye className="size-3.5" aria-hidden="true" />
            <span>시선 방향 교차 보정 ({eyeline.findings.length}건)</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-eyeline-svg-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-eyeline-match.svg`,
              exportEyelineShotReverseDiagramSvg(document.title, document),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Compass className="size-3.5 text-accent" aria-hidden="true" />
          <span>시선 대응표(.svg)</span>
        </button>

        {transitionTax.needsAspectBreathing ? (
          <button
            type="button"
            data-testid="story-diversify-transitions-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => diversifyMonotonousPanelTransitions(prev).nextDocument,
                `단조 대화 두상 연속 ${transitionTax.talkingHeadStreakCutIds.length}곳에 대사 손실 없이 공간·소품 인서트 정경 여운을 보강했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Camera className="size-3.5" aria-hidden="true" />
            <span>정경 여운 컷 변주 ({transitionTax.talkingHeadStreakCutIds.length}곳)</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-transitions-svg-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-panel-transitions.transitions.svg`,
              exportPanelTransitionTaxonomySvg(document.title, transitionTax),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <GitBranch className="size-3.5 text-accent" aria-hidden="true" />
          <span>6종 전환 분포(.svg)</span>
        </button>

        <button
          type="button"
          data-testid="story-export-epistemic-matrix-svg-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={handleExportEpistemicMatrixSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <TableProperties className="size-3.5 text-accent" aria-hidden="true" />
          <span>인지 매트릭스(.svg)</span>
        </button>
      </div>
    </div>
  );
}
