/**
 * 3D 서비스 간 1:1~1:4 상호 비교(Peer-to-Peer) 인터랙티브 차트 및 10축 매트릭스 섹션.
 *
 * - 기본 프리셋부터 특정 제품 홍보가 아닌 실제 3D 보조 서비스 간 비교를 전면 배치한다.
 * - 인라인 SVG 10축 그룹 바 차트(`viewBox`, `<title>`, `<desc>`, `sr-only` 대체 목록)는
 *   색상과 도형 기호(`● ■ ◆ ▲`)를 함께 써서 색각 이상·고대비 환경에서도 구분된다.
 * - 320px~1440px 전 구간에서 레이아웃 깨짐 없이 키보드 스크롤(`tabIndex={0}`)로 탐색할 수 있다.
 */

import { Award, ChevronDown, Plus, SlidersHorizontal, X } from "lucide-react";
import { useId, type CSSProperties, type ReactElement } from "react";

import {
  THREE_D_BENCHMARK_AXES,
  THREE_D_COMPARE_PRESETS,
  THREE_D_MAX_COMPARE_SLOTS,
  THREE_D_MIN_COMPARE_SLOTS,
  THREE_D_SCORE_META,
  THREE_D_SLOT_STYLES,
  computePeerAxisLeaders,
  computeServiceAverageScore,
  pickThreeDText,
  type ThreeDBenchmarkLocale,
  type ThreeDServiceProfile,
} from "./three-d-competitor-benchmark-data";

import { wrapSvgText } from "@/shared/lib/svg-text-wrap";
import { cn } from "@/shared/lib/utils";

export interface ThreeDCompetitorChartSectionProps {
  readonly locale: ThreeDBenchmarkLocale;
  readonly allServices: readonly ThreeDServiceProfile[];
  readonly selectedServices: readonly ThreeDServiceProfile[];
  readonly activePresetId: string | null;
  readonly liveMessage: string;
  readonly onSelectPreset: (presetId: string) => void;
  readonly onToggleService: (serviceId: string) => void;
}

const COPY = {
  ko: {
    eyebrow: "PEER-TO-PEER COMPARATOR · 1:1 ~ 1:4",
    title: "3D 서비스 간 1:1~1:4 자유 비교 (10대 핵심 축)",
    subtitle:
      "추천 프리셋을 누르거나 아래 19종 목록에서 원하는 2~4개 서비스를 직접 골라, 서로의 강점과 한계를 같은 10개 3D 기능 축 위에서 대조하세요.",
    presetsAria: "추천 3D 서비스 비교 프리셋",
    slotsLabel: "현재 비교 중인 서비스",
    addSelectLabel: "비교함에 서비스 바로 추가",
    addSelectPlaceholder: "서비스 선택 후 비교에 추가…",
    removePrefix: "비교함에서 제거: ",
    minLockedHint: "최소 2개 유지",
    svgTitlePrefix: "선택된 3D 서비스 10축 능력 비교 차트: ",
    svgDesc:
      "공개 기능 스펙을 기준으로 정리한 자체 편집 지수(0~5)입니다. 미실측 FPS나 속도 배수가 아니며, 색상과 기호(● ■ ◆ ▲)로 각 서비스를 구분합니다.",
    svgRegionAria: "3D 서비스 10축 비교 SVG 차트 스크롤 영역",
    matrixHeading: "10대 3D 기능 축 상세 비교표",
    matrixRegionAria: "선택한 3D 서비스 10축 상세 비교표 스크롤 영역",
    axisCol: "비교 축 (공개 스펙 0~5)",
    leaderBadge: "선택군 우위",
    avgRowLabel: "10축 공개 스펙 편집 평균",
    avgRowHint: "기능 커버리지 참고용(절대 우열 아님)",
    pairingRowLabel: "현업 권장 조합",
    scaleNote: "0 미지원 · 1 제한적 · 2 기본/연동 · 3 실무 지원 · 4 전문 강점 · 5 업계 기준",
    kpiSummaryAria: "선택된 3D 서비스 핵심 지표 비교 요약",
    kpiWinsUnit: (n: number) => `우위 ${n}축`,
    kpiParityLabel: "균형 비교",
    matrixFoldHint: "10축 상세 텍스트 펼치기 · 접기",
  },
  en: {
    eyebrow: "PEER-TO-PEER COMPARATOR · 1:1 TO 1:4",
    title: "Interactive 1:1–1:4 Peer-to-Peer Comparison (10 3D Axes)",
    subtitle:
      "Pick a curated peer preset or choose any 2 to 4 services from the 19-tool directory below to contrast their real strengths and limits side by side.",
    presetsAria: "Curated 3D peer comparison presets",
    slotsLabel: "Services currently compared",
    addSelectLabel: "Quick-add a 3D service to compare",
    addSelectPlaceholder: "Select a service to add…",
    removePrefix: "Remove from comparison: ",
    minLockedHint: "Min 2 kept",
    svgTitlePrefix: "10-axis 3D capability comparison chart for: ",
    svgDesc:
      "Editorial 0-to-5 capability index derived from public specifications — not measured FPS or speed multipliers. Distinct pigments and markers (● ■ ◆ ▲) separate each peer.",
    svgRegionAria: "Scrollable 10-axis 3D peer comparison SVG chart",
    matrixHeading: "Detailed 10-Axis Side-by-Side Matrix",
    matrixRegionAria: "Scrollable 10-axis detailed 3D peer comparison table",
    axisCol: "3D Capability Axis (0–5 Rubric)",
    leaderBadge: "Peer edge",
    avgRowLabel: "10-Axis Editorial Average",
    avgRowHint: "Breadth reference only (specialists score focused peaks)",
    pairingRowLabel: "Best paired workflow",
    scaleNote: "0 None · 1 Limited · 2 Basic · 3 Solid · 4 Strong · 5 Benchmark",
    kpiSummaryAria: "Selected 3D services executive KPI summary",
    kpiWinsUnit: (n: number) => `${n} top axes`,
    kpiParityLabel: "Balanced peer",
    matrixFoldHint: "Expand or collapse 10-axis detail table",
  },
} as const;

