import { Route, Scale } from "lucide-react";

import { EngineeringDiagramFrame } from "./EngineeringDiagramFrame";
import { GuideDiagramLegend, GuideDiagramPanel } from "./EngineeringGuideBlocks";
import { EngineeringFold } from "./EngineeringFold";
import { ARCHITECTURE_GUIDE_OVERVIEW, ARCHITECTURE_GUIDE_REVIEWED_AT } from "./engineering-architecture-guide-overview";
import type { LocalizedText } from "./engineering-story-content";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringArchitectureOverview", ko, en);

const text = (value: LocalizedText): string => bi(value.ko, value.en);

/** 본문 맨 앞: 전체 지도 한 장. 원칙과 읽는 법은 접어 두고, 소개 글과 숫자는 그림 귀퉁이 단추로 보낸다. */
export function EngineeringArchitectureOverview({
  sectionCount,
  diagramCount,
  atlasCount,
}: {
  readonly sectionCount: number;
  readonly diagramCount: number;
  readonly atlasCount: number;
}) {
  useBilingualI18nRevision();
  const overview = ARCHITECTURE_GUIDE_OVERVIEW;
  return (
    <section id="architecture-overview" aria-labelledby="architecture-overview-title" className="mt-6 grid scroll-mt-32 gap-3">
      <h2 id="architecture-overview-title" className="sr-only">{bi("먼저 볼 지도 한 장", "Start with this single map")}</h2>
      <PageExtra>
        <div className="grid gap-2 text-sm leading-7 text-fg-2">
          <p>
            {formatI18nTemplate(
              String(bi(
                "사용자 기기에서 시작해 Cloudflare, 서버와 데이터까지 물건마다 주인이 정해져 있습니다. 아래 {value0}개 구간은 이 지도를 한 칸씩 확대해 보는 설명입니다.",
                "From the user's device through Cloudflare to the server and its data, every kind of data has one owner. The {value0} sections below zoom into this map one part at a time.",
              )),
              { value0: sectionCount },
            )}
          </p>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold text-fg-3">
            <span>{formatI18nTemplate(String(bi("구간 {value0}개", "{value0} sections")), { value0: sectionCount })}</span>
            <span>{formatI18nTemplate(String(bi("도식 {value0}장", "{value0} diagrams")), { value0: diagramCount + 1 })}</span>
            <span>{formatI18nTemplate(String(bi("연결한 도감 카드 {value0}장", "{value0} linked atlas cards")), { value0: atlasCount })}</span>
            <span>{formatI18nTemplate(String(bi("코드 대조 {value0}", "Checked against code {value0}")), { value0: ARCHITECTURE_GUIDE_REVIEWED_AT })}</span>
          </p>
        </div>
      </PageExtra>

      <GuideDiagramPanel>
        <EngineeringDiagramFrame diagram={overview.diagram} brief />
      </GuideDiagramPanel>
      <EngineeringFold titleId="architecture-principles-title" title={bi("이 구조의 원칙", "Principles behind the structure")} badge={overview.principles.length} icon={Scale}>
        <ol className="grid gap-5 sm:grid-cols-2">
          {overview.principles.map((principle, index) => (
            <li key={principle.title.ko} className="flex gap-3">
              <span aria-hidden="true" className="font-display text-base font-bold leading-6 tabular-nums text-accent">{index + 1}</span>
              <div className="min-w-0">
                <p className="text-balance break-keep text-base font-bold leading-6 text-fg">{text(principle.title)}</p>
                <p className="mt-1.5 text-sm leading-7 text-fg-2">{text(principle.body)}</p>
              </div>
            </li>
          ))}
        </ol>
      </EngineeringFold>

      <EngineeringFold titleId="architecture-reading-title" title={bi("읽는 법", "How to read")} icon={Route} bodyClassName="grid gap-5">
        <GuideDiagramLegend />
        <ol className="grid gap-2 text-sm leading-7 text-fg-2">
          {overview.howToRead.map((line, index) => (
            <li key={line.ko} className="flex gap-3">
              <span aria-hidden="true" className="font-display font-bold tabular-nums text-accent">{index + 1}</span>
              <span>{text(line)}</span>
            </li>
          ))}
        </ol>
      </EngineeringFold>
    </section>
  );
}
