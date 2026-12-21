import { ArrowDownRight, Compass, Download, Grid, LayoutGrid } from "lucide-react";
import { useId, useMemo, useState } from "react";
import type { SketchCutCandidate } from "../studio-sketch-storyboard";
import {
  analyzeContiPageVisualEquilibrium,
  exportContiShotScaleBlueprintSvg,
  rebalanceContiDramaticPanelHierarchy,
} from "./story-conti-camera-framing-classifier";
import {
  auditContiBleedAndSafeTrimZone,
  exportContiTrimCropMarksSvg,
  insetContiPanelsToSafeTrimZone,
} from "./story-conti-bleed-safezone-cropmark-auditor";
import {
  analyzeContiFocalThirdsAndDynamicSlant,
  exportContiSlantedActionMaskSvg,
  shiftContiPanelsToGoldenRatioHierarchy,
} from "./story-conti-diagonal-focal-thirds-solver";
import {
  exportContiBlueLineLayoutGridSvg,
  regularizeContiPanelGrid,
} from "./story-conti-panel-grid-regularizer";
import { auditContiNegativeSpaceBreathing, exportContiWhitespaceGuideSvg, rebalanceContiPageBreathingWhitespace } from "./story-conti-negative-space-breathing-auditor";
import {
  analyzeContiReadingOrderDag,
  canonicalizeContiReadingOrderAndGutters,
  exportContiReadingOrderDagJson,
} from "./story-conti-reading-order-dag-solver";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import { storyImageText as t } from "./story-image-copy";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";

