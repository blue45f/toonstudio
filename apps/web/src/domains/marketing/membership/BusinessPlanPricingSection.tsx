import type { ReactElement } from "react";

import Link from "@/shared/navigation/router-link";
import { SectionContainer } from "@/shared/components/layout";
import { defineBilingualText, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

import { BUSINESS_PLAN_PRICING_TIERS } from "./business-plan-pricing";


const COPY = {
  title: defineBilingualText("pricingPage", "businessPlanTitle", "정식 요금 (2027년 6월 예정)", "Regular pricing (planned from June 2027)"),
  description: defineBilingualText(
    "pricingPage",
    "businessPlanDescription",
    "베타 기간에는 위 등급을 무료로 써요. 베타 등급과 아래 정식 요금제는 별도 체계예요. 정식 요금은 사업계획서 기준으로, 과금은 2027년 6월부터 시작할 예정이에요. 아직 결제를 받지 않아요.",
    "During the beta, the tiers above are free. Beta tiers and the regular plans below are separate systems. Regular pricing follows the business plan, with billing planned from June 2027. We don't take payments yet.",
  ),
  tableLabel: defineBilingualText("pricingPage", "businessPlanTableLabel", "사업계획서 기준 정식 요금 표", "Regular pricing table per business plan"),
  plan: defineBilingualText("pricingPage", "businessPlanPlan", "요금제", "Plan"),
  monthly: defineBilingualText("pricingPage", "businessPlanMonthly", "월 요금 (부가세 별도)", "Monthly (excl. VAT)"),
  credits: defineBilingualText("pricingPage", "businessPlanCredits", "월 포함 크레딧", "Monthly credits included"),
  creditsTba: defineBilingualText("pricingPage", "businessPlanCreditsTba", "확정 후 고지", "To be announced"),
  year2: defineBilingualText("pricingPage", "businessPlanYear2", "2년차 개시", "Opens in year 2"),
  startBeta: defineBilingualText("pricingPage", "businessPlanStartBeta", "베타 무료로 시작", "Start free in beta"),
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
      <ul className="grid gap-2 sm:hidden" aria-label={t(COPY.tableLabel)}>
        {BUSINESS_PLAN_PRICING_TIERS.map((tier) => (
          <li key={tier.id} className="rounded-2xl border border-line bg-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-fg">
                {t(TIER_LABELS[tier.id])}
                {tier.id === "studio" ? (
                  <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-fg-2">{t(COPY.year2)}</span>
                ) : null}
              </span>
              <span className="font-semibold text-fg tabular-nums">
                {tier.monthlyKrw.toLocaleString("ko-KR")}{t(COPY.perMonth)}
              </span>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div>
                <dt className="text-fg-3">{t(COPY.seats)}</dt>
                <dd className="mt-0.5 font-semibold text-fg-2 tabular-nums">{tier.seats === null ? t(COPY.consult) : `${tier.seats}${t(COPY.seatUnit)}`}</dd>
              </div>
              <div>
                <dt className="text-fg-3">{t(COPY.storage)}</dt>
                <dd className="mt-0.5 font-semibold text-fg-2 tabular-nums">{tier.storageGb === null ? t(COPY.consult) : `${tier.storageGb}GB`}</dd>
              </div>
              <div>
                <dt className="text-fg-3">{t(COPY.credits)}</dt>
                <dd className="mt-0.5 font-semibold text-fg-2">{t(COPY.creditsTba)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘치는 요금 표를 키보드만으로 읽을 수 있어야 하므로 스크롤 영역에 포커스가 필요하다(WCAG 2.1.1). */}
      <div tabIndex={0} role="region" aria-label={t(COPY.tableLabel)} className="hidden overflow-x-auto rounded-2xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:block">
        <table className="w-full min-w-[36rem] border-collapse bg-panel text-sm">
          <caption className="sr-only">{t(COPY.tableLabel)}</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="px-4 py-3 text-left font-semibold text-fg-3">{t(COPY.plan)}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold text-fg-3">{t(COPY.monthly)}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold text-fg-3">{t(COPY.seats)}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold text-fg-3">{t(COPY.storage)}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold text-fg-3">{t(COPY.credits)}</th>
            </tr>
          </thead>
          <tbody>
            {BUSINESS_PLAN_PRICING_TIERS.map((tier) => (
              <tr key={tier.id} className="border-b border-line/60 last:border-0">
                <th scope="row" className="px-4 py-3 text-left font-bold text-fg [word-break:keep-all]">
                  {t(TIER_LABELS[tier.id])}
                  {tier.id === "studio" ? (
                    <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-fg-2">{t(COPY.year2)}</span>
                  ) : null}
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
                <td className="px-4 py-3 text-right text-fg-2">{t(COPY.creditsTba)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">{t(COPY.note)}</p>
      <Link
        href="/create"
        className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-line px-4 text-sm font-semibold text-fg hover:bg-raised"
      >
        {t(COPY.startBeta)}
      </Link>
    </SectionContainer>
  );
}
