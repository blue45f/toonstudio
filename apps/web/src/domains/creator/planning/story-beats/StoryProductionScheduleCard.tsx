/**
 * 웹툰 스튜디오 5개 공정별 예상 공수(M/H) · 주경로법(CPM) 5인 분업 병렬 임계경로 스케줄러 ·
 * 준-몬테카를로 PERT(1,024회) 마감 리스크 S-Curve(`.svg`) · 유한 인력 평준화(RCPSP) & EVM 제작원가/손익분기 대시보드(`.svg`) ·
 * 25화 시즌 세이브 원고 소진 & Banister 누적 손목/인지 피로(RSI) 런웨이(`.svg`) · 어시스턴트 파트 배정 콜시트(`.csv`) 출고 카드.
 */
import { Activity, BarChart3, BookMarked, CalendarClock, Clock, Download, FileSpreadsheet, Printer, ShieldCheck, TrendingUp } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  exportStudioCallSheetCsv,
  exportStudioCpmGanttSvg,
  scheduleStudioCpmPipeline,
} from "./story-cpm-gantt-pipeline-scheduler";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  auditVendorOutsourcingHandoffSpecs,
  backfillMissingVendorHandoffSpecs,
  exportVendorHandoffSlaJson,
} from "./story-outsourcing-vendor-sla-qc-scorecard";
import {
  exportPertRiskSCurveSvg,
  simulateStudioPertDeadlineRisk,
} from "./story-pert-deadline-monte-carlo";
import {
  balanceEpisodeWorkloadForDeadline,
  estimateEpisodeProductionWorkload,
} from "./story-production-workload-estimator";
import {
  exportStudioRcpspAndEvmDashboardSvg,
  solveStudioRcpspAndEarnedValue,
} from "./story-rcpsp-budget-evm-optimizer";
import {
  exportSeasonBufferRunwaySvg,
  simulateSeasonBufferAndErgonomics,
  stabilizeEpisodeForSeasonRunway,
} from "./story-season-manuscript-buffer-ergonomics";
import { analyzeCreatorErgonomicSprints, exportCreatorErgonomicSprintTsv, relieveHeavyStrokeFatigueStreaks } from "./story-studio-ergonomic-rsi-pomodoro-planner";
import {
  exportStudioMgRsSettlementTsv,
  simulateStudioMgRsSettlement,
} from "./story-studio-mg-rs-settlement-simulator";
import {
  exportTankobonCoverSpineWrapSvg,
  exportTankobonImpositionBlueprintJson,
  planTankobonImpositionAndSpine,
  prepareDocumentForTankobonPrint,
} from "./story-tankobon-imposition-spine-planner";

export interface StoryProductionScheduleCardProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryProductionScheduleCard({
  document,
  disabled = false,
  onUpdateDocument,
}: StoryProductionScheduleCardProps) {
  const report = useMemo(() => estimateEpisodeProductionWorkload(document), [document]);
  const cpm = useMemo(() => scheduleStudioCpmPipeline(document), [document]);
  const pert = useMemo(
    () => simulateStudioPertDeadlineRisk(document, { cpmReport: cpm }),
    [document, cpm],
  );
  const rcpsp = useMemo(
    () => solveStudioRcpspAndEarnedValue(document, { studioConcurrencyCap: 2, cpmReport: cpm }),
    [document, cpm],
  );
  const seasonRunway = useMemo(() => simulateSeasonBufferAndErgonomics(document), [document]);
  const tankobon = useMemo(() => planTankobonImpositionAndSpine(document), [document]);
  const mgRsSettlement = useMemo(() => simulateStudioMgRsSettlement(document), [document]);
  const vendorSla = useMemo(() => auditVendorOutsourcingHandoffSpecs(document), [document]);
  const ergonomics = useMemo(() => analyzeCreatorErgonomicSprints(document), [document]);

  const safeBaseName = (document.title.trim() || "studio-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  const handleBalanceWorkload = () => {
    if (disabled || document.cuts.length === 0) return;
    onUpdateDocument(
      (prev) => balanceEpisodeWorkloadForDeadline(prev).nextDocument,
      "클라이맥스·엔딩 임팩트는 유지한 채 중간 설명 컷 구도와 3D 룸 배치를 최적화해 주간 제작 공수를 절감했어요.",
    );
  };

  const handleStabilizeSeasonRunway = () => {
    if (disabled || document.cuts.length === 0) return;
    onUpdateDocument(
      (prev) => stabilizeEpisodeForSeasonRunway(prev).nextDocument,
      "대사 원문과 클라이맥스·엔딩 임팩트는 보존한 채 비핵심 전환 컷 공수를 안정화해 25화 시즌 세이브 런웨이를 연장했어요.",
    );
  };

  const handleExportGanttSvg = () => {
    if (disabled || cpm.tasks.length === 0) return;
    const svg = exportStudioCpmGanttSvg(document.title, cpm);
    triggerStoryTextDownload(`${safeBaseName}-cpm-gantt.svg`, svg, "image/svg+xml;charset=utf-8");
  };

  const handleExportCallSheetCsv = () => {
    if (disabled || cpm.tasks.length === 0) return;
    const csv = exportStudioCallSheetCsv(cpm);
    triggerStoryTextDownload(`${safeBaseName}-studio-callsheet.csv`, csv, "text/csv;charset=utf-8");
  };

  const handleExportPertSCurveSvg = () => {
    if (disabled || cpm.tasks.length === 0) return;
    const svg = exportPertRiskSCurveSvg(document.title, pert);
    triggerStoryTextDownload(`${safeBaseName}-pert-risk-scurve.svg`, svg, "image/svg+xml;charset=utf-8");
  };

  const handleExportRcpspEvmSvg = () => {
    if (disabled || rcpsp.leveledTasks.length === 0) return;
    const svg = exportStudioRcpspAndEvmDashboardSvg(document.title, rcpsp);
    triggerStoryTextDownload(`${safeBaseName}-rcpsp-evm.svg`, svg, "image/svg+xml;charset=utf-8");
  };

  const handleExportSeasonBufferSvg = () => {
    if (disabled || seasonRunway.trajectory.length === 0) return;
    const svg = exportSeasonBufferRunwaySvg(document.title, seasonRunway);
    triggerStoryTextDownload(
      `${safeBaseName}-season-buffer-runway.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  const badgeTone =
    report.scheduleRisk === "overloaded"
      ? "text-warn"
      : report.scheduleRisk === "tight"
        ? "text-accent"
        : "text-good";

  return (
    <div
      data-testid="story-production-schedule-card"
      className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 font-bold text-fg">
          <Clock className="size-3.5 text-accent" aria-hidden="true" />
          <span>스튜디오 5파트 공수 · 25화 세이브 런웨이 · RCPSP/EVM 손익분기</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span
            data-testid="story-ergonomic-sprint-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              ergonomics.needsErgonomicRelief ? "border-warn/40 bg-warn/10 text-warn" : "border-good/40 bg-good/10 text-good"
            }`}
          >
            {ergonomics.summaryKo}
          </span>
          <span
            data-testid="story-vendor-sla-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              vendorSla.isVendorHandoffClean
                ? "border-good/40 bg-good/10 text-good"
                : "border-warn/40 bg-warn/10 text-warn"
            }`}
          >
            {vendorSla.summaryKo}
          </span>
          <span
            data-testid="story-mg-rs-crossover-badge"
            className="rounded border border-accent/40 bg-accent-soft px-1.5 py-0.5 font-semibold text-accent"
          >
            {mgRsSettlement.summaryKo}
          </span>
          <span
            data-testid="story-tankobon-spine-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              tankobon.printReady
                ? "border-good/40 bg-good/10 text-good"
                : "border-line bg-panel text-fg-2"
            }`}
          >
            단행본 책등 {tankobon.spineWidthMm}mm · {tankobon.volumePageCount}p
          </span>
          <span
            data-testid="story-season-buffer-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              seasonRunway.sustainableFullSeason
                ? "border-good/40 bg-good/10 text-good"
                : "border-warn/40 bg-warn/10 text-warn"
            }`}
          >
            {seasonRunway.stockoutEpisodeNumber !== null
              ? `세이브 ${seasonRunway.stockoutEpisodeNumber}화 소진 · 권장 ${seasonRunway.recommendedInitialReserve}화`
              : `25화 잔여 ${Math.max(0, seasonRunway.minReserveEpisodes).toFixed(1)}화 · 피로 ${seasonRunway.peakErgonomicFatigueScore}점`}
          </span>
          <span
            data-testid="story-rcpsp-evm-badge"
            className="rounded border border-good/40 bg-good/10 px-1.5 py-0.5 font-semibold text-good"
          >
            2인팀 {rcpsp.leveledMakespanHours}h · BEP {rcpsp.evm.breakEvenPaidReaders.toLocaleString()}명
          </span>
          <span
            data-testid="story-pert-p95-badge"
            className="rounded border border-line bg-panel px-1.5 py-0.5 font-semibold text-fg-2"
          >
            P95 {pert.p95MakespanH}h · 정시 {pert.onTimeProbabilityPct}%
          </span>
          <span
            data-testid="story-cpm-makespan-badge"
            className="rounded border border-accent/40 bg-accent-soft px-1.5 py-0.5 font-semibold text-accent"
          >
            병렬 {cpm.makespanHours}h ({cpm.parallelSpeedupRatio}x 가속)
          </span>
          <span
            data-testid="story-workload-hours-badge"
            className={`font-semibold ${badgeTone}`}
          >
            잔여 {report.remainingManHours}h / 기준 {report.weeklyDeadlineBudgetHours}h
          </span>
        </div>
      </div>

      <p className="text-fg-2 tabular-nums">
        {seasonRunway.summaryKo} · {rcpsp.summaryKo} · {pert.summaryKo}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="story-balance-workload-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={handleBalanceWorkload}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <CalendarClock className="size-3.5 text-accent" aria-hidden="true" />
          <span>주간 마감 공수 밸런싱</span>
        </button>
        <button
          type="button"
          data-testid="story-stabilize-season-runway-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={handleStabilizeSeasonRunway}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <ShieldCheck className="size-3.5 text-accent" aria-hidden="true" />
          <span>25화 세이브 런웨이 안정화</span>
        </button>
        <button
          type="button"
          data-testid="story-export-season-buffer-svg-btn"
          disabled={disabled || seasonRunway.trajectory.length === 0}
          onClick={handleExportSeasonBufferSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Activity className="size-3.5 text-accent" aria-hidden="true" />
          <span>25화 세이브 런웨이(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-rcpsp-evm-svg-btn"
          disabled={disabled || rcpsp.leveledTasks.length === 0}
          onClick={handleExportRcpspEvmSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <BarChart3 className="size-3.5 text-accent" aria-hidden="true" />
          <span>인력 평준화·손익표(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-cpm-gantt-svg-btn"
          disabled={disabled || cpm.tasks.length === 0}
          onClick={handleExportGanttSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>간트 공정표(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-pert-scurve-svg-btn"
          disabled={disabled || cpm.tasks.length === 0}
          onClick={handleExportPertSCurveSvg}
          className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
        >
          <TrendingUp className="size-3.5" aria-hidden="true" />
          <span>PERT 마감 S-Curve(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-prepare-tankobon-bleed-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            onUpdateDocument(
              (prev) => prepareDocumentForTankobonPrint(prev).nextDocument,
              "단행본 사방 3mm 재단선·미히라키 제책 노도 여백과 칸 테두리 두께(2px+)를 인쇄 안전 규격으로 정돈했어요.",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Printer className="size-3.5 text-accent" aria-hidden="true" />
          <span>단행본 재단·제책 여백 보정</span>
        </button>
        <button
          type="button"
          data-testid="story-export-tankobon-cover-svg-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-tankobon-cover.cover-template.svg`,
              exportTankobonCoverSpineWrapSvg(document, tankobon),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <BookMarked className="size-3.5 text-accent" aria-hidden="true" />
          <span>단행본 표지·책등 칼선(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-tankobon-imposition-json-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-tankobon-16p.imposition.json`,
              exportTankobonImpositionBlueprintJson(document),
              "application/json;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <BookMarked className="size-3.5 text-accent" aria-hidden="true" />
          <span>16쪽 대첩 조판표(.json)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-mg-rs-tsv-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-mg-rs-settlement.tsv`,
              exportStudioMgRsSettlementTsv(mgRsSettlement),
              "text/tab-separated-values;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileSpreadsheet className="size-3.5 text-accent" aria-hidden="true" />
          <span>MG·RS 정산표(.tsv)</span>
        </button>
        {!vendorSla.isVendorHandoffClean ? (
          <button
            type="button"
            data-testid="story-backfill-vendor-sla-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => backfillMissingVendorHandoffSpecs(prev).nextDocument,
                `외주 4파트 인계 시방이 비어 있던 ${vendorSla.gaps.length}컷의 구도·장소·조명·소재 참조를 자동 보강했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            <span>외주 발주 시방 보강 ({vendorSla.gaps.length}컷)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-vendor-sla-json-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-vendor-handoff.handoff-sla.json`,
              exportVendorHandoffSlaJson(document),
              "application/json;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileSpreadsheet className="size-3.5 text-accent" aria-hidden="true" />
          <span>외주 SLA 시방서(.json)</span>
        </button>
        {ergonomics.needsErgonomicRelief ? (
          <button
            type="button"
            data-testid="story-relieve-ergonomic-streak-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => relieveHeavyStrokeFatigueStreaks(prev).nextDocument,
                `고밀도 작화 3연속 과부하 ${ergonomics.heavyStreakCutIds.length}컷의 비핵심 구도·효과선 부하를 완화했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            <span>손목 과부하 연속 완화 ({ergonomics.heavyStreakCutIds.length}컷)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-ergonomic-sprint-tsv-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={() => {
            if (disabled || document.cuts.length === 0) return;
            triggerStoryTextDownload(`${safeBaseName}-ergonomic-sprints.ergonomics.tsv`, exportCreatorErgonomicSprintTsv(ergonomics), "text/tab-separated-values;charset=utf-8");
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileSpreadsheet className="size-3.5 text-accent" aria-hidden="true" />
          <span>50/10 작화 스프린트(.tsv)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-callsheet-csv-btn"
          disabled={disabled || cpm.tasks.length === 0}
          onClick={handleExportCallSheetCsv}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileSpreadsheet className="size-3.5 text-accent" aria-hidden="true" />
          <span>파트 배정표(.csv)</span>
        </button>
      </div>
    </div>
  );
}