export function StoryContiBoundaryPreview({
  page,
  selectedCutId,
  manuallyEdited,
  disabled,
  onRedetect,
  onSelectCut,
  onNudgeBoundary,
  onRegularizeCuts,
}: {
  readonly page: HandDrawnContiPageDraft;
  readonly selectedCutId: string | null;
  readonly manuallyEdited: boolean;
  readonly disabled: boolean;
  readonly onRedetect: (sensitivity: number) => void;
  readonly onSelectCut: (id: string) => void;
  readonly onNudgeBoundary: (axis: "width" | "height", amount: number) => void;
  readonly onRegularizeCuts?: (
    regularizedCuts: readonly SketchCutCandidate[],
    summaryKo: string,
  ) => void;
}) {
  const [sensitivity, setSensitivity] = useState(page.sensitivity);
  const [confirmRedetect, setConfirmRedetect] = useState(false);
  const helpId = useId();
  const selectedIndex = page.cuts.findIndex((cut) => cut.id === selectedCutId);
  const selectedCut = page.cuts[selectedIndex];
  const gridAudit = useMemo(() => regularizeContiPanelGrid(page.cuts), [page.cuts]);
  const equilibrium = useMemo(() => analyzeContiPageVisualEquilibrium(page.cuts), [page.cuts]);
  const readingDag = useMemo(() => analyzeContiReadingOrderDag(page.cuts), [page.cuts]);
  const goldenSlant = useMemo(
    () => analyzeContiFocalThirdsAndDynamicSlant(page.cuts),
    [page.cuts],
  );
  const safeTrim = useMemo(
    () => auditContiBleedAndSafeTrimZone(page.cuts),
    [page.cuts],
  );
  const whitespace = useMemo(() => auditContiNegativeSpaceBreathing(page.cuts), [page.cuts]);

  const handleCanonicalizeReadingDag = () => {
    if (disabled || page.cuts.length === 0) return;
    const res = canonicalizeContiReadingOrderAndGutters(page.cuts);
    onRegularizeCuts?.(res.nextCuts, res.afterReport.summaryKo);
  };

  const handleExportReadingDagJson = () => {
    if (disabled || page.cuts.length === 0) return;
    const json = exportContiReadingOrderDagJson(page.fileName, page.cuts);
    triggerStoryTextDownload(
      `${page.pageId}-reading-order.reading-dag.json`,
      json,
      "application/json;charset=utf-8",
    );
  };

  const handleRebalanceHierarchy = () => {
    if (disabled || page.cuts.length === 0) return;
    const res = rebalanceContiDramaticPanelHierarchy(page.cuts);
    onRegularizeCuts?.(res.nextCuts, res.afterReport.summaryKo);
  };

  const handleExportShotBlueprintSvg = () => {
    if (disabled || page.cuts.length === 0) return;
    const svg = exportContiShotScaleBlueprintSvg(page.fileName, page.cuts);
    triggerStoryTextDownload(
      `${page.pageId}-shot-equilibrium.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  const redetect = () => {
    setConfirmRedetect(false);
    onRedetect(sensitivity);
  };

  const handleRegularizeGrid = () => {
    if (disabled || page.cuts.length === 0) return;
    onRegularizeCuts?.(gridAudit.regularizedCuts, gridAudit.summaryKo);
  };

  const handleExportBlueLineSvg = () => {
    if (disabled || page.cuts.length === 0) return;
    const svg = exportContiBlueLineLayoutGridSvg(page.fileName, page.cuts, {
      pagePreset: "b5-manga",
      regularizeFirst: true,
    });
    triggerStoryTextDownload(
      `${page.pageId}-blueline-grid.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  return (
    <div className="space-y-2">
      <figure className="m-0 grid justify-items-center gap-2">
        <div data-testid="conti-drawer-visual-stage" className="relative w-full max-w-[32rem] overflow-hidden rounded border border-line bg-card">
          <img
            src={page.pageDataUrl}
            alt={t(`원본 콘티: ${page.fileName}`, `Original storyboard: ${page.fileName}`)}
            width={page.width}
            height={page.height}
            className="block h-auto w-full"
          />
          <div className="absolute inset-0 overflow-hidden">
            {page.cuts.map(({ id, rect }, index) => (
              <button
                type="button"
                key={id}
                disabled={disabled}
                aria-label={t(`감지된 손그림 컷 ${index + 1} 경계 선택`, `Select detected panel ${index + 1} boundary`)}
                aria-pressed={id === selectedCutId}
                onClick={() => onSelectCut(id)}
                data-testid="conti-preview-boundary"
                data-selected={id === selectedCutId}
                className={`absolute border-2 outline outline-1 outline-bg focus-visible:ring-2 focus-visible:ring-accent ${id === selectedCutId ? "border-accent bg-accent/15" : "border-fg"}`}
                style={{
                  left: `${rect.x * 100}%`, top: `${rect.y * 100}%`,
                  width: `${rect.width * 100}%`, height: `${rect.height * 100}%`,
                }}
              >
                <span className={`absolute left-0 top-0 rounded-br px-1.5 text-xs font-bold ${id === selectedCutId ? "bg-accent text-on-accent" : "bg-card text-fg"}`}>
                  {index + 1}
                </span>
              </button>
            ))}
          </div>
        </div>
        <figcaption className="text-xs text-fg-2">
          {selectedIndex < 0
            ? t("아래 목록에서 컷을 선택하면 원본에 표시돼요.", "Select a panel below to highlight its boundary on the original.")
            : t(`원본에서 ${selectedIndex + 1}번 컷의 경계를 보고 있어요.`, `Viewing the boundary of panel ${selectedIndex + 1} on the original.`)}
        </figcaption>
      </figure>
      {selectedCut && (
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-panel p-2">
          <p className="basis-full text-xs font-semibold text-fg tabular-nums">
            {t("선택 컷 경계 미세 조정", "Fine-tune selected panel boundary")}
            {" "}{Math.round(selectedCut.rect.width * 100)}×{Math.round(selectedCut.rect.height * 100)}%
          </p>
          {([
            ["height", 0.04, "세로 넓히기", "Increase height"],
            ["height", -0.04, "세로 줄이기", "Reduce height"],
            ["width", 0.04, "가로 넓히기", "Increase width"],
            ["width", -0.04, "가로 줄이기", "Reduce width"],
          ] as const).map(([axis, delta, ko, en]) => (
            <button key={ko} type="button" disabled={disabled} onClick={() => onNudgeBoundary(axis, delta)}
              className="min-h-11 rounded border border-line bg-card px-2 text-xs text-fg hover:bg-raised disabled:opacity-40">
              {t(ko, en)}
            </button>
          ))}
        </div>
      )}
      <div className="space-y-1.5 rounded-lg border border-line bg-panel px-2.5 py-2 text-xs [word-break:keep-all]">
        <div className="flex flex-wrap items-center justify-between gap-1.5 tabular-nums">
          <span data-testid="conti-grid-alignment-badge" className="font-semibold text-fg-2">
            Z-플로우 {gridAudit.rowCount}단 · 변 오차 {gridAudit.beforeEdgeJitterPct}%
            {gridAudit.beforeOverlapRatio > 0 ? ` · 겹침 ${(gridAudit.beforeOverlapRatio * 100).toFixed(1)}%` : ""}
          </span>
          <span
            data-testid="conti-reading-dag-badge"
            className={`font-semibold ${readingDag.ambiguousForks.length > 0 ? "text-warn" : "text-good"}`}
          >
            {readingDag.summaryKo}
          </span>
          <span data-testid="conti-equilibrium-badge" className="font-semibold text-fg">
            {equilibrium.summaryKo}
          </span>
          <span
            data-testid="conti-golden-thirds-badge"
            className={`font-semibold ${
              goldenSlant.needsGoldenHierarchyShift ? "text-accent" : "text-good"
            }`}
          >
            {goldenSlant.summaryKo}
          </span>
          <span
            data-testid="conti-safe-trim-badge"
            className={`font-semibold ${
              safeTrim.isSafeTrimClean ? "text-good" : "text-warn"
            }`}
          >
            {safeTrim.summaryKo}
          </span>
          <span data-testid="conti-whitespace-breathing-badge" className={`font-semibold ${whitespace.isClaustrophobic ? "text-warn" : "text-good"}`}>
            {whitespace.summaryKo}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onRegularizeCuts ? (
            <>
              <button
                type="button"
                data-testid="conti-regularize-grid-btn"
                disabled={disabled || page.cuts.length === 0}
                onClick={handleRegularizeGrid}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/45 bg-accent-soft px-2.5 text-xs font-semibold text-accent disabled:opacity-40"
              >
                <Grid className="size-3.5" aria-hidden="true" />
                <span>칸 여백·정렬 자동 규격화</span>
              </button>
              <button
                type="button"
                data-testid="conti-canonicalize-reading-dag-btn"
                disabled={disabled || page.cuts.length < 2}
                onClick={handleCanonicalizeReadingDag}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40"
              >
                <ArrowDownRight className="size-3.5 text-accent" aria-hidden="true" />
                <span>시선 순서·행간 정합화</span>
              </button>
              <button
                type="button"
                data-testid="conti-rebalance-hierarchy-btn"
                disabled={disabled || page.cuts.length < 2}
                onClick={handleRebalanceHierarchy}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40"
              >
                <LayoutGrid className="size-3.5 text-accent" aria-hidden="true" />
                <span>클라이맥스 대컷 강약 조율</span>
              </button>
            </>
          ) : null}
          <button
            type="button"
            data-testid="conti-export-reading-dag-json-btn"
            disabled={disabled || page.cuts.length === 0}
            onClick={handleExportReadingDagJson}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>시선 순서 DAG(.json)</span>
          </button>
          <button
            type="button"
            data-testid="conti-export-shot-blueprint-svg-btn"
            disabled={disabled || page.cuts.length === 0}
            onClick={handleExportShotBlueprintSvg}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>샷 스케일 설계도(.svg)</span>
          </button>
          {onRegularizeCuts ? (
            <button
              type="button"
              data-testid="conti-apply-golden-ratio-btn"
              disabled={disabled || page.cuts.length < 2}
              onClick={() => {
                if (disabled || page.cuts.length < 2) return;
                const res = shiftContiPanelsToGoldenRatioHierarchy(page.cuts);
                onRegularizeCuts(res.nextCuts, res.afterReport.summaryKo);
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40"
            >
              <Compass className="size-3.5 text-accent" aria-hidden="true" />
              <span>황금비(1:1.618) 분할 보정</span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid="conti-export-slanted-action-svg-btn"
            disabled={disabled || page.cuts.length === 0}
            onClick={() => {
              if (disabled || page.cuts.length === 0) return;
              triggerStoryTextDownload(
                `${page.pageId}-slanted-golden-panels.svg`,
                exportContiSlantedActionMaskSvg(page.fileName, page.cuts),
                "image/svg+xml;charset=utf-8",
              );
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>사선 액션 칸틀(.svg)</span>
          </button>
          {onRegularizeCuts && !safeTrim.isSafeTrimClean ? (
            <button
              type="button"
              data-testid="conti-inset-safe-trim-btn"
              disabled={disabled || page.cuts.length === 0}
              onClick={() => {
                const res = insetContiPanelsToSafeTrimZone(page.cuts);
                onRegularizeCuts(res.nextCuts, res.afterReport.summaryKo);
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-warn/50 bg-warn/10 px-2.5 text-xs font-semibold text-warn disabled:opacity-40"
            >
              <Grid className="size-3.5" aria-hidden="true" />
              <span>재단 세이프존 인셋 ({safeTrim.trimDangerCutIds.length}칸)</span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid="conti-export-cropmarks-svg-btn"
            disabled={disabled || page.cuts.length === 0}
            onClick={() => {
              if (disabled || page.cuts.length === 0) return;
              triggerStoryTextDownload(
                `${page.pageId}-b5-cropmarks.cropmarks.svg`,
                exportContiTrimCropMarksSvg(page.fileName, page.cuts),
                "image/svg+xml;charset=utf-8",
              );
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>인쇄 재단 돔보(.svg)</span>
          </button>
          {onRegularizeCuts && whitespace.isClaustrophobic ? (
            <button
              type="button"
              data-testid="conti-rebalance-whitespace-btn"
              disabled={disabled || page.cuts.length === 0}
              onClick={() => {
                const res = rebalanceContiPageBreathingWhitespace(page.cuts);
                onRegularizeCuts(res.nextCuts, res.afterReport.summaryKo);
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-warn/50 bg-warn/10 px-2.5 text-xs font-semibold text-warn disabled:opacity-40"
            >
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              <span>과밀 여백 호흡 완화</span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid="conti-export-whitespace-svg-btn"
            disabled={disabled || page.cuts.length === 0}
            onClick={() => {
              if (disabled || page.cuts.length === 0) return;
              triggerStoryTextDownload(`${page.pageId}-whitespace.whitespace.svg`, exportContiWhitespaceGuideSvg(page.fileName, page.cuts), "image/svg+xml;charset=utf-8");
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>여백 호흡도(.svg)</span>
          </button>
          <button
            type="button"
            data-testid="conti-export-blueline-svg-btn"
            disabled={disabled || page.cuts.length === 0}
            onClick={handleExportBlueLineSvg}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>청색 칸틀 원고지(.svg)</span>
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-11 items-center gap-2 text-xs text-fg-2">
          <span>{t("선 감지 민감도", "Line detection sensitivity")}</span>
          <input type="range" min={0} max={100} step={5}
            value={sensitivity}
            aria-describedby={helpId}
            className="w-24 accent-accent"
            onChange={(event) => {
              setSensitivity(Number(event.target.value));
              setConfirmRedetect(false);
            }}
          />
          <span className="tabular-nums">{sensitivity}</span>
        </label>
        <button type="button" disabled={disabled || (sensitivity === page.sensitivity && !manuallyEdited)}
          aria-describedby={helpId}
          onClick={() => { if (manuallyEdited) setConfirmRedetect(true); else redetect(); }}
          className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg disabled:opacity-40">
          {t("이 페이지 다시 감지", "Detect panels on this page again")}
        </button>
      </div>
      <p id={helpId} className="text-xs text-fg-2">
        {t("민감도를 바꿔도 기존 컷은 유지돼요. 다시 감지할 때만 경계가 바뀌어요.", "Moving the slider keeps your current panels. Boundaries change only when you run detection again.")}
      </p>
      {confirmRedetect && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warn bg-panel p-2">
          <p role="status" className="basis-full text-xs text-fg">
            {t("다시 감지하면 이 페이지의 분할·병합·제외 편집이 사라져요.", "Running detection again discards splits, merges and exclusions on this page.")}
          </p>
          <button type="button" disabled={disabled} onClick={redetect} className="min-h-11 rounded-lg border border-warn bg-card px-2 text-xs text-fg">
            {t("편집을 버리고 다시 감지", "Discard edits and detect again")}
          </button>
          <button type="button" onClick={() => setConfirmRedetect(false)} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg">
            {t("편집 유지", "Keep edits")}
          </button>
        </div>
      )}
    </div>
  );
}

export function StoryContiCropThumbnail({ page, rect }: {
  readonly page: HandDrawnContiPageDraft;
  readonly rect: HandDrawnContiPageDraft["cuts"][number]["rect"];
}) {
  const bounds = `${rect.x * page.width} ${rect.y * page.height} ${rect.width * page.width} ${rect.height * page.height}`;
  return (
    <svg viewBox={bounds} preserveAspectRatio="xMidYMid meet" aria-hidden="true"
      className="size-10 shrink-0 overflow-hidden rounded border border-line bg-card">
      <image href={page.pageDataUrl} width={page.width} height={page.height} />
    </svg>
  );
}
