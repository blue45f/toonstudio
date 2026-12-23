/**
 * 확장 엔진 및 인프라 6대 기술 지표 섹션.
 *
 * - 레이어/타일 캐시, 후처리 필터 연산, Yjs CRDT+OPFS 동기화, 7대 포맷 호환,
 *   GPU VRAM(1,819개 정적 3D 에셋 기준 KTX2 전환), 셰이더/draw call 예산을
 *   `실측(Measured)` · `아키텍처 검증(Contract)` · `목표(Target)`로 분리해 투명하게 공개한다.
 */

import { useState, type ReactElement } from "react";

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

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { cn } from "@/shared/lib/utils";

export interface ExtendedEngineMetricsSectionProps {
  readonly locale: DomainBenchmarkLocale;
  readonly metrics?: readonly ExtendedEngineMetricItem[];
}

type StatusFilter = "all" | ExtendedMetricStatus;

const COPY = {
  ko: {
    title: "엔진 기준",
    subtitle: "긴 원고, 큰 3D, 오프라인 작업에서 차이가 나는 여섯 가지를 확인 수준별로 나눴습니다.",
    filter: "확인 수준",
    all: "전체",
    honesty: "어디까지 쟀나",
    evidence: (count: number) => `근거 코드 ${count}`,
    count: (shown: number, total: number) => (shown === total ? `${total}개` : `${total}개 중 ${shown}개`),
  },
  en: {
    title: "Engine numbers",
    subtitle: "Six things that matter for long episodes, heavy 3D and offline work, split by how far they are verified.",
    filter: "Verification",
    all: "All",
    honesty: "What was measured",
    evidence: (count: number) => `Code ${count}`,
    count: (shown: number, total: number) => (shown === total ? `${total}` : `${shown} of ${total}`),
  },
} as const;

const STATUSES: readonly ExtendedMetricStatus[] = ["measured", "contract", "target"];

export function ExtendedEngineMetricsSection({ locale, metrics = EXTENDED_ENGINE_METRICS }: ExtendedEngineMetricsSectionProps): ReactElement {
  const copy = COPY[locale];
  const [filter, setFilter] = useState<StatusFilter>("all");
  const visible = metrics.filter((item) => filter === "all" || item.status === filter || item.secondaryStatus === filter);
  const nameOf = (status: StatusFilter): string => status === "all" ? copy.all : pickDomainText(EXTENDED_METRIC_STATUS_META[status].label, locale);

  return (
    <section aria-label={copy.title} data-testid="extended-engine-metrics-section" className="grid gap-5">
      <p className="max-w-3xl text-sm leading-6 text-fg-2">{copy.subtitle}</p>
      <div className="flex flex-wrap items-center gap-3">
        <MoreMenu
          label={copy.filter}
          text={nameOf(filter)}
          items={(["all", ...STATUSES] as const).map((id) => ({ id, label: nameOf(id), active: id === filter, onSelect: () => setFilter(id) }))}
        />
        <p data-testid="engine-metric-count" role="status" className="text-sm tabular-nums text-fg-2">{copy.count(visible.length, metrics.length)}</p>
      </div>
      <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
        {visible.map((metric) => (
          <article key={metric.id} data-testid={`engine-metric-card-${metric.id}`} className="grid content-start gap-2 text-sm leading-6 text-fg-2">
            <h3 className="text-base font-bold text-fg">{pickDomainText(metric.title, locale)}</h3>
            <p data-testid={`engine-metric-status-${metric.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {[metric.status, ...(metric.secondaryStatus ? [metric.secondaryStatus] : [])].map((status) => (
                <span key={status} className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className={cn("size-3 rounded-full", EXTENDED_METRIC_STATUS_META[status].dotClass)} />
                  {nameOf(status)}
                </span>
              ))}
              <span>{pickDomainText(metric.category, locale)}</span>
            </p>
            <p className="font-bold tabular-nums text-fg">{pickDomainText(metric.headlineMetric, locale)}</p>
            <p>{pickDomainText(metric.detail, locale)}</p>
            <p><strong className="text-fg">{copy.honesty}</strong> {pickDomainText(metric.honestyNote, locale)}</p>
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{copy.evidence(metric.evidencePaths.length)}</summary>
              <ul className="grid gap-1 pb-2">
                {metric.evidencePaths.map((path) => <li key={path} className="break-all font-mono text-xs">{path}</li>)}
              </ul>
            </details>
          </article>
        ))}
      </div>
    </section>
  );
}
