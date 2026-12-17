/**
 * 생태계 경쟁사 벤치마킹 3대 인터랙티브 SVG 차트 컴포넌트 (+ 사이트 보드 re-export).
 *
 * 1) 6축 SVG 능력 레이더 (현재 구현 솔리드 + 확장/목표 점선 + 선택 경쟁사 중첩 + 표)
 * 2) 웹툰 1화 8개 세부 공정 파이프라인 커버리지 SVG 히트맵 (키보드 행/열 선택 + sr-only 요약)
 * 3) P2P 개인 GPU · 원격 렌더 3축 비교 SVG 다이어그램 (로컬 구현 vs P2P/안전핀 목표 분리)
 */

import { ExternalLink } from "lucide-react";
import { useId, useState, type ReactElement } from "react";

import type { BilingualText } from "./competitor-benchmark-data";
import {
  ECOSYSTEM_BENCHMARK_SITES,
  ECOSYSTEM_RADAR_AXES,
  ECOSYSTEM_STATUS_LABELS,
  EPISODE_PIPELINE_STAGES,
  PIPELINE_HEATMAP_ROWS,
  TOONSTUDIO_CURRENT_RADAR_SCORES,
  TOONSTUDIO_RADAR_SCORES,
  buildEcosystemRadarPolygon,
  buildEcosystemRadarRing,
  computeEcosystemRadarGeometry,
  getEcosystemSiteById,
  getEcosystemSiteDisplayName,
  type EcosystemStatusKind,
  type PipelineCellState,
} from "./ecosystem-benchmark-data";

import { wrapSvgText } from "@/shared/lib/svg-text-wrap";
import { ResponsiveTable } from "@/shared/components/ResponsiveTable";
import { RESPONSIVE_TABLE_NUMERIC_CELL_CLASS } from "@/shared/components/responsive-table-tokens";
import { cn } from "@/shared/lib/utils";

export { P2pGpuComparisonChartView } from "./EcosystemP2pGpuChart";
export { EcosystemSiteBoardView } from "./EcosystemSiteCompareBoard";

export type EcosystemLocale = "ko" | "en";

const RADAR_QUICK_PRESET_IDS = [
  "clip-studio-paint",
  "creco",
  "gather-town",
  "shapr3d",
  "sunshine-moonlight",
  "sheepit-render-farm",
] as const;

const MISSING_STAGE_CELL = {
  state: "handoff-gap" as PipelineCellState,
  note: { ko: "해당 단계 정보가 등록되지 않아 단절·수동 전환 구간으로 간주합니다.", en: "Stage data not mapped; treated as a manual handoff gap." },
};

