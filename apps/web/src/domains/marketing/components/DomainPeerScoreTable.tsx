import { Award } from "lucide-react";
import type { ReactElement } from "react";

import {
  DOMAIN_SCORE_META,
  DOMAIN_SLOT_STYLES,
  computeDomainAxisLeaders,
  computeDomainServiceAverage,
  pickDomainText,
  type DomainBenchmarkAxis,
  type DomainBenchmarkLocale,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";

import { cn } from "@/shared/lib/utils";

export interface DomainPeerScoreTableProps {
  readonly locale: DomainBenchmarkLocale;
  readonly axes: readonly DomainBenchmarkAxis[];
  readonly selectedServices: readonly DomainServiceProfile[];
}

const COPY = {
  ko: {
    region: "점수표 스크롤 영역",
    axis: "항목 (0~5)",
    leader: "앞섬",
    average: "평균",
    averageHint: "기능 폭만 보는 참고값입니다. 전문 도구는 몇 항목에 집중합니다.",
    pairing: "함께 쓰기",
    scale: "0 미지원 · 1 제한적 · 2 기본/연동 · 3 실무 지원 · 4 전문 강점 · 5 업계 기준",
  },
  en: {
    region: "Scrollable score table",
    axis: "Criteria (0–5)",
    leader: "Leads",
    average: "Average",
    averageHint: "Shows breadth only. Specialist tools focus on a few criteria.",
    pairing: "Works well with",
    scale: "0 None · 1 Limited · 2 Basic · 3 Solid · 4 Strong · 5 Benchmark",
  },
} as const;

/** 고른 서비스의 항목별 점수표. */
export function DomainPeerScoreTable({ locale, axes, selectedServices }: DomainPeerScoreTableProps): ReactElement {
  const copy = COPY[locale];
  return (
    <div className="grid gap-3">
      <p className="text-sm text-fg-2">{copy.scale}</p>
      <div
        role="region"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장
        tabIndex={0}
        aria-label={copy.region}
        className="dpb-scroll-panel overflow-x-auto"
      >
        <table className="dpb-table w-full min-w-[38rem] border-collapse text-left text-sm">
          <thead>
            <tr>
              <th scope="col" className="w-40 p-3 font-bold text-fg">{copy.axis}</th>
              {selectedServices.map((service, index) => {
                const style = DOMAIN_SLOT_STYLES[index] ?? DOMAIN_SLOT_STYLES[0];
                return (
                  <th key={service.id} scope="col" className="p-3 font-bold text-fg">
                    <span style={{ color: style?.colorVar }} aria-hidden="true">{style?.marker} </span>
                    {service.shortName}
                    <span className="mt-0.5 block font-normal text-fg-2">{pickDomainText(service.roleBadge, locale)}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {axes.map((axis) => {
              const leaders = computeDomainAxisLeaders(selectedServices, axis.id);
              return (
                <tr key={axis.id}>
                  <th scope="row" className="p-3 font-semibold text-fg">
                    {pickDomainText(axis.label, locale)}
                    <span className="mt-0.5 block font-normal text-fg-2">{pickDomainText(axis.description, locale)}</span>
                  </th>
                  {selectedServices.map((service) => {
                    const score = service.scores[axis.id] ?? 0;
                    const leads = leaders.has(service.id);
                    const note = service.scoreNotes?.[axis.id];
                    return (
                      <td key={service.id} className={cn("p-3 tabular-nums text-fg", leads && "dpb-leader-cell")}>
                        <span className="font-bold">{score}/5</span>{" "}
                        <span className="text-fg-2">{pickDomainText(DOMAIN_SCORE_META[score], locale)}</span>
                        {leads ? (
                          <span className="mt-1 flex items-center gap-1 font-bold text-good">
                            <Award size={14} aria-hidden="true" />{copy.leader}
                          </span>
                        ) : null}
                        {note ? <span className="mt-1 block text-fg-2">{pickDomainText(note, locale)}</span> : null}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr>
              <th scope="row" className="p-3 font-bold text-fg">
                {copy.average}
                <span className="mt-0.5 block font-normal text-fg-2">{copy.averageHint}</span>
              </th>
              {selectedServices.map((service) => (
                <td key={service.id} className="p-3 font-bold tabular-nums text-fg">{computeDomainServiceAverage(service, axes).toFixed(1)} / 5.0</td>
              ))}
            </tr>
            <tr>
              <th scope="row" className="p-3 font-bold text-fg">{copy.pairing}</th>
              {selectedServices.map((service) => (
                <td key={service.id} className="p-3 leading-6 text-fg-2">{pickDomainText(service.bestPairing, locale)}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
