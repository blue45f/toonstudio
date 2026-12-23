import { FileCode2 } from "lucide-react";
import type { ReactElement } from "react";

import {
  pickDomainText,
  type DomainBenchmarkDataset,
  type DomainBenchmarkLocale,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";
import { DomainPeerScoreTable } from "./DomainPeerScoreTable";
import { EXTENDED_ENGINE_METRICS } from "./extended-engine-metrics-data";
import { ExtendedEngineMetricsSection } from "./ExtendedEngineMetricsSection";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";

export interface DomainPeerDetailsProps {
  readonly dataset: DomainBenchmarkDataset;
  readonly locale: DomainBenchmarkLocale;
  readonly selectedServices: readonly DomainServiceProfile[];
}

function Count({ value }: { readonly value: number }) {
  return <span className="text-sm font-bold tabular-nums text-fg-2">{value}</span>;
}

function EvidencePaths({ paths, locale }: { readonly paths: readonly string[]; readonly locale: DomainBenchmarkLocale }) {
  return (
    <details className="text-sm text-fg-2">
      <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold">
        <FileCode2 size={16} aria-hidden="true" />
        <span>{locale === "en" ? `Code ${paths.length}` : `근거 코드 ${paths.length}`}</span>
      </summary>
      <ul className="grid gap-1 pb-2">
        {paths.map((path) => <li key={path} className="break-all font-mono text-xs">{path}</li>)}
      </ul>
    </details>
  );
}

/** 점수표, 툰스튜디오 위치, 배운 점, 엔진 기준. 모두 닫힌 채로 시작한다. */
export function DomainPeerDetails({ dataset, locale, selectedServices }: DomainPeerDetailsProps): ReactElement {
  const ko = locale === "ko";
  const prefix = dataset.testIdPrefix;
  const maturities = [
    { id: "current", label: ko ? "현재 구현 (Current)" : "Current", dot: "bg-good" },
    { id: "target", label: ko ? "향후 목표 (Target)" : "Target", dot: "border-2 border-warn" },
  ] as const;

  return (
    <div className="grid gap-2">
      <SiteDisclosure title={ko ? "점수표" : "Score table"} badge={<Count value={dataset.axes.length} />}>
        <DomainPeerScoreTable locale={locale} axes={dataset.axes} selectedServices={selectedServices} />
      </SiteDisclosure>

      <SiteDisclosure title={ko ? "툰스튜디오는" : "Where ToonStudio stands"} badge={<Count value={dataset.selfPositionPoints.length} />}>
        <div data-testid={`${prefix}-self-position-section`} className="grid gap-6">
          {dataset.figures ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {dataset.figures.map((figure) => (
                <figure key={figure.src} className="grid gap-2">
                  <img src={figure.src} alt={pickDomainText(figure.alt, locale)} loading="lazy" decoding="async" className="aspect-video w-full rounded-lg object-cover" />
                  <figcaption className="text-sm font-semibold text-fg-2">{pickDomainText(figure.caption, locale)}</figcaption>
                </figure>
              ))}
            </div>
          ) : null}
          <p className="max-w-3xl text-sm leading-6 text-fg-2">{pickDomainText(dataset.selfPositionIntro, locale)}</p>
          <div className="grid gap-6 md:grid-cols-2">
            {maturities.map((maturity) => (
              <div key={maturity.id} className="grid content-start gap-3">
                <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
                  <span aria-hidden="true" className={`size-3 shrink-0 rounded-full ${maturity.dot}`} />
                  {maturity.label}
                </h3>
                <ul className="grid gap-3">
                  {dataset.selfPositionPoints.filter((point) => point.maturity === maturity.id).map((point) => (
                    <li key={point.id} className="text-sm leading-6 text-fg-2">
                      <strong className={point.detail ? "block font-bold text-fg" : "font-normal"}>{pickDomainText(point.title, locale)}</strong>
                      {point.detail ? pickDomainText(point.detail, locale) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {dataset.positionNote ? (
            <div data-testid={`${prefix}-position-note`} className="grid gap-1 text-sm leading-6 text-fg-2">
              <h3 className="font-bold text-fg">{pickDomainText(dataset.positionNote.title, locale)}</h3>
              <p>{pickDomainText(dataset.positionNote.body, locale)}</p>
              <EvidencePaths paths={dataset.positionNote.evidencePaths} locale={locale} />
            </div>
          ) : null}
        </div>
      </SiteDisclosure>

      <SiteDisclosure title={ko ? "배운 점" : "What we learned"} badge={<Count value={dataset.insights.length} />}>
        <div data-testid={`${prefix}-internalization-insights`} className="grid gap-x-8 gap-y-6 md:grid-cols-2">
          {dataset.insights.map((insight) => (
            <article key={insight.id} data-testid={`${prefix}-insight-${insight.id}`} className="grid content-start gap-1.5 text-sm leading-6 text-fg-2">
              <p className="font-semibold">{insight.sourceService}</p>
              <h3 className="text-base font-bold text-fg">{pickDomainText(insight.title, locale)}</h3>
              <p>{pickDomainText(insight.takeaway, locale)}</p>
              {insight.progress?.map((text) => <p key={text.en}>{pickDomainText(text, locale)}</p>)}
              <EvidencePaths paths={insight.evidencePaths} locale={locale} />
            </article>
          ))}
        </div>
      </SiteDisclosure>

      <SiteDisclosure title={ko ? "엔진 기준" : "Engine numbers"} badge={<Count value={EXTENDED_ENGINE_METRICS.length} />}>
        <ExtendedEngineMetricsSection locale={locale} />
      </SiteDisclosure>
    </div>
  );
}