const COPY = {
  ko: {
    radarTitle: "6축 공개 스펙 능력 레이더 (ToonStudio 현재 구현 · 확장/목표 · 선택 경쟁사 중첩)",
    radarNote: "각 축의 공개 스펙을 기준으로 작성한 자체 편집 추정 지수(0~100)입니다. 미실측 FPS나 속도 배수가 아니며, 현재 구현(실선)과 전환·확장/목표(점선) 및 타사 강점을 분리해 표시합니다.",
    radarGroupAria: "대표 벤치마킹 사이트 빠른 비교",
    radarQuickLabel: "대표 영역 빠른 비교",
    radarAllSelectLabel: "전체 24개 사이트에서 선택",
    radarAxisCol: "6대 능력 축",
    radarStatusCol: "ToonStudio 상태",
    radarSvgRegionAria: "6축 능력 레이더 차트 스크롤 영역",
    radarTableRegionAria: "6축 능력 추정 지수 비교표",
    radarLegendCurrent: "ToonStudio (현재)",
    radarLegendExpand: "확장·목표 범위",
    newTabHint: " (새 탭에서 열림)",
    cardRivalLabel: "타사 강점 (정직 인정)",
    cardTsLabel: "ToonStudio 대응 현황",
    pipelineTitle: "웹툰 1화 8개 세부 공정 파이프라인 커버리지 히트맵",
    pipelineNote: "기획·콘티부터 연재 출고까지 타사 도구 조합에서 생기는 파일 왕복·단절 구간과 ToonStudio 단일 파이프라인을 대조합니다.",
    pipelineRegionAria: "웹툰 1화 8개 세부 공정 파이프라인 히트맵 스크롤 영역",
    pipelineRowSelectAria: "비교 툴체인 행 선택",
    pipelineStageSelectAria: "웹툰 1화 공정 단계 선택",
    pipelineInspectPrefix: "선택 구간 상세",
    pipelineLegendCurrent: "현재 구현",
    pipelineLegendProgress: "전환·확장 중",
    pipelineLegendRival: "타사 강점",
    pipelineLegendGap: "단절·파일 왕복",
  },
  en: {
    radarTitle: "6-Axis Capability Radar (ToonStudio Current, Expanding/Target & Rival Overlay)",
    radarNote: "Editorial estimate (0-100) based on public specifications — not measured FPS or speed multipliers. Separates Current (solid) from In Progress/Target (dashed) and candid rival strengths.",
    radarGroupAria: "Quick comparison presets for representative sites",
    radarQuickLabel: "Quick domain presets",
    radarAllSelectLabel: "Pick from all 24 sites",
    radarAxisCol: "6 Capability Axes",
    radarStatusCol: "ToonStudio Status",
    radarSvgRegionAria: "Scrollable 6-axis capability radar chart",
    radarTableRegionAria: "Scrollable 6-axis editorial estimate comparison table",
    radarLegendCurrent: "ToonStudio (Current)",
    radarLegendExpand: "Expanding / Target",
    newTabHint: " (opens in a new tab)",
    cardRivalLabel: "Competitor Strength (Candid)",
    cardTsLabel: "ToonStudio Response",
    pipelineTitle: "8-Step Single-Episode Webtoon Pipeline Coverage Heatmap",
    pipelineNote: "Contrasts file round-trip handoff gaps across legacy multi-tool chains against ToonStudio's single-tab episode workflow.",
    pipelineRegionAria: "Scrollable 8-step webtoon pipeline heatmap",
    pipelineRowSelectAria: "Select toolchain row to inspect",
    pipelineStageSelectAria: "Select episode pipeline stage to inspect",
    pipelineInspectPrefix: "Selected stage detail",
    pipelineLegendCurrent: "Current",
    pipelineLegendProgress: "In Progress",
    pipelineLegendRival: "Competitor Strength",
    pipelineLegendGap: "Handoff Gap",
  },
} as const;

function pick(text: BilingualText, locale: EcosystemLocale): string {
  return locale === "en" ? text.en : text.ko;
}

function statusBadgeClass(status: EcosystemStatusKind): string {
  if (status === "current") return "eb-badge eb-badge-current";
  if (status === "in-progress") return "eb-badge eb-badge-in-progress";
  if (status === "competitor-strength") return "eb-badge eb-badge-competitor-strength";
  return "eb-badge eb-badge-target";
}

function statusSymbol(status: EcosystemStatusKind): string {
  if (status === "current") return "●";
  if (status === "in-progress") return "◐";
  if (status === "competitor-strength") return "★";
  return "◎";
}

function pipelineSvgStyle(state: PipelineCellState) {
  if (state === "current") return { fill: "var(--eb-forest-soft)", stroke: "var(--eb-forest)", symbol: "●", textFill: "var(--eb-forest)" };
  if (state === "in-progress") return { fill: "var(--eb-amber-soft)", stroke: "var(--eb-amber)", symbol: "◐", textFill: "var(--eb-amber)" };
  if (state === "competitor-strength") return { fill: "var(--eb-slate-soft)", stroke: "var(--eb-slate)", symbol: "★", textFill: "var(--eb-slate)" };
  return { fill: "var(--eb-gap-soft)", stroke: "var(--eb-border-strong)", symbol: "✕", textFill: "var(--eb-gap)" };
}

function getRadarAnchor(angleRad: number): "start" | "middle" | "end" {
  const cos = Math.cos(angleRad);
  if (Math.abs(cos) < 0.25) return "middle";
  return cos > 0 ? "start" : "end";
}

