/**
 * 첫 화면의 비교 그래프. 이름줄을 누르면 그 서비스만 또렷해진다.
 */

import { ChartPie, X } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  DOMAIN_SCORE_META,
  DOMAIN_SLOT_STYLES,
  computeDomainServiceAverage,
  pickDomainText,
  type DomainBenchmarkAxis,
  type DomainBenchmarkLocale,
  type DomainComparePreset,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";
import { DomainPeerGroupedBarSvg } from "./DomainPeerGroupedBarSvg";
import { DomainPeerRadarChart } from "./DomainPeerRadarChart";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { cn } from "@/shared/lib/utils";

export interface DomainPeerChartSectionProps {
  readonly locale: DomainBenchmarkLocale;
  readonly testIdPrefix: string;
  readonly axes: readonly DomainBenchmarkAxis[];
  readonly selectedServices: readonly DomainServiceProfile[];
  readonly presets: readonly DomainComparePreset[];
  readonly activePresetId: string | null;
  readonly liveMessage: string;
  readonly onSelectPreset: (presetId: string) => void;
  readonly onToggleService: (serviceId: string) => void;
  /** 아래 목록으로 가서 서비스를 고르게 한다. */
  readonly onPickServices: () => void;
}

type ChartView = "radar" | "bars" | "both";

const COPY = {
  ko: {
    region: "비교 그래프",
    presets: "추천",
    pick: "바꾸기",
    view: "그래프 모양",
    views: { radar: "레이더", bars: "막대", both: "둘 다" },
    axis: "항목별 점수",
    axisShort: "점수",
    remove: (name: string) => `${name} 빼기`,
    chartTitle: (names: string) => `서비스 비교: ${names}`,
    chartDesc: "공개 기능 스펙 기준 자체 편집 지수(0~5)입니다. 미실측 속도나 프레임 수치가 아니며, 색상과 기호(● ■ ◆ ▲)로 각 서비스를 구분합니다.",
    average: "평균",
  },
  en: {
    region: "Comparison chart",
    presets: "Suggested",
    pick: "Change",
    view: "Chart type",
    views: { radar: "Radar", bars: "Bars", both: "Both" },
    axis: "Score by criterion",
    axisShort: "Scores",
    remove: (name: string) => `Remove ${name}`,
    chartTitle: (names: string) => `Service comparison: ${names}`,
    chartDesc: "Editorial 0-to-5 capability index derived from public specifications — not measured speed multipliers. Distinct colors and markers (● ■ ◆ ▲) separate each peer.",
    average: "average",
  },
} as const;

