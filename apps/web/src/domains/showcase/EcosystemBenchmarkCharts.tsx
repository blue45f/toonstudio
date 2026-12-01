/**
 * 생태계 경쟁사 벤치마킹 3대 인터랙티브 SVG 차트 컴포넌트 (+ 사이트 보드 re-export).
 *
 * 1) 6축 SVG 능력 레이더 차트 + 경쟁사 1:1 중첩 비교 + 수치 표
 * 2) 웹툰 1화 8단계 파이프라인 커버리지 SVG 히트맵 (단절 구간·파일 왕복 시각화)
 * 3) P2P 개인 GPU · 원격 렌더 3축 비교 SVG 다이어그램 (보안·데이터 전송·비용 안전핀)
 */

import { ExternalLink } from "lucide-react";
import { useState, type ReactElement } from "react";

import type { BilingualText } from "./competitor-benchmark-data";
import {
  ECOSYSTEM_BENCHMARK_SITES,
  ECOSYSTEM_RADAR_AXES,
  ECOSYSTEM_STATUS_LABELS,
  EPISODE_PIPELINE_STAGES,
  P2P_GPU_COMPARISON_ENTRIES,
  PIPELINE_HEATMAP_ROWS,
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
import { cn } from "@/shared/lib/utils";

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

const COPY = {
  ko: {
    radarTitle: "6축 공개 스펙 능력 레이더 (ToonStudio vs 선택 경쟁사 1:1 중첩)",
    radarNote: "각 축의 공개 기능 범위(0~100)를 정규화한 비교 도표입니다. 미실측 FPS나 속도 배수가 아니며, 타사 강점도 그대로 반영합니다.",
    radarSelectLabel: "레이더 중첩 비교할 벤치마킹 사이트 선택",
    radarQuickLabel: "대표 영역 빠른 비교",
    radarAllSelectLabel: "전체 25개 사이트에서 선택",
    radarAxisCol: "6대 능력 축",
    radarStatusCol: "ToonStudio 상태",
    cardRivalLabel: "타사 강점 (정직 인정)",
    cardTsLabel: "ToonStudio 대응 현황",
    pipelineTitle: "웹툰 1화 8단계 파이프라인 커버리지 히트맵",
    pipelineNote: "기획·콘티부터 연재 출고까지 타사 도구 조합에서 생기는 파일 왕복·단절 구간과 ToonStudio 단일 파이프라인을 대조합니다.",
    pipelineInspectPrefix: "선택 구간 상세",
    pipelineLegendCurrent: "현재 구현",
    pipelineLegendProgress: "전환·확장 중",
    pipelineLegendRival: "타사 강점",
    pipelineLegendGap: "단절·파일 왕복",
    p2pTitle: "P2P 개인 GPU · 원격 렌더 3축 비교 (보안 · 전송 구조 · 비용 안전핀)",
    p2pNote: "브라우저 로컬 실행은 현재 구현이며, WebRTC STUN + MLS/SFrame E2EE·64 KB FastCDC 타일 오프로드와 월 기본 크레딧 안전핀은 전환·확장 중/목표 단계로 구분 표기합니다.",
    p2pAxisSecurity: "NDA·종단간 보안",
    p2pAxisTransport: "구조화 데이터 전송",
    p2pAxisCost: "비용 예측·안전핀",
  },
  en: {
    radarTitle: "6-Axis Capability Radar (ToonStudio vs. Selected Competitor Overlay)",
    radarNote: "Normalized public-spec scope index (0-100). Not measured FPS or speed multipliers; competitor strengths are credited candidly.",
    radarSelectLabel: "Select a benchmarked site to overlay on the 6-axis radar",
    radarQuickLabel: "Quick domain presets",
    radarAllSelectLabel: "Pick from all 25 sites",
    radarAxisCol: "6 Capability Axes",
    radarStatusCol: "ToonStudio Status",
    cardRivalLabel: "Competitor Strength (Candid)",
    cardTsLabel: "ToonStudio Response",
    pipelineTitle: "8-Stage Single-Episode Webtoon Pipeline Coverage Heatmap",
    pipelineNote: "Contrasts file round-trip handoff gaps across legacy multi-tool chains against ToonStudio's single-tab episode workflow.",
    pipelineInspectPrefix: "Selected stage detail",
    pipelineLegendCurrent: "Current",
    pipelineLegendProgress: "In Progress",
    pipelineLegendRival: "Competitor Strength",
    pipelineLegendGap: "Handoff Gap",
    p2pTitle: "P2P Personal GPU & Remote Render 3-Axis Comparison",
    p2pNote: "Local browser execution is Current; WebRTC STUN + MLS/SFrame E2EE, 64 KB FastCDC tile passes and monthly base-credit safety caps are clearly labeled as In Progress / Target.",
    p2pAxisSecurity: "NDA & E2EE Security",
    p2pAxisTransport: "Structured Transport",
    p2pAxisCost: "Cost Predictability",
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
  const selectedSite = getEcosystemSiteById(selectedSiteId);
  const cx = 250;
  const cy = 190;
  const radius = 112;
  const studioPts = computeEcosystemRadarGeometry(TOONSTUDIO_RADAR_SCORES, cx, cy, radius, 26);
  const rivalPts = computeEcosystemRadarGeometry(selectedSite.radarScores, cx, cy, radius, 26);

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
              aria-label={copy.radarSelectLabel}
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

        <div className="flex flex-wrap gap-2" role="group" aria-label={copy.radarSelectLabel}>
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
                  "eb-interactive min-h-11 rounded-lg px-3 py-2 text-xs font-bold enabled:active:scale-[0.98] motion-reduce:transform-none",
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
        <div className="eb-svg-frame rounded-2xl p-4">
          <svg
            data-testid="ecosystem-radar-svg"
            data-selected-site={selectedSite.id}
            viewBox="0 0 500 385"
            role="img"
            aria-label={
              locale === "en"
                ? `6-axis capability radar comparing ToonStudio and ${selectedSite.name}`
                : `ToonStudio와 ${selectedSite.name}의 6축 공개 스펙 능력 레이더 차트`
            }
            className="mx-auto block h-auto w-full max-w-[31rem]"
          >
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

            {studioPts.map((pt) => {
              const outerX = Math.round((cx + Math.cos(pt.angleRad) * radius) * 10) / 10;
              const outerY = Math.round((cy + Math.sin(pt.angleRad) * radius) * 10) / 10;
              const anchor = getRadarAnchor(pt.angleRad);
              const lines = wrapSvgText(pick(pt.axis.shortLabel, locale), {
                maxWidth: 112,
                fontSize: 11,
                maxLines: 2,
                bold: true,
              });
              const startY = pt.labelY - ((lines.length - 1) * 13) / 2;
              return (
                <g key={pt.axis.id}>
                  <line x1={cx} y1={cy} x2={outerX} y2={outerY} stroke="var(--eb-border-strong)" strokeOpacity={0.35} strokeWidth={1} />
                  <text x={pt.labelX} y={startY} fill="var(--eb-ink)" fontSize="11" fontWeight="700" textAnchor={anchor} dominantBaseline="middle">
                    {lines.map((line, lineIndex) => (
                      <tspan key={`${pt.axis.id}-${lineIndex}`} x={pt.labelX} dy={lineIndex === 0 ? 0 : 13}>
                        {line}
                      </tspan>
                    ))}
                  </text>
                </g>
              );
            })}

            <polygon
              data-testid="ecosystem-radar-polygon-toonstudio"
              points={buildEcosystemRadarPolygon(studioPts)}
              fill="var(--eb-forest-fill)"
              stroke="var(--eb-forest)"
              strokeWidth={2.4}
              strokeLinejoin="round"
            />
            {studioPts.map((pt) => (
              <circle key={`ts-${pt.axis.id}`} cx={pt.x} cy={pt.y} r={3.8} fill="var(--eb-forest)" />
            ))}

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

            <g transform="translate(110, 362)">
              <circle cx={6} cy={0} r={4.5} fill="var(--eb-forest)" />
              <text x={16} y={0} fill="var(--eb-ink)" fontSize="11" fontWeight="700" dominantBaseline="middle">ToonStudio</text>
              <rect x={148} y={-4.5} width={9} height={9} rx={1.5} fill="var(--eb-terracotta)" />
              <text x={163} y={0} fill="var(--eb-ink)" fontSize="11" fontWeight="700" dominantBaseline="middle">{selectedSite.shortName}</text>
            </g>
          </svg>
        </div>

        <div className="space-y-3">
          <div className="eb-card overflow-x-auto rounded-2xl">
            <table data-testid="ecosystem-radar-table" className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="eb-linen border-b eb-divider">
                  <th scope="col" className="px-3.5 py-2.5 font-bold eb-ink">{copy.radarAxisCol}</th>
                  <th scope="col" className="px-2.5 py-2.5 text-right font-bold eb-eyebrow">ToonStudio</th>
                  <th scope="col" className="px-2.5 py-2.5 text-right font-bold eb-ink">{selectedSite.shortName}</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-bold eb-ink">{copy.radarStatusCol}</th>
                </tr>
              </thead>
              <tbody>
                {ECOSYSTEM_RADAR_AXES.map((axis) => (
                  <tr key={axis.id} className="border-b eb-divider last:border-b-0">
                    <th scope="row" className="px-3.5 py-2.5 font-semibold eb-ink">{pick(axis.fullLabel, locale)}</th>
                    <td className="px-2.5 py-2.5 text-right font-bold tabular-nums eb-eyebrow">{TOONSTUDIO_RADAR_SCORES[axis.id]}</td>
                    <td className="px-2.5 py-2.5 text-right font-bold tabular-nums eb-muted">{selectedSite.radarScores[axis.id]}</td>
                    <td className="px-3 py-2.5 text-right">
                      <span className={statusBadgeClass(axis.toonstudioStatus)}>
                        <span aria-hidden="true">{statusSymbol(axis.toonstudioStatus)}</span>
                        {pick(ECOSYSTEM_STATUS_LABELS[axis.toonstudioStatus], locale)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <article data-testid="ecosystem-radar-site-summary" className="eb-card rounded-2xl p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="eb-ink text-sm font-bold">{getEcosystemSiteDisplayName(selectedSite, locale)}</strong>
              <a
                href={selectedSite.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold"
              >
                <span>{selectedSite.officialDomain}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>
            <p className="eb-muted leading-5">
              <strong className="eb-ink">{copy.cardRivalLabel}: </strong>
              {pick(selectedSite.competitorStrength, locale)}
            </p>
            <p className="eb-muted leading-5">
              <strong className="eb-ink">{copy.cardTsLabel}: </strong>
              {pick(selectedSite.toonstudioResponse, locale)}
            </p>
          </article>
        </div>
      </div>
    </div>
  );
}

export function PipelineHeatmapChartView(props: { readonly locale: EcosystemLocale }): ReactElement {
  const { locale } = props;
  const copy = COPY[locale];
  const [selectedCell, setSelectedCell] = useState<{ readonly rowId: string; readonly stageId: string }>({
    rowId: "toonstudio",
    stageId: "stage3d",
  });

  const activeRow = PIPELINE_HEATMAP_ROWS.find((row) => row.id === selectedCell.rowId) ?? PIPELINE_HEATMAP_ROWS[0]!;
  const activeStage = EPISODE_PIPELINE_STAGES.find((stage) => stage.id === selectedCell.stageId) ?? EPISODE_PIPELINE_STAGES[0]!;
  const activeDetail = activeRow.cells[activeStage.id]!;

  const labelColWidth = 176;
  const cellWidth = 76;
  const cellHeight = 40;
  const headerHeight = 52;
  const svgWidth = labelColWidth + EPISODE_PIPELINE_STAGES.length * cellWidth + 16;
  const svgHeight = headerHeight + PIPELINE_HEATMAP_ROWS.length * (cellHeight + 8) + 16;

  return (
    <div data-testid="ecosystem-pipeline-view" className="space-y-5">
      <div className="space-y-1.5">
        <h3 className="eb-ink text-lg font-bold tracking-tight sm:text-xl">{copy.pipelineTitle}</h3>
        <p className="eb-muted text-xs leading-6 sm:text-sm">{copy.pipelineNote}</p>
      </div>

      <ul className="flex flex-wrap gap-2 text-xs">
        <li className="eb-badge eb-badge-current">● {copy.pipelineLegendCurrent}</li>
        <li className="eb-badge eb-badge-in-progress">◐ {copy.pipelineLegendProgress}</li>
        <li className="eb-badge eb-badge-competitor-strength">★ {copy.pipelineLegendRival}</li>
        <li className="eb-badge eb-badge-gap">✕ {copy.pipelineLegendGap}</li>
      </ul>

      <div className="eb-svg-frame eb-scroll-panel overflow-x-auto rounded-2xl p-4">
        <svg
          data-testid="ecosystem-pipeline-svg"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          role="img"
          aria-label={
            locale === "en"
              ? "8-stage webtoon episode pipeline coverage heatmap comparing ToonStudio and competitor toolchains"
              : "웹툰 1화 8단계 파이프라인 커버리지 SVG 히트맵"
          }
          className="block h-auto min-w-[44rem] w-full"
        >
          {EPISODE_PIPELINE_STAGES.map((stage, colIndex) => {
            const x = labelColWidth + colIndex * cellWidth + cellWidth / 2;
            const lines = wrapSvgText(`${stage.order}. ${pick(stage.shortLabel, locale)}`, {
              maxWidth: cellWidth - 6,
              fontSize: 10,
              maxLines: 2,
              bold: true,
            });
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
                  const cell = row.cells[stage.id]!;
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
      </div>

      <div className="flex flex-wrap gap-2">
        {EPISODE_PIPELINE_STAGES.map((stage) => (
          <button
            key={stage.id}
            type="button"
            data-testid={`pipeline-stage-btn-${stage.id}`}
            aria-pressed={activeStage.id === stage.id}
            onClick={() => setSelectedCell((prev) => ({ ...prev, stageId: stage.id }))}
            className={cn("eb-interactive min-h-11 rounded-lg px-3 py-1.5 text-xs font-bold", activeStage.id === stage.id ? "eb-chip-active" : "eb-chip")}
          >
            {pick(stage.label, locale)}
          </button>
        ))}
      </div>

      <div data-testid="ecosystem-pipeline-inspector" className="eb-card rounded-2xl p-4 space-y-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="eb-subtle font-bold">{copy.pipelineInspectPrefix}:</span>
          <strong className="eb-ink text-sm">{pick(activeRow.label, locale)} · {pick(activeStage.label, locale)}</strong>
          <span className={activeDetail.state === "handoff-gap" ? "eb-badge eb-badge-gap" : statusBadgeClass(activeDetail.state)}>
            {activeDetail.state === "handoff-gap"
              ? `✕ ${copy.pipelineLegendGap}`
              : `${statusSymbol(activeDetail.state)} ${pick(ECOSYSTEM_STATUS_LABELS[activeDetail.state], locale)}`}
          </span>
        </div>
        <p className="eb-muted leading-6">{pick(activeDetail.note, locale)}</p>
      </div>
    </div>
  );
}

export function P2pGpuComparisonChartView(props: { readonly locale: EcosystemLocale }): ReactElement {
  const { locale } = props;
  const copy = COPY[locale];
  const rowHeight = 64;
  const topPad = 42;
  const labelWidth = 198;
  const barMax = 290;
  const svgWidth = labelWidth + barMax + 64;
  const svgHeight = topPad + P2P_GPU_COMPARISON_ENTRIES.length * rowHeight + 18;

  return (
    <div data-testid="ecosystem-p2p-view" className="space-y-5">
      <div className="space-y-1.5">
        <h3 className="eb-ink text-lg font-bold tracking-tight sm:text-xl">{copy.p2pTitle}</h3>
        <p className="eb-muted text-xs leading-6 sm:text-sm">{copy.p2pNote}</p>
      </div>

      <div className="eb-svg-frame eb-scroll-panel overflow-x-auto rounded-2xl p-4">
        <svg
          data-testid="ecosystem-p2p-svg"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          role="img"
          aria-label={
            locale === "en"
              ? "3-axis P2P home GPU and remote render comparison across NDA security, structured transport and cost predictability"
              : "P2P 개인 GPU 및 원격 렌더 3축 비교 SVG 다이어그램"
          }
          className="block h-auto min-w-[34rem] w-full"
        >
          <g transform={`translate(${labelWidth}, 16)`}>
            <rect x={0} y={-5} width={10} height={10} rx={2} fill="var(--eb-forest)" />
            <text x={15} y={0} fill="var(--eb-ink)" fontSize="10.5" fontWeight="700" dominantBaseline="middle">{copy.p2pAxisSecurity}</text>
            <rect x={122} y={-5} width={10} height={10} rx={2} fill="var(--eb-slate)" />
            <text x={137} y={0} fill="var(--eb-ink)" fontSize="10.5" fontWeight="700" dominantBaseline="middle">{copy.p2pAxisTransport}</text>
            <rect x={246} y={-5} width={10} height={10} rx={2} fill="var(--eb-amber)" />
            <text x={261} y={0} fill="var(--eb-ink)" fontSize="10.5" fontWeight="700" dominantBaseline="middle">{copy.p2pAxisCost}</text>
          </g>

          {P2P_GPU_COMPARISON_ENTRIES.map((entry, idx) => {
            const y = topPad + idx * rowHeight;
            const isTs = entry.id === "toonstudio-p2p";
            const nameLines = wrapSvgText(pick(entry.name, locale), { maxWidth: labelWidth - 18, fontSize: 11, maxLines: 2, bold: true });
            const bars = [
              { score: entry.securityScore, fill: "var(--eb-forest)", offsetY: 4 },
              { score: entry.dataEfficiencyScore, fill: "var(--eb-slate)", offsetY: 20 },
              { score: entry.costPredictabilityScore, fill: "var(--eb-amber)", offsetY: 36 },
            ];
            return (
              <g key={entry.id} data-testid={`p2p-row-${entry.id}`}>
                <text
                  x={labelWidth - 12}
                  y={y + 24 - ((nameLines.length - 1) * 13) / 2}
                  fill={isTs ? "var(--eb-forest)" : "var(--eb-ink)"}
                  fontSize="11"
                  fontWeight="700"
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {nameLines.map((line, lIdx) => (
                    <tspan key={`${entry.id}-${lIdx}`} x={labelWidth - 12} dy={lIdx === 0 ? 0 : 13}>{line}</tspan>
                  ))}
                </text>
                {bars.map((bar, bIdx) => (
                  <g key={`${entry.id}-bar-${bIdx}`}>
                    <rect x={labelWidth} y={y + bar.offsetY} width={barMax} height={11} rx={3} fill="var(--eb-linen)" />
                    <rect x={labelWidth} y={y + bar.offsetY} width={Math.max(6, Math.round((barMax * bar.score) / 100))} height={11} rx={3} fill={bar.fill} />
                    <text x={labelWidth + barMax + 8} y={y + bar.offsetY + 5.5} fill="var(--eb-ink-muted)" fontSize="10" fontWeight="700" dominantBaseline="middle">{bar.score}</text>
                  </g>
                ))}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {P2P_GPU_COMPARISON_ENTRIES.map((entry) => (
          <article key={entry.id} className="eb-card rounded-2xl p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="eb-ink text-sm font-bold">{pick(entry.name, locale)}</h4>
              <span className={statusBadgeClass(entry.status)}>
                <span aria-hidden="true">{statusSymbol(entry.status)}</span>
                {pick(ECOSYSTEM_STATUS_LABELS[entry.status], locale)}
              </span>
            </div>
            <p className="eb-muted leading-5"><strong className="eb-ink">{copy.p2pAxisSecurity}: </strong>{pick(entry.securityNote, locale)}</p>
            <p className="eb-muted leading-5"><strong className="eb-ink">{copy.p2pAxisTransport}: </strong>{pick(entry.transportNote, locale)}</p>
            <p className="eb-muted leading-5"><strong className="eb-ink">{copy.p2pAxisCost}: </strong>{pick(entry.costNote, locale)}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
