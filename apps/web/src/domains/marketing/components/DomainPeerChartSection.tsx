/**
 * 도메인 서비스 간 2~4종 상호 비교(Peer-to-Peer) 인터랙티브 컨트롤 & 전체 축 매트릭스 섹션.
 */

import { Award, BarChart3, ChevronDown, Plus, Radar, SlidersHorizontal, X } from "lucide-react";
import { useId, useState, type CSSProperties, type ReactElement } from "react";

import {
  DOMAIN_MAX_COMPARE_SLOTS,
  DOMAIN_MIN_COMPARE_SLOTS,
  DOMAIN_SCORE_META,
  DOMAIN_SLOT_STYLES,
  computeDomainAxisLeaders,
  computeDomainServiceAverage,
  pickDomainText,
  pickServiceName,
  type DomainBenchmarkAxis,
  type DomainBenchmarkLocale,
  type DomainComparePreset,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";
import { DomainPeerGroupedBarSvg } from "./DomainPeerGroupedBarSvg";
import { DomainPeerRadarChart } from "./DomainPeerRadarChart";

import { cn } from "@/shared/lib/utils";

type ChartViewMode = "both" | "radar" | "bars";

export interface DomainPeerChartSectionProps {
  readonly locale: DomainBenchmarkLocale;
  readonly testIdPrefix: string;
  readonly axes: readonly DomainBenchmarkAxis[];
  readonly allServices: readonly DomainServiceProfile[];
  readonly selectedServices: readonly DomainServiceProfile[];
  readonly presets: readonly DomainComparePreset[];
  readonly activePresetId: string | null;
  readonly liveMessage: string;
  readonly onSelectPreset: (presetId: string) => void;
  readonly onToggleService: (serviceId: string) => void;
}

const COPY = {
  ko: {
    eyebrow: "PEER-TO-PEER COMPARATOR · 2~4 SERVICES",
    title: "서비스 간 1:1~1:4 상호 비교 차트 & 전체 축 매트릭스",
    subtitle:
      "추천 프리셋으로 주요 서비스를 바로 대조하거나, 아래 목록에서 원하는 2~4개 서비스를 직접 조합해 같은 평가 축에서 강점과 한계를 비교하세요.",
    presetsAria: "추천 서비스 비교 프리셋",
    slotsLabel: "현재 비교 중인 서비스",
    addSelectLabel: "비교함에 서비스 추가",
    addSelectPlaceholder: "서비스 선택 후 비교함에 추가…",
    removePrefix: "비교함에서 제거: ",
    minLockedHint: "최소 2개 유지",
    svgTitlePrefix: "선택 서비스 능력 비교 차트: ",
    svgDesc:
      "공개 기능 스펙 기준 자체 편집 지수(0~5)입니다. 미실측 속도나 프레임 수치가 아니며, 색상과 기호(● ■ ◆ ▲)로 각 서비스를 구분합니다.",
    svgRegionAria: "서비스 상호 비교 SVG 차트 스크롤 영역",
    matrixHeading: "전체 평가 축 상세 비교표",
    matrixRegionAria: "선택 서비스 전체 평가 축 비교표 스크롤 영역",
    axisCol: "비교 축 (공개 스펙 0~5)",
    leaderBadge: "선택군 우위",
    avgRowLabel: "공개 스펙 편집 평균",
    avgRowHint: "기능 폭 참고용(전문화 도구는 특정 축에 집중됨)",
    pairingRowLabel: "현업 권장 조합",
    scaleNote: "0 미지원 · 1 제한적 · 2 기본/연동 · 3 실무 지원 · 4 전문 강점 · 5 업계 기준",
    kpiAria: "선택된 서비스 핵심 비교 지표 요약",
    kpiWins: (n: number) => `우위 ${n}축`,
    kpiParity: "균형 비교",
    matrixFoldHint: "상세 표 접기 · 펼치기",
    viewSwitchAria: "비교 차트 보기 전환",
    viewBoth: "레이더 + 막대",
    viewRadar: "다축 레이더",
    viewBars: "막대 비교",
    radarTitlePrefix: "다축 레이더 능력 프로필: ",
    radarRegionAria: "서비스 상호 비교 다축 레이더 SVG 차트",
  },
  en: {
    eyebrow: "PEER-TO-PEER COMPARATOR · 2 TO 4 SERVICES",
    title: "Interactive 2–4 Peer Comparison Chart & Full Axis Matrix",
    subtitle:
      "Pick a curated peer preset or choose any 2 to 4 services below to contrast strengths and limits side by side across the same capability axes.",
    presetsAria: "Curated peer comparison presets",
    slotsLabel: "Services currently compared",
    addSelectLabel: "Quick-add a service to compare",
    addSelectPlaceholder: "Select a service to add…",
    removePrefix: "Remove from comparison: ",
    minLockedHint: "Min 2 kept",
    svgTitlePrefix: "Peer capability comparison chart for: ",
    svgDesc:
      "Editorial 0-to-5 capability index derived from public specifications — not measured speed multipliers. Distinct colors and markers (● ■ ◆ ▲) separate each peer.",
    svgRegionAria: "Scrollable peer comparison SVG chart",
    matrixHeading: "Full Axis Side-by-Side Matrix",
    matrixRegionAria: "Scrollable full axis peer comparison table",
    axisCol: "Capability Axis (0–5 Rubric)",
    leaderBadge: "Peer edge",
    avgRowLabel: "Editorial Spec Average",
    avgRowHint: "Breadth reference only (specialists peak on focused axes)",
    pairingRowLabel: "Best paired workflow",
    scaleNote: "0 None · 1 Limited · 2 Basic · 3 Solid · 4 Strong · 5 Benchmark",
    kpiAria: "Selected services executive KPI summary",
    kpiWins: (n: number) => `${n} top axes`,
    kpiParity: "Balanced peer",
    matrixFoldHint: "Expand or collapse detail table",
    viewSwitchAria: "Switch comparison chart view",
    viewBoth: "Radar + Bars",
    viewRadar: "Radar Only",
    viewBars: "Bars Only",
    radarTitlePrefix: "Multi-axis radar capability profile for: ",
    radarRegionAria: "Interactive multi-axis peer radar SVG chart",
  },
} as const;

export function DomainPeerChartSection(props: DomainPeerChartSectionProps): ReactElement {
  const { locale, testIdPrefix, axes, allServices, selectedServices, presets, activePresetId, liveMessage, onSelectPreset, onToggleService } = props;
  const copy = COPY[locale];
  const headingId = useId();
  const selectId = useId();
  const [chartView, setChartView] = useState<ChartViewMode>("both");

  const selectedIds = new Set(selectedServices.map((s) => s.id));
  const availableToAdd = allServices.filter((s) => !selectedIds.has(s.id));
  const canAddMore = selectedServices.length < DOMAIN_MAX_COMPARE_SLOTS;
  const canRemove = selectedServices.length > DOMAIN_MIN_COMPARE_SLOTS;

  return (
    <section aria-labelledby={headingId} data-testid={`${testIdPrefix}-comparator-section`} className="dpb-card rounded-2xl p-5 sm:p-7 space-y-6">
      <div className="space-y-2">
        <p className="dpb-eyebrow text-xs font-bold flex items-center gap-1.5">
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>{copy.eyebrow}</span>
        </p>
        <h2 id={headingId} className="dpb-ink text-xl sm:text-2xl font-bold tracking-tight [text-wrap:balance]">{copy.title}</h2>
        <p className="dpb-muted text-sm leading-relaxed max-w-3xl">{copy.subtitle}</p>
      </div>

      <div role="group" aria-label={copy.presetsAria} className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {presets.map((preset) => {
          const isActive = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`${testIdPrefix}-preset-${preset.id}`}
              aria-pressed={isActive}
              onClick={() => onSelectPreset(preset.id)}
              className={cn("dpb-interactive min-h-11 rounded-xl px-3.5 py-2.5 text-left enabled:active:scale-[0.98]", isActive ? "dpb-chip-active" : "dpb-chip")}
            >
              <span className="block text-xs font-bold">{pickDomainText(preset.label, locale)}</span>
              <span className="mt-0.5 block text-xs leading-snug opacity-85">{pickDomainText(preset.description, locale)}</span>
            </button>
          );
        })}
      </div>

      <div className="dpb-linen rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="dpb-ink text-xs font-bold">
            {copy.slotsLabel} ({selectedServices.length}/{DOMAIN_MAX_COMPARE_SLOTS})
          </p>
          {canAddMore && availableToAdd.length > 0 ? (
            <div className="flex items-center gap-2">
              <label htmlFor={selectId} className="sr-only">
                {copy.addSelectLabel}
              </label>
              <Plus size={14} className="dpb-subtle shrink-0" aria-hidden="true" />
              <select
                id={selectId}
                data-testid={`${testIdPrefix}-quick-add-select`}
                value=""
                onChange={(event) => {
                  const id = event.target.value;
                  if (id) onToggleService(id);
                }}
                className="dpb-input min-h-11 rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                <option value="">{copy.addSelectPlaceholder}</option>
                {availableToAdd.map((service) => (
                  <option key={service.id} value={service.id}>
                    {pickServiceName(service, locale)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2" data-testid={`${testIdPrefix}-selected-slots`}>
          {selectedServices.map((service, idx) => {
            const style = DOMAIN_SLOT_STYLES[idx] ?? DOMAIN_SLOT_STYLES[0];
            const displayName = pickServiceName(service, locale);
            return (
              <span
                key={service.id}
                data-testid={`${testIdPrefix}-slot-${service.id}`}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-bold",
                  style.slotClass,
                )}
              >
                <span aria-hidden="true">{style.marker}</span>
                <span>{displayName}</span>
                {canRemove ? (
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-remove-${service.id}`}
                    aria-label={`${copy.removePrefix}${displayName}`}
                    onClick={() => onToggleService(service.id)}
                    className="dpb-interactive inline-flex min-h-11 min-w-11 -my-2 -mr-2 items-center justify-center rounded-md hover:opacity-75"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : (
                  <span className="text-xs font-semibold opacity-80">({copy.minLockedHint})</span>
                )}
              </span>
            );
          })}
        </div>

        <p role="status" aria-live="polite" className="dpb-subtle text-xs font-medium min-h-4">
          {liveMessage || copy.scaleNote}
        </p>
      </div>

      <div
        role="region"
        aria-label={copy.kpiAria}
        data-testid={`${testIdPrefix}-peer-kpi-strip`}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        {selectedServices.map((service, idx) => {
          const style = DOMAIN_SLOT_STYLES[idx] ?? DOMAIN_SLOT_STYLES[0];
          const avg = computeDomainServiceAverage(service, axes);
          const pct = Math.min(100, Math.max(4, Math.round((avg / 5) * 100)));
          const wins = axes.filter((axis) => computeDomainAxisLeaders(selectedServices, axis.id).has(service.id)).length;
          return (
            <div
              key={`kpi-${service.id}`}
              style={{ "--dpb-kpi-accent": style.colorVar } as CSSProperties}
              className="dpb-kpi-card dpb-card-lift rounded-2xl p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold", style.slotClass)}>
                  <span aria-hidden="true">{style.marker}</span>
                  <span>{service.shortName}</span>
                </span>
                <span className={cn("dpb-badge", wins > 0 ? "dpb-badge-forest" : "dpb-badge-neutral")}>
                  {wins > 0 ? copy.kpiWins(wins) : copy.kpiParity}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="dpb-ink font-display text-2xl font-bold tabular-nums">
                  {avg.toFixed(1)}<span className="dpb-subtle ml-0.5 text-xs font-semibold">/ 5.0</span>
                </span>
                <span className="dpb-subtle text-xs font-semibold tabular-nums">{pct}%</span>
              </div>
              <div className="dpb-meter-track" aria-hidden="true">
                <span className="dpb-meter-fill" style={{ width: `${pct}%` }} />
              </div>
              <p className="dpb-muted line-clamp-1 text-xs">{pickDomainText(service.roleBadge, locale)}</p>
            </div>
          );
        })}
      </div>

      <div className="space-y-4">
        <div
          role="group"
          aria-label={copy.viewSwitchAria}
          data-testid={`${testIdPrefix}-chart-view-toggle`}
          className="dpb-view-switch inline-flex flex-wrap gap-1 rounded-2xl p-1.5"
        >
          {([
            ["both", copy.viewBoth, Radar],
            ["radar", copy.viewRadar, Radar],
            ["bars", copy.viewBars, BarChart3],
          ] as const).map(([mode, label, Icon]) => {
            const active = chartView === mode;
            return (
              <button
                key={mode}
                type="button"
                data-testid={`${testIdPrefix}-chart-view-${mode}`}
                aria-pressed={active}
                onClick={() => setChartView(mode)}
                className={cn(
                  "dpb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold",
                  active ? "dpb-view-switch-btn-active" : "dpb-view-switch-btn",
                )}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className={cn("grid gap-4", chartView === "both" ? "xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)]" : "grid-cols-1")}>
          {chartView !== "bars" ? (
            <div role="region" aria-label={copy.radarRegionAria} className="dpb-svg-frame rounded-xl p-4">
              <DomainPeerRadarChart
                locale={locale}
                testIdPrefix={testIdPrefix}
                axes={axes}
                selectedServices={selectedServices}
                titlePrefix={copy.radarTitlePrefix}
                descText={copy.svgDesc}
              />
            </div>
          ) : null}
          {chartView !== "radar" ? (
            <div className="dpb-scroll-wrap">
              <div
                role="region"
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장
                tabIndex={0}
                aria-label={copy.svgRegionAria}
                className="dpb-svg-frame dpb-scroll-panel overflow-x-auto rounded-xl p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <DomainPeerGroupedBarSvg
                  locale={locale}
                  testIdPrefix={testIdPrefix}
                  axes={axes}
                  selectedServices={selectedServices}
                  titlePrefix={copy.svgTitlePrefix}
                  descText={copy.svgDesc}
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <details open className="dpb-disclosure space-y-2.5">
        <summary className="dpb-linen flex min-h-11 items-center justify-between gap-3 rounded-xl px-4 py-2.5">
          <span className="flex flex-wrap items-center gap-2">
            <h3 className="dpb-ink text-sm font-bold sm:text-base">{copy.matrixHeading}</h3>
            <span className="dpb-badge dpb-badge-neutral">{copy.matrixFoldHint}</span>
          </span>
          <ChevronDown size={16} className="dpb-disclosure-chevron dpb-subtle shrink-0" aria-hidden="true" />
        </summary>
        <div className="dpb-scroll-wrap">
          <div
            role="region"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장
            tabIndex={0}
            aria-label={copy.matrixRegionAria}
            className="dpb-scroll-panel overflow-x-auto rounded-xl border dpb-divider focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <table className="dpb-table w-full min-w-[38rem] border-collapse text-left text-xs">
            <thead>
              <tr className="dpb-linen">
                <th scope="col" className="p-3 font-bold dpb-ink w-[14rem]">
                  {copy.axisCol}
                </th>
                {selectedServices.map((service, idx) => {
                  const style = DOMAIN_SLOT_STYLES[idx] ?? DOMAIN_SLOT_STYLES[0];
                  return (
                    <th key={`th-${service.id}`} scope="col" className="p-3 font-bold dpb-ink">
                      <span className="inline-flex items-center gap-1.5">
                        <span style={{ color: style.colorVar }} aria-hidden="true">
                          {style.marker}
                        </span>
                        <span>{service.shortName}</span>
                      </span>
                      <span className="mt-0.5 block text-xs font-normal dpb-subtle">
                        {pickDomainText(service.roleBadge, locale)}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {axes.map((axis) => {
                const leaders = computeDomainAxisLeaders(selectedServices, axis.id);
                return (
                  <tr key={`row-${axis.id}`}>
                    <th scope="row" className="p-3 font-semibold dpb-ink">
                      <span className="block">{pickDomainText(axis.label, locale)}</span>
                      <span className="mt-0.5 block text-xs font-normal dpb-subtle">
                        {pickDomainText(axis.description, locale)}
                      </span>
                    </th>
                    {selectedServices.map((service) => {
                      const score = service.scores[axis.id] ?? 0;
                      const isLeader = leaders.has(service.id);
                      return (
                        <td
                          key={`cell-${axis.id}-${service.id}`}
                          className={cn("p-3 tabular-nums", isLeader && "dpb-leader-cell")}
                        >
                          <div className="flex items-center gap-1.5 font-bold dpb-ink">
                            <span>{score}/5</span>
                            <span className="text-xs font-medium dpb-muted">
                              {pickDomainText(DOMAIN_SCORE_META[score], locale)}
                            </span>
                          </div>
                          {isLeader ? (
                            <span className="mt-1 inline-flex items-center gap-1 text-xs font-bold dpb-eyebrow">
                              <Award size={11} aria-hidden="true" />
                              {copy.leaderBadge}
                            </span>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}

              <tr className="dpb-linen">
                <th scope="row" className="p-3 font-bold dpb-ink">
                  <span className="block">{copy.avgRowLabel}</span>
                  <span className="mt-0.5 block text-xs font-normal dpb-subtle">{copy.avgRowHint}</span>
                </th>
                {selectedServices.map((service) => (
                  <td key={`avg-${service.id}`} className="p-3 font-bold text-sm tabular-nums dpb-ink">
                    {computeDomainServiceAverage(service, axes).toFixed(1)} / 5.0
                  </td>
                ))}
              </tr>

              <tr>
                <th scope="row" className="p-3 font-bold dpb-ink">
                  {copy.pairingRowLabel}
                </th>
                {selectedServices.map((service) => (
                  <td key={`pair-${service.id}`} className="p-3 text-xs leading-relaxed dpb-muted">
                    {pickDomainText(service.bestPairing, locale)}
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
