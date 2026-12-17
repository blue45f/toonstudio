import { useState, type ReactElement } from "react";

import { SectionContainer } from "@/shared/components/layout";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  estimateEpisodeCost,
  FREE_ENTRY_DISPLAY,
  TRUST_POLICY_ITEMS,
} from "./episode-cost-model";

const CUT_CHOICES = [20, 40, 60, 100] as const;

/**
 * 신뢰 규정, 회차 단가 모델, 무료 진입을 요금 페이지에 함께 공개한다.
 * 지금은 정식 서비스 전, 상업화 이전의 베타·시범 서비스 기간이라 실결제가 없다.
 * 규정은 정식 서비스 기준으로 확정된 내용이고, 회차 단가는 실측 전 모델값이다.
 */
export function TrustAndEpisodeCostSection(): ReactElement {
  const bt = useBilingual("TrustAndEpisodeCostSection");
  const [cutCount, setCutCount] = useState<number>(40);
  const estimate = estimateEpisodeCost({ cutCount });

  return (
    <SectionContainer
      id="trust-and-episode-cost"
      title={bt("신뢰 규정과 회차 단가", "Trust rules and per-episode cost")}
      description={bt(
        "지금은 정식 서비스 전, 상업화 이전의 베타·시범 서비스 기간이에요. 실결제는 없고, 아래 규정은 정식 서비스 기준으로 확정한 내용이에요. 회차 단가는 실제 생성 실측이 쌓이기 전이라 단가 기준 모델값으로 보여줘요.",
        "ToonStudio is in a beta pilot period before official launch and commercialization, with no real payments. The rules below are confirmed for the official service. Per-episode cost is a model value until real measurements accumulate.",
      )}
      spacing="compact"
      className="mx-auto max-w-4xl"
    >
      <div className="grid gap-6">
        <section aria-label={bt("무료 진입", "Free entry")} className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
          <h3 className="text-base font-bold text-fg [word-break:keep-all]">
            {bt("카드 등록 없이 시작해요", "Start without a card")}
          </h3>
          <ul className="mt-3 grid gap-2 text-sm leading-6 text-fg-2 sm:grid-cols-2">
            <li className="[word-break:keep-all]">
              {bt(
                `기획 단계(구조·장면·대사 초안)는 ${FREE_ENTRY_DISPLAY.planningStageCredits}크레딧으로 시작해요.`,
                `Planning (structure, scenes, dialogue drafts) starts at ${FREE_ENTRY_DISPLAY.planningStageCredits} credits.`,
              )}
            </li>
            <li className="[word-break:keep-all]">
              {bt(
                `생성 단계는 무료 크레딧 월 ${FREE_ENTRY_DISPLAY.monthlyIncludedCredits.toLocaleString("ko-KR")} 크레딧, 하루 ${FREE_ENTRY_DISPLAY.dailyCreditLimit.toLocaleString("ko-KR")} 크레딧 한도 안에서 써요.`,
                `Generation uses free credits up to ${FREE_ENTRY_DISPLAY.monthlyIncludedCredits.toLocaleString("en-US")} credits a month and ${FREE_ENTRY_DISPLAY.dailyCreditLimit.toLocaleString("en-US")} credits a day.`,
              )}
            </li>
            <li className="[word-break:keep-all]">
              {bt(
                `연속 대량 생성을 막기 위해 무료 생성 사이 ${FREE_ENTRY_DISPLAY.generationCooldownSeconds}초 간격을 둬요.`,
                `Free generations are spaced ${FREE_ENTRY_DISPLAY.generationCooldownSeconds} seconds apart to prevent bulk abuse.`,
              )}
            </li>
            <li className="[word-break:keep-all]">
              {bt(
                "아직 결제를 받지 않아요. 과금은 사업계획서 요금으로 2027년 6월부터 시작할 예정이에요.",
                "We don't take payments yet. Billing per the business-plan tiers is planned from June 2027.",
              )}
            </li>
          </ul>
          <Link
            href="/create"
            className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:opacity-90"
          >
            {bt("무료로 시작하기", "Start free")}
          </Link>
        </section>

        <section aria-label={bt("회차 단가 모델", "Per-episode cost model")} className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-fg [word-break:keep-all]">
              {bt("회차 단가 (실측 전 모델값)", "Per-episode cost (model value, before measurement)")}
            </h3>
            <span className="rounded-full bg-raised px-2.5 py-1 text-xs font-semibold text-fg-2">
              {bt("실측 전", "Not yet measured")}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={bt("컷 수 고르기", "Choose cut count")}>
            {CUT_CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                aria-pressed={cutCount === choice}
                onClick={() => setCutCount(choice)}
                className={
                  cutCount === choice
                    ? "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-accent px-3 text-sm font-semibold text-on-accent"
                    : "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-raised px-3 text-sm font-semibold text-fg-2 hover:text-fg"
                }
              >
                {bt(`${choice}컷`, `${choice} cuts`)}
              </button>
            ))}
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl bg-card px-2 py-3">
              <dt className="text-xs font-semibold text-fg-3">{bt("컷당", "Per cut")}</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-fg">
                {estimate.creditsPerCut.toLocaleString("ko-KR")} {bt("크레딧", "credits")}
              </dd>
            </div>
            <div className="rounded-xl bg-card px-2 py-3">
              <dt className="text-xs font-semibold text-fg-3">{bt("회차당", "Per episode")}</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-fg">
                {estimate.episodeCredits.toLocaleString("ko-KR")} {bt("크레딧", "credits")}
              </dd>
            </div>
            <div className="rounded-xl bg-card px-2 py-3">
              <dt className="text-xs font-semibold text-fg-3">{bt("환산 금액", "Converted")}</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-fg">
                ₩{estimate.episodeKrw.toLocaleString("ko-KR")}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {bt(
              `콘티 ${estimate.storyboardCredits} 크레딧 + 컷당 이미지 생성 기준값으로 계산했어요. 실제 정산 표본이 쌓이면 실측 중앙값으로 바꿔 공개해요.`,
              `Calculated from storyboard ${estimate.storyboardCredits} credits plus the per-cut image generation base. Once real settlement samples accumulate, this switches to measured medians.`,
            )}
          </p>
        </section>

        <section aria-label={bt("신뢰 규정", "Trust rules")}>
          <h3 className="text-base font-bold text-fg [word-break:keep-all]">
            {bt("신뢰 규정", "Trust rules")}
          </h3>
          <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {TRUST_POLICY_ITEMS.map((item) => (
              <li key={item.id} className="rounded-2xl border border-line bg-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-fg [word-break:keep-all]">{bt(item.titleKo, item.titleEn)}</p>
                  <span
                    className={
                      item.status === "confirmed"
                        ? "rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent"
                        : "rounded-full bg-raised px-2.5 py-1 text-xs font-semibold text-warn"
                    }
                  >
                    {item.status === "confirmed" ? bt("확정", "Confirmed") : bt("확정 필요", "To decide")}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">{bt(item.bodyKo, item.bodyEn)}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {bt("자세한 조항은 ", "Full clauses are in the ")}
            <Link href="/terms" className="inline-flex min-h-11 items-center font-bold text-accent hover:underline">
              {bt("이용약관", "Terms")}
            </Link>
            {bt("과 ", " and ")}
            <Link href="/privacy" className="inline-flex min-h-11 items-center font-bold text-accent hover:underline">
              {bt("개인정보처리방침", "Privacy Policy")}
            </Link>
            {bt("에서 확인해요.", ".")}
          </p>
        </section>
      </div>
    </SectionContainer>
  );
}
