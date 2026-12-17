import type { ReactElement } from "react";

import { SectionContainer } from "@/shared/components/layout";
import { defineBilingualText, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

import { BUSINESS_PLAN_PRICING_TIERS } from "./business-plan-pricing";


const COPY = {
  title: defineBilingualText("pricingPage", "businessPlanTitle", "정식 요금 (사업계획서 기준)", "Regular pricing (per business plan)"),
  description: defineBilingualText(
    "pricingPage",
    "businessPlanDescription",
    "베타 기간에는 위 등급을 무료로 써요. 정식 요금은 아래 사업계획서 기준으로, 과금은 2027년 6월부터 시작할 예정이에요. 아직 결제를 받지 않아요.",
    "During the beta, the tiers above are free. Regular pricing follows the business plan below, with billing planned from June 2027. We don't take payments yet.",
  ),
  tableLabel: defineBilingualText("pricingPage", "businessPlanTableLabel", "사업계획서 기준 정식 요금 표", "Regular pricing table per business plan"),
  plan: defineBilingualText("pricingPage", "businessPlanPlan", "요금제", "Plan"),
  monthly: defineBilingualText("pricingPage", "businessPlanMonthly", "월 요금", "Monthly"),
  seats: defineBilingualText("pricingPage", "businessPlanSeats", "좌석", "Seats"),
  storage: defineBilingualText("pricingPage", "businessPlanStorage", "저장공간", "Storage"),
  personal: defineBilingualText("pricingPage", "businessPlanPersonal", "개인", "Personal"),
  team5: defineBilingualText("pricingPage", "businessPlanTeam5", "팀 5석", "Team, 5 seats"),
  team15: defineBilingualText("pricingPage", "businessPlanTeam15", "팀 15석", "Team, 15 seats"),
  studio: defineBilingualText("pricingPage", "businessPlanStudio", "제작사", "Studio"),
  perMonth: defineBilingualText("pricingPage", "businessPlanPerMonth", "원/월", "KRW/mo"),
  seatUnit: defineBilingualText("pricingPage", "businessPlanSeatUnit", "석", " seats"),
  consult: defineBilingualText("pricingPage", "businessPlanConsult", "별도 협의", "By agreement"),
  note: defineBilingualText(
    "pricingPage",
    "businessPlanNote",
    "모든 요금은 부가세 별도예요. 제작사 요금제는 2년차에 열고, 저장공간과 좌석은 별도로 협의해요.",
    "All prices exclude VAT. The studio plan opens in year 2; its storage and seats are agreed separately.",
  ),
} as const;

const TIER_LABELS = {
  personal: COPY.personal,
  "team-5": COPY.team5,
  "team-15": COPY.team15,
  studio: COPY.studio,
} as const;

export function BusinessPlanPricingSection(): ReactElement {
  useBilingualI18nRevision();
  const t = useT();

  return (
    <SectionContainer
      id="business-plan-pricing"
      title={t(COPY.title)}
      description={t(COPY.description)}
      spacing="compact"
      className="mx-auto max-w-4xl"
    >
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘치는 요금 표를 키보드만으로 읽을 수 있어야 하므로 스크롤 영역에 포커스가 필요하다(WCAG 2.1.1). */}
      <div tabIndex={0} role="region" aria-label={t(COPY.tableLabel)} className="overflow-x-auto rounded-2xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <table className="w-full min-w-[30rem] border-collapse bg-panel text-sm">
          <caption className="sr-only">{t(COPY.tableLabel)}</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="px-4 py-3 text-left font-semibold text-fg-3">{t(COPY.plan)}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold text-fg-3">{t(COPY.monthly)}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold text-fg-3">{t(COPY.seats)}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold text-fg-3">{t(COPY.storage)}</th>
            </tr>
          </thead>
          <tbody>
            {BUSINESS_PLAN_PRICING_TIERS.map((tier) => (
              <tr key={tier.id} className="border-b border-line/60 last:border-0">
                <th scope="row" className="px-4 py-3 text-left font-bold text-fg [word-break:keep-all]">
                  {t(TIER_LABELS[tier.id])}
                </th>
                <td className="px-4 py-3 text-right font-semibold text-fg tabular-nums">
                  {tier.monthlyKrw.toLocaleString("ko-KR")}
                  {t(COPY.perMonth)}
                </td>
                <td className="px-4 py-3 text-right text-fg-2 tabular-nums">
                  {tier.seats === null ? t(COPY.consult) : `${tier.seats}${t(COPY.seatUnit)}`}
                </td>
                <td className="px-4 py-3 text-right text-fg-2 tabular-nums">
                  {tier.storageGb === null ? t(COPY.consult) : `${tier.storageGb}GB`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">{t(COPY.note)}</p>
    </SectionContainer>
  );
}
