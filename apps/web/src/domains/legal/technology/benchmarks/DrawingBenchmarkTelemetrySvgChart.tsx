import { Activity, Cpu, Layers3 } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import type { BilingualText } from "../drawing-tool-comparison-profiles";
import {
  TELEMETRY_HONESTY_BOUNDARIES,
  type TelemetryChartTabId,
} from "./drawing-benchmark-telemetry-data";
import {
  CumulativeStrokeSvg,
  PipelineParitySvg,
  WasmFiltersSvg,
} from "./DrawingBenchmarkTelemetrySvgPanels";

import { cx } from "@/shared/lib/cx";

interface DrawingBenchmarkTelemetrySvgChartProps {
  readonly locale: "ko" | "en";
}

const TABS: readonly {
  readonly id: TelemetryChartTabId;
  readonly label: BilingualText;
  readonly icon: typeof Activity;
}[] = [
  {
    id: "cumulative-stroke",
    label: { ko: "1,000획 누적 O(1) 지연", en: "1,000-Stroke O(1) Latency" },
    icon: Activity,
  },
  {
    id: "wasm64-filters",
    label: { ko: "WASM64 1024px 필터", en: "WASM64 1024px Filters" },
    icon: Cpu,
  },
  {
    id: "pipeline-parity",
    label: { ko: "브러시·3D·연재 정합", en: "Brush · 3D · Handoff Parity" },
    icon: Layers3,
  },
];

const COPY = {
  ko: {
    heading: "실측 성능 · 메모리 · 에셋 정합 인터랙티브 차트",
    subtitle:
      "Node 헤드리스/Vitest 실측치와 파일별 정합 검증 결과를 SVG로 시각화했습니다. 미실측 FPS나 추정 배수 없이 현재 실측과 향후 목표를 분리해 표시합니다.",
    tabGroupAria: "실측 벤치마크 차트 전환",
    budgetLabel: "60fps 프레임 예산 16.6ms 대비 < 4.5% (1,000획 p50=0.181ms / p95=0.595ms)",
    wasmHint: "16B SIMD 스크래치 아레나 + 순수 Rust Clarity로 확장 32.96 MiB · 코어 4.46 MiB 절감 (maxDiff=0)",
    parityHint: "194종 감사 브러시 중복 16→3 클러스터, 24종 Meshy+glbforge 100/100, 6단계 원클릭 인계 연결 완료",
  },
  en: {
    heading: "Interactive Measured Latency, Memory & Asset Parity Charts",
    subtitle:
      "Visualizes headless Node/Vitest benchmarks and asset audits with zero invented FPS multipliers, keeping Current Measured and Target Roadmap boundaries separate.",
    tabGroupAria: "Switch measured benchmark chart",
    budgetLabel: "Under 4.5% of 16.6ms 60fps budget (1,000 strokes p50=0.181ms / p95=0.595ms)",
    wasmHint: "16B SIMD scratch arenas + pure-Rust Clarity cut memory to 32.96 MiB ext / 4.46 MiB core (maxDiff=0)",
    parityHint: "194 audited brushes deduplicated (16→3 clusters), 24 Meshy+glbforge 100/100 props & 6-stage handoff wired",
  },
} as const;

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "ko" ? text.ko : text.en;
}

export function DrawingBenchmarkTelemetrySvgChart({ locale }: DrawingBenchmarkTelemetrySvgChartProps): ReactElement {
  const [activeTab, setActiveTab] = useState<TelemetryChartTabId>("cumulative-stroke");
  const tabsRef = useRef<HTMLDivElement>(null);
  const copy = COPY[locale];

  const moveTab = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const target = {
      ArrowRight: (index + 1) % TABS.length,
      ArrowLeft: (index - 1 + TABS.length) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    }[event.key];
    const next = target === undefined ? undefined : TABS[target];
    if (target === undefined || !next) return;
    event.preventDefault();
    setActiveTab(next.id);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>("[role='tab']")[target]?.focus();
  };

  const hint =
    activeTab === "cumulative-stroke"
      ? copy.budgetLabel
      : activeTab === "wasm64-filters"
        ? copy.wasmHint
        : copy.parityHint;

  return (
    <section
      data-testid="drawing-telemetry-svg-section"
      aria-labelledby="drawing-telemetry-heading"
      className="mt-8 min-w-0 overflow-hidden rounded-4xl border border-line/80 bg-panel/80 p-4 shadow-sm [word-break:keep-all] tabular-nums sm:mt-10 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-3xl">
          <h2 id="drawing-telemetry-heading" className="break-keep text-xl font-bold tracking-tight text-fg sm:text-2xl">
            {copy.heading}
          </h2>
          <p className="mt-1.5 break-keep text-xs leading-6 text-fg-2 sm:text-sm">{copy.subtitle}</p>
        </div>
        <div ref={tabsRef} role="tablist" aria-label={copy.tabGroupAria} className="flex flex-wrap gap-2">
          {TABS.map((tab, index) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                id={`telemetry-tab-${tab.id}`}
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                aria-controls="telemetry-tabpanel"
                data-testid={`telemetry-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => moveTab(event, index)}
                className={cx(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent forced-colors:focus-visible:outline forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[Highlight]",
                  selected
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-2 hover:border-accent/45 hover:text-accent",
                )}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{pick(tab.label, locale)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        id="telemetry-tabpanel"
        role="tabpanel"
        aria-labelledby={`telemetry-tab-${activeTab}`}
        className="mt-5 overflow-hidden rounded-2xl border border-line/75 bg-card p-3 sm:p-5"
      >
        <p className="mb-3 break-keep text-xs font-semibold text-fg-2">{hint}</p>
        {activeTab === "cumulative-stroke" ? <CumulativeStrokeSvg locale={locale} /> : null}
        {activeTab === "wasm64-filters" ? <WasmFiltersSvg locale={locale} /> : null}
        {activeTab === "pipeline-parity" ? <PipelineParitySvg locale={locale} /> : null}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {TELEMETRY_HONESTY_BOUNDARIES.map((item) => (
          <article
            key={item.id}
            data-testid={`telemetry-boundary-${item.scope}`}
            className={cx(
              "rounded-2xl border px-4 py-3 text-xs leading-6",
              item.scope === "current"
                ? "border-good/35 bg-good/10 text-fg-2"
                : "border-warn/35 bg-warn/10 text-fg-2",
            )}
          >
            <h3 className={cx("font-bold", item.scope === "current" ? "text-good" : "text-warn")}>
              {pick(item.title, locale)}
            </h3>
            <p className="mt-1 break-keep">{pick(item.detail, locale)}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