function renderSlotShape(
  slotIndex: number,
  cx: number,
  cy: number,
  fill: string,
): ReactElement {
  const safeIdx = slotIndex % 4;
  if (safeIdx === 0) {
    return <circle cx={cx} cy={cy} r={3.6} fill={fill} />;
  }
  if (safeIdx === 1) {
    return <rect x={cx - 3.3} y={cy - 3.3} width={6.6} height={6.6} rx={1} fill={fill} />;
  }
  if (safeIdx === 2) {
    return (
      <polygon
        points={`${cx},${cy - 4.1} ${cx + 4.1},${cy} ${cx},${cy + 4.1} ${cx - 4.1},${cy}`}
        fill={fill}
      />
    );
  }
  return (
    <polygon
      points={`${cx},${cy - 4} ${cx + 4},${cy + 3.4} ${cx - 4},${cy + 3.4}`}
      fill={fill}
    />
  );
}

function PeerGroupedBarSvg(props: {
  readonly locale: ThreeDBenchmarkLocale;
  readonly selectedServices: readonly ThreeDServiceProfile[];
}): ReactElement {
  const { locale, selectedServices } = props;
  const copy = COPY[locale];
  const uid = useId();

  const width = 760;
  const labelWidth = 148;
  const plotLeft = labelWidth + 18;
  const plotRight = width - 48;
  const plotWidth = plotRight - plotLeft;
  const barHeight = 9;
  const barGap = 4;
  const slotCount = Math.max(selectedServices.length, 1);
  const groupContentHeight = slotCount * barHeight + Math.max(slotCount - 1, 0) * barGap;
  const rowHeight = Math.max(groupContentHeight + 16, 46);
  const topOffset = 58;
  const bottomOffset = 28;
  const height = topOffset + THREE_D_BENCHMARK_AXES.length * rowHeight + bottomOffset;

  const serviceNames = selectedServices.map((s) => s.shortName).join(", ");
  const svgTitle = `${copy.svgTitlePrefix}${serviceNames}`;

  return (
    <>
      <svg
        data-testid="three-d-peer-comparison-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={svgTitle}
        aria-describedby={`${uid}-svg-sr`}
        className="mx-auto block h-auto min-w-[38rem] w-full max-w-[49rem]"
      >
        <title>{svgTitle}</title>
        <desc>{copy.svgDesc}</desc>

        {/* 범례 행 */}
        {selectedServices.map((service, slotIdx) => {
          const style = THREE_D_SLOT_STYLES[slotIdx] ?? THREE_D_SLOT_STYLES[0];
          const legendX = plotLeft + slotIdx * 136;
          return (
            <g key={`legend-${service.id}`} data-testid={`three-d-svg-legend-${service.id}`}>
              {renderSlotShape(slotIdx, legendX + 5, 18, style.colorVar)}
              <text
                x={legendX + 15}
                y={18}
                fill="var(--tdb-ink)"
                fontSize="11.5"
                fontWeight="700"
                dominantBaseline="middle"
              >
                {service.shortName}
              </text>
            </g>
          );
        })}

        {/* 0~5 눈금선 */}
        {[0, 1, 2, 3, 4, 5].map((tick) => {
          const x = plotLeft + (tick / 5) * plotWidth;
          return (
            <g key={`tick-${tick}`}>
              <line
                x1={x}
                y1={topOffset - 12}
                x2={x}
                y2={height - bottomOffset}
                stroke="var(--tdb-border)"
                strokeWidth={tick === 0 ? 1.4 : 1}
                strokeDasharray={tick === 0 ? undefined : "3 3"}
              />
              <text
                x={x}
                y={topOffset - 22}
                fill="var(--tdb-ink-subtle)"
                fontSize="10"
                fontWeight="700"
                textAnchor="middle"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* 10대 비교 축 그룹 바 */}
        {THREE_D_BENCHMARK_AXES.map((axis, axisIdx) => {
          const rowTop = topOffset + axisIdx * rowHeight;
          const axisLabel = pickThreeDText(axis.shortLabel, locale);
          const wrapped = wrapSvgText(axisLabel, { maxWidth: labelWidth - 10, fontSize: 11.5, maxLines: 2, bold: true });
          const barsStartY = rowTop + (rowHeight - groupContentHeight) / 2;

          return (
            <g key={axis.id} data-testid={`three-d-svg-axis-${axis.id}`}>
              {axisIdx % 2 === 1 ? (
                <rect
                  x={10}
                  y={rowTop}
                  width={width - 20}
                  height={rowHeight}
                  rx={8}
                  fill="var(--tdb-linen)"
                  opacity={0.55}
                />
              ) : null}
              <text
                x={labelWidth}
                y={rowTop + rowHeight / 2 - (wrapped.length > 1 ? 6 : 0)}
                fill="var(--tdb-ink)"
                fontSize="11.5"
                fontWeight="700"
                textAnchor="end"
                dominantBaseline="middle"
              >
                {wrapped.map((line, lineIdx) => (
                  <tspan key={`${axis.id}-l-${lineIdx}`} x={labelWidth} dy={lineIdx === 0 ? 0 : 14}>
                    {line}
                  </tspan>
                ))}
              </text>

              {selectedServices.map((service, slotIdx) => {
                const style = THREE_D_SLOT_STYLES[slotIdx] ?? THREE_D_SLOT_STYLES[0];
                const score = service.axes[axis.id].score;
                const barY = barsStartY + slotIdx * (barHeight + barGap);
                const barWidth = Math.max((score / 5) * plotWidth, score === 0 ? 4 : 10);

                return (
                  <g key={`${axis.id}-${service.id}`}>
                    <title>{`${axisLabel} · ${service.shortName}: ${score}/5 — ${pickThreeDText(service.axes[axis.id].note, locale)}`}</title>
                    <rect
                      x={plotLeft}
                      y={barY}
                      width={plotWidth}
                      height={barHeight}
                      rx={4.5}
                      fill="var(--tdb-neutral-soft)"
                    />
                    <rect
                      data-testid={`three-d-svg-bar-${axis.id}-${service.id}`}
                      x={plotLeft}
                      y={barY}
                      width={barWidth}
                      height={barHeight}
                      rx={4.5}
                      fill={style.colorVar}
                      opacity={score === 0 ? 0.3 : 0.92}
                    />
                    {renderSlotShape(slotIdx, plotLeft + barWidth + 8, barY + barHeight / 2, style.colorVar)}
                    <text
                      x={plotLeft + barWidth + 16}
                      y={barY + barHeight / 2 + 0.5}
                      fill="var(--tdb-ink-muted)"
                      fontSize="9.5"
                      fontWeight="700"
                      dominantBaseline="middle"
                    >
                      {score}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}

        <text
          x={plotLeft}
          y={height - 8}
          fill="var(--tdb-ink-subtle)"
          fontSize="10"
          fontWeight="600"
        >
          {copy.scaleNote}
        </text>
      </svg>

      <ol id={`${uid}-svg-sr`} className="sr-only">
        {THREE_D_BENCHMARK_AXES.map((axis) => (
          <li key={`sr-axis-${axis.id}`}>
            {pickThreeDText(axis.label, locale)}:{" "}
            {selectedServices
              .map((service) => `${service.shortName} ${service.axes[axis.id].score}/5`)
              .join(", ")}
          </li>
        ))}
      </ol>
    </>
  );
}

export function ThreeDCompetitorChartSection(
  props: ThreeDCompetitorChartSectionProps,
): ReactElement {
  const {
    locale,
    allServices,
    selectedServices,
    activePresetId,
    liveMessage,
    onSelectPreset,
    onToggleService,
  } = props;
  const copy = COPY[locale];
  const selectId = useId();

  const selectedIdSet = new Set(selectedServices.map((service) => service.id));
  const unselectedServices = allServices.filter((service) => !selectedIdSet.has(service.id));
  const axisLeaders = computePeerAxisLeaders(selectedServices);
  const canRemove = selectedServices.length > THREE_D_MIN_COMPARE_SLOTS;

  return (
    <section
      aria-labelledby="three-d-comparator-heading"
      data-testid="three-d-comparator-section"
      className="tdb-shell rounded-2xl p-5 sm:p-7 space-y-6"
    >
      <div className="space-y-2">
        <p className="tdb-eyebrow inline-flex items-center gap-2 font-display text-xs font-bold uppercase">
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>{copy.eyebrow}</span>
        </p>
        <h2 id="three-d-comparator-heading" className="tdb-ink text-xl font-black tracking-tight sm:text-2xl">
          {copy.title}
        </h2>
        <p className="tdb-muted max-w-3xl text-xs leading-6 sm:text-sm">{copy.subtitle}</p>
      </div>

      {/* 추천 프리셋 5종 */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-2" role="group" aria-label={copy.presetsAria}>
          {THREE_D_COMPARE_PRESETS.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`three-d-preset-${preset.id}`}
                aria-pressed={isSelected}
                onClick={() => onSelectPreset(preset.id)}
                className={cn(
                  "tdb-interactive min-h-11 rounded-lg px-3.5 py-2 text-left text-xs font-bold motion-safe:enabled:active:scale-[0.98] motion-reduce:active:scale-100",
                  isSelected ? "tdb-nav-pill-active" : "tdb-chip",
                )}
              >
                {pickThreeDText(preset.label, locale)}
              </button>
            );
          })}
        </div>
        {activePresetId ? (
          <p data-testid="three-d-active-preset-subtitle" className="tdb-subtle text-xs font-semibold">
            {pickThreeDText(
              THREE_D_COMPARE_PRESETS.find((p) => p.id === activePresetId)?.subtitle
                ?? THREE_D_COMPARE_PRESETS[0].subtitle,
              locale,
            )}
          </p>
        ) : null}
      </div>

      {/* 활성 비교 슬롯(2~4개) + 빠른 추가 셀렉트 */}
      <div className="tdb-linen rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="tdb-ink text-xs font-bold">
              {copy.slotsLabel} ({selectedServices.length}/{THREE_D_MAX_COMPARE_SLOTS})
            </span>
            {selectedServices.map((service, slotIdx) => {
              const slot = THREE_D_SLOT_STYLES[slotIdx] ?? THREE_D_SLOT_STYLES[0];
              return (
                <span
                  key={service.id}
                  data-testid={`three-d-active-slot-${service.id}`}
                  className={cn("inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold", slot.badgeClass)}
                >
                  <span aria-hidden="true">{slot.glyph}</span>
                  <span>{service.shortName}</span>
                  <button
                    type="button"
                    data-testid={`three-d-remove-slot-${service.id}`}
                    aria-label={`${copy.removePrefix}${service.shortName}`}
                    disabled={!canRemove}
                    onClick={() => onToggleService(service.id)}
                    title={canRemove ? `${copy.removePrefix}${service.shortName}` : copy.minLockedHint}
                    className="tdb-interactive -my-1 -mr-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </span>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={selectId} className="tdb-subtle text-xs font-bold">
              <Plus size={13} className="mr-1 inline" aria-hidden="true" />
              {copy.addSelectLabel}
            </label>
            <select
              id={selectId}
              data-testid="three-d-quick-add-select"
              value=""
              onChange={(event) => {
                if (event.target.value) {
                  onToggleService(event.target.value);
                }
              }}
              className="tdb-input min-h-11 rounded-lg px-3 py-2 text-xs font-semibold"
            >
              <option value="">{copy.addSelectPlaceholder}</option>
              {unselectedServices.map((service) => (
                <option key={service.id} value={service.id}>
                  {locale === "en" ? service.name : `${service.name} (${service.koSubtitle})`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p
          data-testid="three-d-compare-live-status"
          aria-live="polite"
          className="tdb-muted text-xs font-semibold"
        >
          {liveMessage}
        </p>
      </div>

      {/* 선택 피어 2~4종 벤토 KPI 비교 요약 스트립 */}
      <div
        role="region"
        aria-label={copy.kpiSummaryAria}
        data-testid="three-d-peer-kpi-strip"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        {selectedServices.map((service, slotIdx) => {
          const slot = THREE_D_SLOT_STYLES[slotIdx] ?? THREE_D_SLOT_STYLES[0];
          const avg = computeServiceAverageScore(service);
          const pct = Math.min(100, Math.max(4, Math.round((avg / 5) * 100)));
          const winCount = THREE_D_BENCHMARK_AXES.filter((axis) =>
            axisLeaders[axis.id].includes(service.id),
          ).length;

          return (
            <div
              key={`kpi-${service.id}`}
              style={{ "--tdb-kpi-accent": slot.colorVar } as CSSProperties}
              className="tdb-kpi-card tdb-card-lift rounded-2xl p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold", slot.badgeClass)}>
                  <span aria-hidden="true">{slot.glyph}</span>
                  <span>{service.shortName}</span>
                </span>
                <span className={cn("tdb-badge", winCount > 0 ? "tdb-badge-forest" : "tdb-badge-neutral")}>
                  {winCount > 0 ? copy.kpiWinsUnit(winCount) : copy.kpiParityLabel}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="tdb-ink font-display text-2xl font-black tabular-nums">
                  {avg.toFixed(1)}
                  <span className="tdb-subtle ml-0.5 text-xs font-semibold">/ 5.0</span>
                </span>
                <span className="tdb-subtle text-[11px] font-semibold tabular-nums">{pct}%</span>
              </div>
              <div className="tdb-meter-track" aria-hidden="true">
                <span className="tdb-meter-fill" style={{ width: `${pct}%` }} />
              </div>
              <p className="tdb-muted line-clamp-1 text-[11px]">
                {locale === "en" ? service.name : service.koSubtitle}
              </p>
            </div>
          );
        })}
      </div>

      {/* 인라인 SVG 10축 그룹 바 차트 */}
      <div className="tdb-scroll-wrap">
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 좁은 화면에서 가로로 넘치는 SVG 비교 차트를 키보드로 스크롤할 수 있어야 한다(WCAG 2.1.1). */}
        <div tabIndex={0} role="region" aria-label={copy.svgRegionAria} className="tdb-svg-frame tdb-scroll-panel overflow-x-auto rounded-2xl p-4">
          <PeerGroupedBarSvg locale={locale} selectedServices={selectedServices} />
        </div>
      </div>

      {/* 10대 3D 축 상세 비교표 (접기/펼치기 가능) */}
      <details open className="tdb-disclosure space-y-3">
        <summary className="tdb-linen flex min-h-11 items-center justify-between gap-3 rounded-xl px-4 py-2.5">
          <span className="flex flex-wrap items-center gap-2">
            <h3 className="tdb-ink text-sm font-black sm:text-base">{copy.matrixHeading}</h3>
            <span className="tdb-badge tdb-badge-neutral">{copy.matrixFoldHint}</span>
          </span>
          <ChevronDown size={16} className="tdb-disclosure-chevron tdb-subtle shrink-0" aria-hidden="true" />
        </summary>
        <div className="tdb-scroll-wrap">
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 좁은 화면에서 가로로 넘치는 비교표를 키보드만으로 스크롤할 수 있어야 한다(WCAG 2.1.1). */}
          <div tabIndex={0} role="region" aria-label={copy.matrixRegionAria} className="tdb-card tdb-scroll-panel overflow-x-auto rounded-2xl">
            <table data-testid="three-d-head-to-head-table" className="tdb-table w-full min-w-[42rem] border-collapse text-left text-xs">
            <thead>
              <tr className="tdb-linen">
                <th scope="col" className="w-48 px-4 py-3.5 font-black tdb-ink">
                  {copy.axisCol}
                </th>
                {selectedServices.map((service, slotIdx) => {
                  const slot = THREE_D_SLOT_STYLES[slotIdx] ?? THREE_D_SLOT_STYLES[0];
                  return (
                    <th key={service.id} scope="col" className="px-4 py-3.5 font-black tdb-ink">
                      <div className="space-y-1">
                        <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold", slot.badgeClass)}>
                          <span aria-hidden="true">{slot.glyph}</span>
                          <span>{service.shortName}</span>
                        </span>
                        <p className="tdb-subtle text-[11px] font-semibold">
                          {locale === "en" ? service.name : service.koSubtitle}
                        </p>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {THREE_D_BENCHMARK_AXES.map((axis) => {
                const leaders = axisLeaders[axis.id];
                return (
                  <tr key={axis.id} data-testid={`three-d-matrix-row-${axis.id}`}>
                    <th scope="row" className="px-4 py-3.5 font-bold tdb-ink">
                      <p className="font-bold">{pickThreeDText(axis.label, locale)}</p>
                      <p className="tdb-subtle mt-0.5 text-[11px] font-normal leading-5">
                        {pickThreeDText(axis.description, locale)}
                      </p>
                    </th>
                    {selectedServices.map((service) => {
                      const cell = service.axes[axis.id];
                      const scoreMeta = THREE_D_SCORE_META[cell.score];
                      const isLeader = leaders.includes(service.id);
                      return (
                        <td
                          key={`${axis.id}-${service.id}`}
                          data-leader={isLeader ? "true" : "false"}
                          className={cn("px-4 py-3.5", isLeader ? "tdb-leader-cell" : undefined)}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={scoreMeta.badgeClass}>
                              {pickThreeDText(scoreMeta.label, locale)}
                            </span>
                            {isLeader ? (
                              <span className="tdb-eyebrow inline-flex items-center gap-0.5 text-[11px] font-bold">
                                <Award size={12} aria-hidden="true" />
                                <span>{copy.leaderBadge}</span>
                              </span>
                            ) : null}
                          </div>
                          <p className="tdb-muted mt-1.5 leading-5">
                            {pickThreeDText(cell.note, locale)}
                          </p>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr className="tdb-linen">
                <th scope="row" className="px-4 py-3.5 font-black tdb-ink">
                  <p>{copy.avgRowLabel}</p>
                  <p className="tdb-subtle mt-0.5 text-[11px] font-normal">{copy.avgRowHint}</p>
                </th>
                {selectedServices.map((service) => (
                  <td key={`avg-${service.id}`} className="px-4 py-3.5 font-display text-base font-black tdb-ink tabular-nums">
                    {computeServiceAverageScore(service).toFixed(1)} / 5.0
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row" className="px-4 py-3.5 font-bold tdb-ink">
                  {copy.pairingRowLabel}
                </th>
                {selectedServices.map((service) => (
                  <td key={`pair-${service.id}`} className="px-4 py-3.5 tdb-muted leading-5">
                    {pickThreeDText(service.bestPairedWith, locale)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          </div>
        </div>
      </details>
    </section>
  );
}