export function DomainPeerChartSection(props: DomainPeerChartSectionProps): ReactElement {
  const {
    locale, testIdPrefix: prefix, axes, selectedServices, presets, activePresetId, liveMessage,
    onSelectPreset, onToggleService, onPickServices,
  } = props;
  const copy = COPY[locale];
  const [view, setView] = useState<ChartView>("radar");
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [focusedAxisId, setFocusedAxisId] = useState<string | null>(null);

  const spotlightId = selectedServices.some((service) => service.id === pinnedId) ? pinnedId : null;
  const focusedAxis = axes.find((axis) => axis.id === focusedAxisId) ?? null;
  const chart = {
    locale,
    testIdPrefix: prefix,
    axes,
    selectedServices,
    title: copy.chartTitle(selectedServices.map((service) => service.shortName).join(", ")),
    description: copy.chartDesc,
    spotlightId,
  };

  return (
    <section aria-label={copy.region} data-testid={`${prefix}-chart-section`} className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-10">
      <div className="grid content-start gap-4">
        <ul data-testid={`${prefix}-selected-slots`} className="grid grid-cols-2 gap-x-3 lg:grid-cols-1">
          {selectedServices.map((service, slot) => {
            const style = DOMAIN_SLOT_STYLES[slot] ?? DOMAIN_SLOT_STYLES[0];
            const average = computeDomainServiceAverage(service, axes);
            const pinned = spotlightId === service.id;
            return (
              <li key={service.id} data-testid={`${prefix}-slot-${service.id}`} className="flex items-center">
                <button
                  type="button"
                  aria-pressed={pinned}
                  aria-label={`${service.shortName}, ${copy.average} ${average.toFixed(1)}`}
                  onClick={() => setPinnedId(pinned ? null : service.id)}
                  className={cn("dpb-legend min-h-12 min-w-0 flex-1", pinned && "dpb-legend-on")}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span style={{ color: style?.colorVar }} aria-hidden="true">{style?.marker}</span>
                    <span className="truncate">{service.shortName}</span>
                  </span>
                  <span className="dpb-meter-track" aria-hidden="true">
                    <span className="dpb-meter-fill" style={{ width: `${(average / 5) * 100}%`, backgroundColor: style?.colorVar }} />
                  </span>
                </button>
                {pinned ? (
                  <button
                    type="button"
                    data-testid={`${prefix}-remove-${service.id}`}
                    aria-label={copy.remove(service.shortName)}
                    onClick={() => onToggleService(service.id)}
                    className="grid size-11 shrink-0 place-items-center rounded-full text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <MoreMenu
            label={copy.presets}
            text={copy.presets}
            items={presets.map((preset) => ({
              id: preset.id,
              label: pickDomainText(preset.label, locale),
              active: preset.id === activePresetId,
              onSelect: () => onSelectPreset(preset.id),
            }))}
          />
          <MoreMenu
            label={`${copy.view}: ${copy.views[view]}`}
            icon={ChartPie}
            items={(["radar", "bars", "both"] as const).map((id) => ({
              id,
              label: copy.views[id],
              active: view === id,
              onSelect: () => setView(id),
            }))}
          />
          <MoreMenu
            label={copy.axis}
            text={focusedAxis ? pickDomainText(focusedAxis.shortLabel, locale) : copy.axisShort}
            items={axes.map((axis) => ({
              id: axis.id,
              label: pickDomainText(axis.label, locale),
              active: axis.id === focusedAxis?.id,
              onSelect: () => setFocusedAxisId(axis.id === focusedAxis?.id ? null : axis.id),
            }))}
          />
        </div>
        <button
          type="button"
          data-testid={`${prefix}-pick-services`}
          onClick={onPickServices}
          className="min-h-11 min-w-11 justify-self-start text-left text-sm font-bold text-fg underline decoration-2 underline-offset-4 focus-visible:outline-2 focus-visible:outline-accent"
        >
          {copy.pick}
        </button>
        <p role="status" aria-live="polite" data-testid={`${prefix}-live`} className="text-sm text-fg-2 empty:hidden">{liveMessage}</p>
      </div>

      <div className="order-first grid content-start gap-3 lg:order-none">
        <div className={cn("grid items-start gap-6", view === "both" && "xl:grid-cols-2")}>
          {view === "bars" ? null : <DomainPeerRadarChart {...chart} focusedAxisId={focusedAxis?.id ?? null} onFocusAxis={setFocusedAxisId} />}
          {view === "radar" ? null : <DomainPeerGroupedBarSvg {...chart} />}
        </div>
        <div role="status" aria-live="polite" data-testid={`${prefix}-radar-readout`} className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm font-semibold tabular-nums text-fg empty:hidden">
          {focusedAxis ? selectedServices.map((service, slot) => {
            const style = DOMAIN_SLOT_STYLES[slot] ?? DOMAIN_SLOT_STYLES[0];
            const score = service.scores[focusedAxis.id] ?? 0;
            return (
              <span key={service.id} title={pickDomainText(DOMAIN_SCORE_META[score], locale)}>
                <span style={{ color: style?.colorVar }} aria-hidden="true">{style?.marker} </span>
                {service.shortName} {score}/5
              </span>
            );
          }) : null}
        </div>
      </div>
    </section>
  );
}