export function CapabilityRadarChartView(props: {
  readonly locale: EcosystemLocale;
  readonly selectedSiteId: string;
  readonly onSelectSite: (siteId: string) => void;
}): ReactElement {
  const { locale, selectedSiteId, onSelectSite } = props;
  const copy = COPY[locale];
  const uid = useId();
  const selectedSite = getEcosystemSiteById(selectedSiteId);
  const siteDisplayName = getEcosystemSiteDisplayName(selectedSite, locale);
  const cx = 250;
  const cy = 186;
  const radius = 110;
  const currentPts = computeEcosystemRadarGeometry(TOONSTUDIO_CURRENT_RADAR_SCORES, cx, cy, radius, 26);
  const expandingPts = computeEcosystemRadarGeometry(TOONSTUDIO_RADAR_SCORES, cx, cy, radius, 26);
  const rivalPts = computeEcosystemRadarGeometry(selectedSite.radarScores, cx, cy, radius, 26);
  const radarAria =
    locale === "en"
      ? `6-axis editorial capability radar comparing ToonStudio (Current and Expanding/Target) with ${siteDisplayName}`
      : `ToonStudio 현재 구현·확장 범위와 ${siteDisplayName}의 6축 공개 스펙 편집 추정 레이더 차트`;

  return (
    <div data-testid="ecosystem-radar-view" className="space-y-5">
      <div className="space-y-1.5">
        <h3 className="eb-ink text-lg font-bold tracking-tight sm:text-xl">{copy.radarTitle}</h3>
        <p className="eb-muted text-xs leading-6 sm:text-sm">{copy.radarNote}</p>
      </div>

      <div className="eb-linen rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="eb-ink text-xs font-bold">{copy.radarQuickLabel}</span>
          <label className="flex items-center gap-2 text-xs font-semibold eb-muted">
            <span>{copy.radarAllSelectLabel}</span>
            <select
              data-testid="ecosystem-radar-select"
              value={selectedSite.id}
              onChange={(event) => onSelectSite(event.target.value)}
              className="eb-card eb-ink eb-interactive min-h-11 rounded-lg px-3 py-1.5 text-xs font-bold"
            >
              {ECOSYSTEM_BENCHMARK_SITES.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {getEcosystemSiteDisplayName(entry, locale)} ({entry.officialDomain})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label={copy.radarGroupAria}>
          {RADAR_QUICK_PRESET_IDS.map((siteId) => {
            const preset = getEcosystemSiteById(siteId);
            const isSelected = preset.id === selectedSite.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`ecosystem-radar-preset-${preset.id}`}
                aria-pressed={isSelected}
                onClick={() => onSelectSite(preset.id)}
                className={cn(
                  "eb-interactive min-h-11 rounded-lg px-3 py-2 text-xs font-bold motion-safe:enabled:active:scale-[0.98] motion-reduce:active:scale-100",
                  isSelected ? "eb-tab-active" : "eb-chip",
                )}
              >
                ToonStudio vs {preset.shortName}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 좁은 화면에서 가로로 넘치는 SVG 차트를 키보드만으로 스크롤할 수 있어야 한다(WCAG 2.1.1). */}
        <div tabIndex={0} role="region" aria-label={copy.radarSvgRegionAria} className="eb-svg-frame eb-scroll-panel overflow-x-auto rounded-2xl p-4">
          <svg
            data-testid="ecosystem-radar-svg"
            data-selected-site={selectedSite.id}
            viewBox="0 0 500 390"
            role="img"
            aria-label={radarAria}
            aria-describedby={`${uid}-radar-desc`}
            className="mx-auto block h-auto min-w-[26rem] w-full max-w-[31rem]"
          >
            <title>{radarAria}</title>
            <desc id={`${uid}-radar-desc`}>{copy.radarNote}</desc>
            {[0.25, 0.5, 0.75, 1].map((ring) => (
              <polygon
                key={ring}
                points={buildEcosystemRadarRing(ring, cx, cy, radius)}
                fill="none"
                stroke="var(--eb-border-strong)"
                strokeOpacity={ring === 1 ? 0.65 : 0.35}
                strokeWidth={ring === 1 ? 1.3 : 0.9}
                strokeDasharray={ring === 1 ? undefined : "3 3"}
              />
            ))}

            {currentPts.map((pt) => {
              const outerX = Math.round((cx + Math.cos(pt.angleRad) * radius) * 10) / 10;
              const outerY = Math.round((cy + Math.sin(pt.angleRad) * radius) * 10) / 10;
              const anchor = getRadarAnchor(pt.angleRad);
              const lines = wrapSvgText(pick(pt.axis.shortLabel, locale), { maxWidth: 112, fontSize: 11, maxLines: 2, bold: true });
              const startY = pt.labelY - ((lines.length - 1) * 13) / 2;
              return (
                <g key={pt.axis.id}>
                  <line x1={cx} y1={cy} x2={outerX} y2={outerY} stroke="var(--eb-border-strong)" strokeOpacity={0.35} strokeWidth={1} />
                  <text x={pt.labelX} y={startY} fill="var(--eb-ink)" fontSize="11" fontWeight="700" textAnchor={anchor} dominantBaseline="middle">
                    {lines.map((line, lineIndex) => (
                      <tspan key={`${pt.axis.id}-${lineIndex}`} x={pt.labelX} dy={lineIndex === 0 ? 0 : 13}>{line}</tspan>
                    ))}
                  </text>
                </g>
              );
            })}

            {/* 전환·확장/목표 범위 점선 확장 폴리곤 */}
            <polygon
              data-testid="ecosystem-radar-polygon-toonstudio-expanding"
              points={buildEcosystemRadarPolygon(expandingPts)}
              fill="var(--eb-amber-soft)"
              fillOpacity={0.45}
              stroke="var(--eb-amber)"
              strokeWidth={1.8}
              strokeDasharray="4 3"
              strokeLinejoin="round"
            />
            {expandingPts.map((pt) =>
              pt.axis.toonstudioStatus !== "current" ? (
                <circle key={`exp-${pt.axis.id}`} cx={pt.x} cy={pt.y} r={4.2} fill="var(--eb-card)" stroke="var(--eb-amber)" strokeWidth={1.8} />
              ) : null,
            )}

            {/* 현재 구현 솔리드 폴리곤 */}
            <polygon
              data-testid="ecosystem-radar-polygon-toonstudio"
              points={buildEcosystemRadarPolygon(currentPts)}
              fill="var(--eb-forest-fill)"
              stroke="var(--eb-forest)"
              strokeWidth={2.4}
              strokeLinejoin="round"
            />
            {currentPts.map((pt) => (
              <circle key={`ts-${pt.axis.id}`} cx={pt.x} cy={pt.y} r={3.6} fill="var(--eb-forest)" />
            ))}

            {/* 선택 경쟁사 폴리곤 */}
            <polygon
              data-testid="ecosystem-radar-polygon-competitor"
              points={buildEcosystemRadarPolygon(rivalPts)}
              fill="var(--eb-terracotta-fill)"
              stroke="var(--eb-terracotta)"
              strokeWidth={2.2}
              strokeDasharray="6 3"
              strokeLinejoin="round"
            />
            {rivalPts.map((pt) => (
              <rect key={`rv-${pt.axis.id}`} x={pt.x - 3.2} y={pt.y - 3.2} width={6.4} height={6.4} rx={1.2} fill="var(--eb-terracotta)" />
            ))}

            <g transform="translate(24, 366)">
              <circle cx={6} cy={0} r={4.2} fill="var(--eb-forest)" />
              <text x={15} y={0} fill="var(--eb-ink)" fontSize="10.5" fontWeight="700" dominantBaseline="middle">{copy.radarLegendCurrent}</text>
              <circle cx={170} cy={0} r={4.2} fill="var(--eb-card)" stroke="var(--eb-amber)" strokeWidth={1.8} />
              <text x={179} y={0} fill="var(--eb-ink)" fontSize="10.5" fontWeight="700" dominantBaseline="middle">{copy.radarLegendExpand}</text>
              <rect x={324} y={-4.2} width={8.4} height={8.4} rx={1.5} fill="var(--eb-terracotta)" />
              <text x={338} y={0} fill="var(--eb-ink)" fontSize="10.5" fontWeight="700" dominantBaseline="middle">{selectedSite.shortName}</text>
            </g>
          </svg>
        </div>

        <div className="space-y-3">
          <ResponsiveTable
            label={copy.radarTableRegionAria}
            minWidth="compact"
            wrapperClassName="eb-card eb-scroll-panel rounded-2xl"
            tableTestId="ecosystem-radar-table"
            tableClassName="text-xs"
          >
              <thead>
                <tr className="eb-linen border-b eb-divider">
                  <th scope="col" className="px-3.5 py-2.5 font-bold eb-ink">{copy.radarAxisCol}</th>
                  <th scope="col" className="px-2.5 py-2.5 text-right font-bold eb-eyebrow">ToonStudio</th>
                  <th scope="col" className="px-2.5 py-2.5 text-right font-bold eb-ink">{selectedSite.shortName}</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-bold eb-ink">{copy.radarStatusCol}</th>
                </tr>
              </thead>
              <tbody>
                {ECOSYSTEM_RADAR_AXES.map((axis) => {
                  const cur = TOONSTUDIO_CURRENT_RADAR_SCORES[axis.id];
                  const exp = TOONSTUDIO_RADAR_SCORES[axis.id];
                  return (
                    <tr key={axis.id} className="border-b eb-divider last:border-b-0">
                      <th scope="row" className="px-3.5 py-2.5 font-semibold eb-ink">{pick(axis.fullLabel, locale)}</th>
                      <td className={`${RESPONSIVE_TABLE_NUMERIC_CELL_CLASS} px-2.5 py-2.5 font-bold eb-eyebrow`}>
                        {cur === exp ? cur : `${cur}→${exp}`}
                      </td>
                      <td className={`${RESPONSIVE_TABLE_NUMERIC_CELL_CLASS} px-2.5 py-2.5 font-bold eb-muted`}>{selectedSite.radarScores[axis.id]}</td>
                      <td className="px-3 py-2.5 text-right">
                        <span className={statusBadgeClass(axis.toonstudioStatus)}>
                          <span aria-hidden="true">{statusSymbol(axis.toonstudioStatus)}</span>
                          {pick(ECOSYSTEM_STATUS_LABELS[axis.toonstudioStatus], locale)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
          </ResponsiveTable>

          <article data-testid="ecosystem-radar-site-summary" className="eb-card rounded-2xl p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="eb-ink text-sm font-bold">{siteDisplayName}</strong>
              <a
                href={selectedSite.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold"
              >
                <span>{selectedSite.officialDomain}</span>
                <ExternalLink size={13} aria-hidden="true" />
                <span className="sr-only">{copy.newTabHint}</span>
              </a>
            </div>
            <p className="eb-muted leading-5"><strong className="eb-ink">{copy.cardRivalLabel}: </strong>{pick(selectedSite.competitorStrength, locale)}</p>
            <p className="eb-muted leading-5"><strong className="eb-ink">{copy.cardTsLabel}: </strong>{pick(selectedSite.toonstudioResponse, locale)}</p>
          </article>
        </div>
      </div>
    </div>
  );
}

export function PipelineHeatmapChartView(props: { readonly locale: EcosystemLocale }): ReactElement {
  const { locale } = props;
  const copy = COPY[locale];
  const uid = useId();
  const [selectedCell, setSelectedCell] = useState<{ readonly rowId: string; readonly stageId: string }>({
    rowId: "toonstudio",
    stageId: "stage3d",
  });

  const activeRow = PIPELINE_HEATMAP_ROWS.find((row) => row.id === selectedCell.rowId) ?? PIPELINE_HEATMAP_ROWS[0]!;
  const activeStage = EPISODE_PIPELINE_STAGES.find((stage) => stage.id === selectedCell.stageId) ?? EPISODE_PIPELINE_STAGES[0]!;
  const activeDetail = activeRow.cells[activeStage.id] ?? MISSING_STAGE_CELL;

  const labelColWidth = 176;
  const cellWidth = 76;
  const cellHeight = 40;
  const headerHeight = 52;
  const svgWidth = labelColWidth + EPISODE_PIPELINE_STAGES.length * cellWidth + 16;
  const svgHeight = headerHeight + PIPELINE_HEATMAP_ROWS.length * (cellHeight + 8) + 16;
  const heatmapAria =
    locale === "en"
      ? "8-step webtoon episode pipeline coverage heatmap comparing ToonStudio and competitor toolchains"
      : "웹툰 1화 8개 세부 공정 파이프라인 커버리지 SVG 히트맵";

  return (
    <div data-testid="ecosystem-pipeline-view" className="space-y-5">
      <div className="space-y-1.5">
        <h3 className="eb-ink text-lg font-bold tracking-tight sm:text-xl">{copy.pipelineTitle}</h3>
        <p className="eb-muted text-xs leading-6 sm:text-sm">{copy.pipelineNote}</p>
      </div>

      <ul className="flex flex-wrap gap-2 text-xs">
        <li className="eb-badge eb-badge-current"><span aria-hidden="true">●</span>{copy.pipelineLegendCurrent}</li>
        <li className="eb-badge eb-badge-in-progress"><span aria-hidden="true">◐</span>{copy.pipelineLegendProgress}</li>
        <li className="eb-badge eb-badge-competitor-strength"><span aria-hidden="true">★</span>{copy.pipelineLegendRival}</li>
        <li className="eb-badge eb-badge-gap"><span aria-hidden="true">✕</span>{copy.pipelineLegendGap}</li>
      </ul>

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘치는 8개 세부 공정 히트맵을 키보드만으로 스크롤할 수 있어야 한다(WCAG 2.1.1). */}
      <div tabIndex={0} role="region" aria-label={copy.pipelineRegionAria} className="eb-svg-frame eb-scroll-panel overflow-x-auto rounded-2xl p-4">
        <svg
          data-testid="ecosystem-pipeline-svg"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          role="img"
          aria-label={heatmapAria}
          aria-describedby={`${uid}-pipeline-sr`}
          className="block h-auto min-w-[44rem] w-full"
        >
          <title>{heatmapAria}</title>
          <desc>{copy.pipelineNote}</desc>
          {EPISODE_PIPELINE_STAGES.map((stage, colIndex) => {
            const x = labelColWidth + colIndex * cellWidth + cellWidth / 2;
            const lines = wrapSvgText(`${stage.order}. ${pick(stage.shortLabel, locale)}`, { maxWidth: cellWidth - 6, fontSize: 10, maxLines: 2, bold: true });
            return (
              <text key={stage.id} x={x} y={lines.length > 1 ? 18 : 26} fill="var(--eb-ink)" fontSize="10" fontWeight="700" textAnchor="middle" dominantBaseline="middle">
                {lines.map((line, lineIdx) => (
                  <tspan key={`${stage.id}-${lineIdx}`} x={x} dy={lineIdx === 0 ? 0 : 13}>{line}</tspan>
                ))}
              </text>
            );
          })}

          {PIPELINE_HEATMAP_ROWS.map((row, rowIndex) => {
            const y = headerHeight + rowIndex * (cellHeight + 8);
            const rowLines = wrapSvgText(pick(row.label, locale), { maxWidth: labelColWidth - 16, fontSize: 11, maxLines: 2, bold: true });
            return (
              <g key={row.id}>
                <text
                  x={labelColWidth - 12}
                  y={y + cellHeight / 2 - ((rowLines.length - 1) * 13) / 2}
                  fill={row.isToonStudio ? "var(--eb-forest)" : "var(--eb-ink)"}
                  fontSize="11"
                  fontWeight="700"
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {rowLines.map((line, idx) => (
                    <tspan key={`${row.id}-lbl-${idx}`} x={labelColWidth - 12} dy={idx === 0 ? 0 : 13}>{line}</tspan>
                  ))}
                </text>
                {EPISODE_PIPELINE_STAGES.map((stage, colIndex) => {
                  const cell = row.cells[stage.id] ?? MISSING_STAGE_CELL;
                  const style = pipelineSvgStyle(cell.state);
                  const x = labelColWidth + colIndex * cellWidth + 3;
                  const isActive = activeRow.id === row.id && activeStage.id === stage.id;
                  return (
                    <g
                      key={`${row.id}-${stage.id}`}
                      data-testid={`pipeline-cell-${row.id}-${stage.id}`}
                      onClick={() => setSelectedCell({ rowId: row.id, stageId: stage.id })}
                      style={{ cursor: "pointer" }}
                    >
                      <rect
                        x={x}
                        y={y}
                        width={cellWidth - 6}
                        height={cellHeight}
                        rx={8}
                        fill={style.fill}
                        stroke={style.stroke}
                        strokeWidth={isActive ? 2.4 : 1.1}
                        strokeDasharray={cell.state === "handoff-gap" ? "4 2" : undefined}
                      />
                      <text x={x + (cellWidth - 6) / 2} y={y + cellHeight / 2} fill={style.textFill} fontSize="13" fontWeight="700" textAnchor="middle" dominantBaseline="middle">
                        {style.symbol}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>

        <ol id={`${uid}-pipeline-sr`} className="sr-only">
          {PIPELINE_HEATMAP_ROWS.map((row) => {
            const gaps = EPISODE_PIPELINE_STAGES.filter((st) => (row.cells[st.id] ?? MISSING_STAGE_CELL).state === "handoff-gap").length;
            return (
              <li key={`sr-${row.id}`}>
                {pick(row.label, locale)}: {locale === "en" ? `${gaps} handoff gap stages out of ${EPISODE_PIPELINE_STAGES.length}` : `${EPISODE_PIPELINE_STAGES.length}단계 중 단절 구간 ${gaps}개`}
              </li>
            );
          })}
        </ol>
      </div>

      {/* 키보드·스크린 리더로 전 행(4종) × 전 단계(8개 세부 공정) 도달 가능한 선택 컨트롤 */}
      <div className="eb-linen rounded-2xl p-3.5 space-y-2.5">
        <div className="flex flex-wrap gap-2" role="group" aria-label={copy.pipelineRowSelectAria}>
          {PIPELINE_HEATMAP_ROWS.map((row) => (
            <button
              key={row.id}
              type="button"
              data-testid={`pipeline-row-btn-${row.id}`}
              aria-pressed={activeRow.id === row.id}
              onClick={() => setSelectedCell((prev) => ({ ...prev, rowId: row.id }))}
              className={cn(
                "eb-interactive min-h-11 rounded-lg px-3 py-1.5 text-xs font-bold motion-safe:enabled:active:scale-[0.98] motion-reduce:active:scale-100",
                activeRow.id === row.id ? "eb-tab-active" : "eb-chip",
              )}
            >
              {pick(row.label, locale)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 border-t eb-divider pt-2.5" role="group" aria-label={copy.pipelineStageSelectAria}>
          {EPISODE_PIPELINE_STAGES.map((stage) => (
            <button
              key={stage.id}
              type="button"
              data-testid={`pipeline-stage-btn-${stage.id}`}
              aria-pressed={activeStage.id === stage.id}
              onClick={() => setSelectedCell((prev) => ({ ...prev, stageId: stage.id }))}
              className={cn(
                "eb-interactive min-h-11 rounded-lg px-3 py-1.5 text-xs font-bold motion-safe:enabled:active:scale-[0.98] motion-reduce:active:scale-100",
                activeStage.id === stage.id ? "eb-chip-active" : "eb-chip",
              )}
            >
              {pick(stage.label, locale)}
            </button>
          ))}
        </div>
      </div>

      <div data-testid="ecosystem-pipeline-inspector" className="eb-card rounded-2xl p-4 space-y-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="eb-subtle font-bold">{copy.pipelineInspectPrefix}:</span>
          <strong className="eb-ink text-sm">{pick(activeRow.label, locale)} · {pick(activeStage.label, locale)}</strong>
          <span className={activeDetail.state === "handoff-gap" ? "eb-badge eb-badge-gap" : statusBadgeClass(activeDetail.state)}>
            <span aria-hidden="true">{activeDetail.state === "handoff-gap" ? "✕" : statusSymbol(activeDetail.state)}</span>
            {activeDetail.state === "handoff-gap"
              ? copy.pipelineLegendGap
              : pick(ECOSYSTEM_STATUS_LABELS[activeDetail.state], locale)}
          </span>
        </div>
        <p className="eb-muted leading-6">{pick(activeDetail.note, locale)}</p>
      </div>
    </div>
  );
}
