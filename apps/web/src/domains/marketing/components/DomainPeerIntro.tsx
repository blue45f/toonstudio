import type { ReactElement } from "react";

import {
  DOMAIN_BENCHMARK_SNAPSHOT_DATE,
  pickDomainText,
  type DomainBenchmarkDataset,
  type DomainBenchmarkLocale,
} from "./domain-peer-benchmark-types";
import { PeerBenchmarkVisualBriefHud } from "./PeerBenchmarkVisualBriefHud";

import { PageExtra } from "@/shared/components/scene/PageExtras";

export interface DomainPeerIntroProps {
  readonly dataset: DomainBenchmarkDataset;
  readonly locale: DomainBenchmarkLocale;
  readonly selectedCount: number;
}

/** 소개 글, 숫자, 듣기, 점수 기준. 그림 귀퉁이 단추 안에 들어간다. */
export function DomainPeerIntro({ dataset, locale, selectedCount }: DomainPeerIntroProps): ReactElement {
  const ko = locale === "ko";
  const prefix = dataset.testIdPrefix;
  const facts = [
    { label: ko ? "서비스" : "Services", value: dataset.services.length },
    { label: ko ? "항목" : "Criteria", value: dataset.axes.length },
    { label: ko ? "추천 비교" : "Suggested sets", value: dataset.presets.length },
    { label: ko ? "기준일" : "As of", value: DOMAIN_BENCHMARK_SNAPSHOT_DATE },
  ];
  const current = dataset.selfPositionPoints.filter((point) => point.maturity === "current").length;
  return (
    <PageExtra>
      <div className="grid gap-4 text-sm leading-6 text-fg-2">
        <div className="grid gap-1">
          <p className="text-base font-bold text-fg">{pickDomainText(dataset.title, locale)}</p>
          <p>{pickDomainText(dataset.subtitle, locale)}</p>
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-sm text-fg-2">{fact.label}</dt>
              <dd className="text-lg font-bold tabular-nums text-fg">{fact.value}</dd>
            </div>
          ))}
        </dl>
        <PeerBenchmarkVisualBriefHud
          locale={locale}
          testId={`${prefix}-visual-brief-hud`}
          buttonTestId={`${prefix}-visual-brief-btn`}
          title={ko ? `비교 중인 서비스 ${selectedCount}개` : `Comparing ${selectedCount} services`}
          segments={[
            { id: "selected", label: ko ? "비교 중" : "Comparing", count: selectedCount, tone: "accent" },
            { id: "current", label: ko ? "현재 구현" : "Current", count: current, tone: "good" },
            { id: "target", label: ko ? "향후 목표" : "Target", count: dataset.selfPositionPoints.length - current, tone: "warn" },
            { id: "insights", label: ko ? "배운 점" : "Lessons", count: dataset.insights.length, tone: "muted" },
          ]}
        />
        <div data-testid={`${prefix}-honesty-banner`} className="grid gap-1">
          <p className="font-bold text-fg">{pickDomainText(dataset.honestyBannerTitle, locale)}</p>
          <p>{pickDomainText(dataset.honestyBannerBody, locale)}</p>
          <p>{pickDomainText(dataset.snapshotNote, locale)}</p>
        </div>
      </div>
    </PageExtra>
  );
}
