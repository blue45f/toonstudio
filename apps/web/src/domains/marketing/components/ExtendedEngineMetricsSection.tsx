/**
 * 확장 엔진 및 인프라 6대 기술 지표 섹션.
 *
 * - 레이어/타일 캐시, 후처리 필터 연산, Yjs CRDT+OPFS 동기화, 7대 포맷 호환,
 *   GPU VRAM(1,819개 정적 3D 에셋 기준 KTX2 전환), 셰이더/draw call 예산을
 *   `실측(Measured)` · `아키텍처 검증(Contract)` · `목표(Target)`로 분리해 투명하게 공개한다.
 */

import { Cpu, FileCode2, ShieldAlert } from "lucide-react";
import { useId, useState, type ReactElement } from "react";

import {
  pickDomainText,
  type DomainBenchmarkLocale,
  type ExtendedEngineMetricItem,
  type ExtendedMetricStatus,
} from "./domain-peer-benchmark-types";
import {
  EXTENDED_ENGINE_METRICS,
  EXTENDED_METRIC_STATUS_META,
} from "./extended-engine-metrics-data";

import { cn } from "@/shared/lib/utils";

export interface ExtendedEngineMetricsSectionProps {
  readonly locale: DomainBenchmarkLocale;
  readonly metrics?: readonly ExtendedEngineMetricItem[];
}

type StatusFilter = "all" | ExtendedMetricStatus;

const COPY = {
  ko: {
    eyebrow: "EXTENDED ENGINE & INFRASTRUCTURE METRICS",
    title: "확장 엔진·인프라 6대 기준 (실측 · 아키텍처 검증 · 목표 구분)",
    subtitle:
      "서비스 기능 비교와 별개로, 실제 장편 원고·대용량 3D·오프라인 멀티 디바이스 작업에서 체감 품질을 가르는 6대 엔진 지표를 검증 수준별로 구분해 공개합니다.",
    filterAll: "전체 6항목",
    filterMeasured: "실측 포함",
    filterContract: "아키텍처 검증",
    filterTarget: "목표 포함",
    honestyLabel: "정직한 측정 경계",
    evidenceLabel: "코드베이스 근거 경로",
    statusCount: (shown: number, total: number) => `${shown} / ${total}개 엔진 지표 표시 중`,
  },
  en: {
    eyebrow: "EXTENDED ENGINE & INFRASTRUCTURE METRICS",
    title: "6 Extended Engine & Infrastructure Benchmarks (Measured · Contract · Target)",
    subtitle:
      "Beyond feature matrices, these 6 engineering pillars govern long-episode layers, heavy 3D VRAM budgets, offline durability and interchange — with strict separation between measured counts, verified contracts and active targets.",
    filterAll: "All 6 metrics",
    filterMeasured: "Includes Measured",
    filterContract: "Architecture Contract",
    filterTarget: "Includes Target",
    honestyLabel: "Measurement boundary",
    evidenceLabel: "Repository evidence paths",
    statusCount: (shown: number, total: number) => `Showing ${shown} of ${total} engine metrics`,
  },
} as const;

export function ExtendedEngineMetricsSection(
  props: ExtendedEngineMetricsSectionProps,
): ReactElement {
  const { locale, metrics = EXTENDED_ENGINE_METRICS } = props;
  const copy = COPY[locale];
  const headingId = useId();
  const [filter, setFilter] = useState<StatusFilter>("all");

  const visibleMetrics = metrics.filter((item) => {
    if (filter === "all") return true;
    return item.status === filter || item.secondaryStatus === filter;
  });

  const filterButtons: readonly { readonly id: StatusFilter; readonly label: string }[] = [
    { id: "all", label: copy.filterAll },
    { id: "measured", label: copy.filterMeasured },
    { id: "contract", label: copy.filterContract },
    { id: "target", label: copy.filterTarget },
  ];

  return (
    <section
      aria-labelledby={headingId}
      data-testid="extended-engine-metrics-section"
      className="dpb-card rounded-2xl p-5 sm:p-7 space-y-6"
    >
      <div className="space-y-2">
        <p className="dpb-eyebrow text-xs font-bold uppercase flex items-center gap-1.5">
          <Cpu size={14} aria-hidden="true" />
          <span>{copy.eyebrow}</span>
        </p>
        <h2 id={headingId} className="dpb-ink text-xl sm:text-2xl font-bold tracking-tight [text-wrap:balance]">
          {copy.title}
        </h2>
        <p className="dpb-muted text-sm leading-relaxed max-w-3xl">{copy.subtitle}</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={copy.title} className="flex flex-wrap gap-2">
          {filterButtons.map((btn) => {
            const active = filter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                data-testid={`engine-metric-filter-${btn.id}`}
                aria-pressed={active}
                onClick={() => setFilter(btn.id)}
                className={cn(
                  "dpb-interactive min-h-11 rounded-xl px-3.5 py-2 text-xs font-bold enabled:active:scale-[0.98]",
                  active ? "dpb-chip-active" : "dpb-chip",
                )}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
        <p
          data-testid="engine-metric-count"
          role="status"
          className="dpb-subtle text-xs font-semibold tabular-nums"
        >
          {copy.statusCount(visibleMetrics.length, metrics.length)}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {visibleMetrics.map((metric) => {
          const primaryMeta = EXTENDED_METRIC_STATUS_META[metric.status];
          const secondaryMeta = metric.secondaryStatus
            ? EXTENDED_METRIC_STATUS_META[metric.secondaryStatus]
            : null;

          return (
            <article
              key={metric.id}
              data-testid={`engine-metric-card-${metric.id}`}
              className="dpb-shell rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="dpb-badge dpb-badge-neutral">
                    {metric.order}. {pickDomainText(metric.category, locale)}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <span
                      data-testid={`engine-metric-status-${metric.id}`}
                      className={primaryMeta.badgeClass}
                    >
                      {pickDomainText(primaryMeta.label, locale)}
                    </span>
                    {secondaryMeta ? (
                      <span className={secondaryMeta.badgeClass}>
                        {pickDomainText(secondaryMeta.label, locale)}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div>
                  <h3 className="dpb-ink text-base font-bold leading-snug">
                    {pickDomainText(metric.title, locale)}
                  </h3>
                  <p className="mt-1.5 dpb-eyebrow text-sm font-bold tabular-nums">
                    {pickDomainText(metric.headlineMetric, locale)}
                  </p>
                </div>

                <p className="dpb-muted text-xs leading-relaxed">
                  {pickDomainText(metric.detail, locale)}
                </p>

                <div className="dpb-linen rounded-lg p-3 space-y-1">
                  <p className="dpb-ink text-[11px] font-bold flex items-center gap-1.5">
                    <ShieldAlert size={13} aria-hidden="true" />
                    <span>{copy.honestyLabel}</span>
                  </p>
                  <p className="dpb-muted text-[11px] leading-relaxed">
                    {pickDomainText(metric.honestyNote, locale)}
                  </p>
                </div>
              </div>

              <div className="border-t dpb-divider pt-3 space-y-1.5">
                <p className="dpb-subtle text-[11px] font-bold flex items-center gap-1.5">
                  <FileCode2 size={12} aria-hidden="true" />
                  <span>{copy.evidenceLabel}</span>
                </p>
                <ul className="space-y-1">
                  {metric.evidencePaths.map((repoPath) => (
                    <li key={repoPath}>
                      <code className="block truncate rounded bg-panel/70 px-2 py-0.5 text-[11px] dpb-muted">
                        {repoPath}
                      </code>
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
