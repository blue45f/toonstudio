import { useMemo, useState, type ReactNode } from "react";
import { BadgeCheck, Check, ChevronDown, Minus } from "lucide-react";

import { MEMBERSHIP_ECONOMY_POLICY, MEMBERSHIP_PLAN_POLICIES } from "@toonstudio/core/membership-wallet";

import { CountUp, PulseCta, TiltCard } from "@/domains/marketing/PricingPolish";
import { CreditSubscriptionSynergyCard } from "@/domains/marketing/membership/CreditSubscriptionSynergyCard";
import { PricingWorkstyleMatcher } from "@/domains/marketing/PricingWorkstyleMatcher";
import {
  getDefaultInputForWorkstyle,
  matchMembershipPlanByWorkstyle,
  type PricingWorkstyleInput,
} from "@/domains/marketing/pricing-workstyle-matcher";
import { AppBreadcrumb } from "@/app/components/breadcrumb";
import { resolveBreadcrumbTrail } from "@/app/routes/route-breadcrumb";
import { LAYOUT_TOKENS } from "@/shared/components/layout/layout-tokens";
import { HeroBlock, PageShell, SectionContainer } from "@/shared/components/layout";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cx } from "@/shared/lib/cx";
import { defineBilingualText, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import Link from "@/shared/navigation/router-link";

const COPY = {
  eyebrow: defineBilingualText("pricingPage", "eyebrow", "요금제", "Pricing"),
  title: defineBilingualText("pricingPage", "title", "핵심 기능은 무료로 시작하세요", "Start free with the core features"),
  description: defineBilingualText(
    "pricingPage",
    "description",
    "ToonStudio의 핵심 창작 기능은 당분간 무료예요. 더 크게 만들고 싶을 때 등급을 올리세요.",
    "ToonStudio's core creative features stay free for now. Upgrade when you need more room to grow.",
  ),
  betaNotice: defineBilingualText(
    "pricingPage",
    "betaNotice",
    "지금은 베타 기간이라 결제가 꺼져 있어요. 모든 등급의 기능을 무료로 써 보세요. 정식 과금을 시작하기 전에 미리 알려 드릴게요.",
    "Billing is turned off during the beta. Try every tier free for now — we'll announce well before paid billing starts.",
  ),
  freePrice: defineBilingualText("pricingPage", "freePrice", "무료", "Free"),
  betaFreePrice: defineBilingualText("pricingPage", "betaFreePrice", "베타 기간 무료", "Free during beta"),
  officialPriceLater: defineBilingualText("pricingPage", "officialPriceLater", "정식 요금은 추후 안내", "Official pricing announced later"),
  storage: defineBilingualText("pricingPage", "storage", "저장공간", "Storage"),
  aiTokens: defineBilingualText("pricingPage", "aiTokens", "AI 월 토큰", "Monthly AI tokens"),
  credits: defineBilingualText("pricingPage", "credits", "월 크레딧", "Monthly credits"),
  collaborators: defineBilingualText("pricingPage", "collaborators", "협업 인원", "Collaborators"),
  marketSell: defineBilingualText("pricingPage", "marketSell", "마켓 판매", "Market selling"),
  hiResExport: defineBilingualText("pricingPage", "hiResExport", "고해상도 내보내기", "High-res export"),
  supported: defineBilingualText("pricingPage", "supported", "지원", "Included"),
  notSupported: defineBilingualText("pricingPage", "notSupported", "미지원", "Not included"),
  recommended: defineBilingualText("pricingPage", "recommended", "추천", "Recommended"),
  matchedFit: defineBilingualText("pricingPage", "matchedFit", "내 작업 맞춤", "Best fit"),
  compareTitle: defineBilingualText("pricingPage", "compareTitle", "전체 등급 비교", "Compare all tiers"),
  compareCaption: defineBilingualText(
    "pricingPage",
    "compareCaption",
    "Creator와 Team 등급은 특정 활동이나 역할에 맞춰 열려요. 자세한 한도는 멤버십 정책에서 확인하세요.",
    "Creator and Team tiers open up for specific activities and roles. See the membership policy for exact limits.",
  ),
  compareEyebrow: defineBilingualText("pricingPage", "compareEyebrow", "등급 비교", "Compare tiers"),
  faqTitle: defineBilingualText("pricingPage", "faqTitle", "자주 묻는 질문", "Frequently asked questions"),
  faqEyebrow: defineBilingualText("pricingPage", "faqEyebrow", "질문과 답변", "Questions and answers"),
  faqFreeQ: defineBilingualText("pricingPage", "faqFreeQ", "정말 무료인가요?", "Is it really free?"),
  faqFreeA: defineBilingualText(
    "pricingPage",
    "faqFreeA",
    "네. ToonStudio의 핵심 기능은 당분간 무료예요. Free 등급만으로도 작품 제작과 커뮤니티, 기본 AI 기능을 쓸 수 있어요.",
    "Yes. ToonStudio's core features stay free for now. The Free tier already covers creating, community, and basic AI features.",
  ),
  faqDonateQ: defineBilingualText("pricingPage", "faqDonateQ", "후원하면 등급이 올라가나요?", "Does donating raise my tier?"),
  faqDonateA: defineBilingualText(
    "pricingPage",
    "faqDonateA",
    "아니요. 후원은 완전히 선택 사항이에요. 후원 여부나 금액은 계정 등급이나 기능 제한 해제와 연결되지 않아요. 후원은 서버와 스토리지 같은 운영비를 돕는 1회성 응원이에요.",
    "No. Donations are entirely optional and never tied to account tiers or unlocked features. They are one-time contributions toward operating costs like servers and storage.",
  ),
  faqTierQ: defineBilingualText("pricingPage", "faqTierQ", "등급별 정확한 한도가 궁금해요.", "Where are the exact tier limits?"),
  faqTierA: defineBilingualText(
    "pricingPage",
    "faqTierA",
    "멤버십 정책 페이지에서 저장공간, 업로드, 협업, AI, 크레딧 한도와 활동 포인트 정책을 자세히 볼 수 있어요.",
    "See the membership policy page for exact storage, upload, collaboration, AI, and credit limits plus activity point policies.",
  ),
  faqPaidQ: defineBilingualText("pricingPage", "faqPaidQ", "유료 과금은 언제 시작되나요?", "When does paid billing start?"),
  faqPaidA: defineBilingualText(
    "pricingPage",
    "faqPaidA",
    "아직 정하지 않았어요. 정식 과금을 시작하기 전에 공지로 충분히 미리 알려 드릴게요. 그전까지는 모든 등급을 무료로 쓸 수 있어요.",
    "Not decided yet. We'll announce well in advance before paid billing begins — until then every tier is free to use.",
  ),
  membershipPolicyCta: defineBilingualText("pricingPage", "membershipPolicyCta", "멤버십 정책 자세히 보기", "See membership policy"),
  competitorCompareCta: defineBilingualText("pricingPage", "competitorCompareCta", "경쟁 도구 7종 기능·비용 비교", "Compare 7 creative tools"),
  supportCta: defineBilingualText("pricingPage", "supportCta", "ToonStudio 응원하기", "Support ToonStudio"),
  startCta: defineBilingualText("pricingPage", "startCta", "무료로 시작하기", "Start free"),
  // MEMBERSHIP_PLAN_POLICIES의 description은 한국어 고정이므로 페이지에서 bilingual로 덮는다.
  planDescriptionFree: defineBilingualText("pricingPage", "planDescriptionFree", "기본 창작과 커뮤니티 기능, 개인 작업에 맞는 시작 등급", "The starter tier for core creation, community, and personal projects"),
  planDescriptionCreator: defineBilingualText("pricingPage", "planDescriptionCreator", "작품을 꾸준히 만들고 공개하는 개인 창작자에게 맞는 등급", "The operating tier for creators who publish works regularly"),
  planDescriptionPro: defineBilingualText("pricingPage", "planDescriptionPro", "대용량 제작과 배포, 고급 협업이 필요한 전문 창작자 등급", "The professional tier for high-volume production and advanced collaboration"),
  planDescriptionTeam: defineBilingualText("pricingPage", "planDescriptionTeam", "스튜디오나 팀 단위로 여럿이 오래 제작할 때 쓰는 최상위 등급", "The top tier for studio-scale, long-term team production"),
} as const;

const GB = 1_000_000_000;

function formatStorage(bytes: number): string {
  return bytes >= GB ? `${Math.round(bytes / GB)}GB` : `${Math.round(bytes / 1_000_000)}MB`;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("ko-KR").format(value);
}

const PLAN_ORDER = ["free", "creator", "pro", "team"] as const;

/** MEMBERSHIP_PLAN_POLICIES.description은 한국어 고정이므로 페이지에서 bilingual로 덮는다. */
const PLAN_DESCRIPTIONS = {
  free: "planDescriptionFree",
  creator: "planDescriptionCreator",
  pro: "planDescriptionPro",
  team: "planDescriptionTeam",
} as const;

/** 플랜 카드 토큰 — LAYOUT_TOKENS.card.default(rounded-2xl border border-line bg-panel p-5). */
const PLAN_CARD_BASE = cx(LAYOUT_TOKENS.card.default, "flex flex-col");
const PLAN_CARD_PRO = cx("flex flex-col rounded-2xl border border-accent/60 bg-panel p-5");

function planDescription(t: ReturnType<typeof useT>, id: keyof typeof PLAN_DESCRIPTIONS): string {
  return t(COPY[PLAN_DESCRIPTIONS[id]]);
}

interface PlanFeature {
  label: string;
  value: ReactNode;
  included: boolean;
}

function planFeatures(
  t: ReturnType<typeof useT>,
  plan: (typeof MEMBERSHIP_PLAN_POLICIES)[keyof typeof MEMBERSHIP_PLAN_POLICIES],
): PlanFeature[] {
  const entitlements = plan.entitlements;
  const storageBytes = Number(entitlements["storage.bytes"]);
  const aiTokens = Number(entitlements["ai.monthlyTokens"]);
  const credits = Number(entitlements["credit.monthlyIncluded"]);
  const collaborators = Number(entitlements["collaboration.members"]);
  const marketSell = Boolean(entitlements["market.sell"]);
  const hiResExport = Boolean(entitlements["export.highResolution"]);
  return [
    {
      label: t(COPY.storage),
      included: true,
      value: <CountUp value={storageBytes} format={(n) => formatStorage(Math.round(n))} />,
    },
    {
      label: t(COPY.aiTokens),
      included: true,
      value: <CountUp value={aiTokens} format={(n) => formatCount(Math.round(n))} />,
    },
    {
      label: t(COPY.credits),
      included: true,
      value: <CountUp value={credits} format={(n) => formatCount(Math.round(n))} />,
    },
    {
      label: t(COPY.collaborators),
      included: true,
      value: <CountUp value={collaborators} format={(n) => formatCount(Math.round(n))} />,
    },
    { label: t(COPY.marketSell), included: marketSell, value: t(marketSell ? COPY.supported : COPY.notSupported) },
    { label: t(COPY.hiResExport), included: hiResExport, value: t(hiResExport ? COPY.supported : COPY.notSupported) },
  ];
}

function PlanCardCta({ planId }: { planId: (typeof PLAN_ORDER)[number] }) {
  const t = useT();
  // 결제 CTA는 두지 않는다 — Free만 주 행동으로 강조하고, 나머지 등급은 개설 조건을 안내하는
  // 차분한 보조 링크만 둔다 (Creator·Team은 특정 활동·역할로 열리는 등급).
  if (planId === "free") {
    return (
      <PulseCta href="/studio/new" className="mt-6 w-full">
        {t(COPY.startCta)}
      </PulseCta>
    );
  }
  return (
    <Link
      href="/membership"
      className="ink-arrow mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-4 py-2.5 text-sm font-medium text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span>{t(COPY.membershipPolicyCta)}</span>
    </Link>
  );
}

export function PricingPage() {
  useBilingualI18nRevision();
  const t = useT();
  const [matcherInput, setMatcherInput] = useState<PricingWorkstyleInput>(() =>
    getDefaultInputForWorkstyle("solo-starter"),
  );
  const workstyleMatch = useMemo(
    () => matchMembershipPlanByWorkstyle(matcherInput),
    [matcherInput],
  );

  const title = t(COPY.title);
  const description = t(COPY.description);
  useDocumentTitle(t(COPY.eyebrow));
  useMetaDescription(description);
  usePageSocialMeta({ canonicalPath: "/pricing", title: t(COPY.eyebrow), description });

  const featuresByPlan = PLAN_ORDER.reduce<Record<(typeof PLAN_ORDER)[number], readonly PlanFeature[]>>(
    (acc, id) => {
      acc[id] = planFeatures(t, MEMBERSHIP_PLAN_POLICIES[id]);
      return acc;
    },
    {} as Record<(typeof PLAN_ORDER)[number], readonly PlanFeature[]>,
  );
  const featureRows = featuresByPlan.free.map((row, rowIndex) => ({
    label: row.label,
    cells: PLAN_ORDER.map((id) => featuresByPlan[id][rowIndex]!),
  }));

  return (
    <PageShell
      hero={
        <>
          <div className="pt-4">
            <AppBreadcrumb items={resolveBreadcrumbTrail("/pricing")} />
          </div>
          <HeroBlock
            eyebrow={t(COPY.eyebrow)}
            title={title}
            lede={description}
          />
        </>
      }
    >
      {!MEMBERSHIP_ECONOMY_POLICY.paymentsEnabled ? (
        <p className="mt-8 flex items-start gap-2.5 rounded-xl border border-line bg-panel p-4 text-sm leading-6 text-fg-2 [word-break:keep-all]" role="note">
          <BadgeCheck size={16} strokeWidth={1.5} aria-hidden="true" className="mt-1 shrink-0 text-accent" />
          <span>{t(COPY.betaNotice)}</span>
        </p>
      ) : null}

      <SectionContainer id="plans" spacing="compact" className="mx-auto max-w-6xl">
        <PricingWorkstyleMatcher
          input={matcherInput}
          match={workstyleMatch}
          onChangeInput={setMatcherInput}
        />
        <div role="group" aria-label={t(COPY.eyebrow)} className="grid gap-6 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4 xl:gap-4">
          {PLAN_ORDER.map((id) => {
            const plan = MEMBERSHIP_PLAN_POLICIES[id];
            const features = featuresByPlan[id];
            const isPro = plan.id === "pro";
            const isMatched = workstyleMatch.planId === plan.id;
            return (
              <div
                key={plan.id}
                data-plan-id={plan.id}
                data-matched-plan={isMatched ? "true" : "false"}
                className="pricing-plan-slot flex"
              >
                <TiltCard
                  label={plan.label}
                  glow={isPro}
                  className={cx(isPro ? PLAN_CARD_PRO : PLAN_CARD_BASE, "w-full")}
                >
                  {isPro ? (
                    <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-bold text-on-accent">
                      <BadgeCheck size={13} aria-hidden="true" />{t(COPY.recommended)}
                    </span>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-fg">{plan.label}</h2>
                    {isMatched ? (
                      <span
                        data-testid={`pricing-plan-matched-badge-${plan.id}`}
                        className="pricing-plan-matched-badge inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold [word-break:keep-all]"
                      >
                        {t(COPY.matchedFit)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 min-h-10 text-[0.8125rem] leading-5 text-fg-2 [word-break:keep-all]">{planDescription(t, plan.id)}</p>
                  <p className="mt-4 text-2xl font-extrabold tracking-tight text-fg [word-break:keep-all]">
                    {plan.id === "free" ? t(COPY.freePrice) : t(COPY.betaFreePrice)}
                  </p>
                  <p className="mt-1 text-xs text-fg-3 [word-break:keep-all]">{t(COPY.officialPriceLater)}</p>
                  <ul className="mt-5 flex-1 space-y-2.5 border-t border-line pt-5 text-sm">
                    {features.map((feature) => (
                      <li key={feature.label} className="flex items-center justify-between gap-3">
                        <span className="text-fg-2 [word-break:keep-all]">{feature.label}</span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-fg tabular-nums">
                          {feature.included
                            ? <Check size={14} aria-hidden="true" className="text-accent" />
                            : <Minus size={14} aria-hidden="true" className="text-fg-3" />}
                          {feature.value}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <PlanCardCta planId={plan.id} />
                </TiltCard>
              </div>
            );
          })}
        </div>
      </SectionContainer>

      <SectionContainer
        id="compare"
        eyebrow={t(COPY.compareEyebrow)}
        title={t(COPY.compareTitle)}
        description={t(COPY.compareCaption)}
        spacing="compact"
        className="mx-auto max-w-4xl"
      >
        {/* 모바일(<640px): 가로 스크롤 없이 항목별 4등급 수치를 카드 리스트로 직관 비교 */}
        <ul aria-label={t(COPY.compareTitle)} className="space-y-3 sm:hidden">
          {featureRows.map((row) => (
            <li key={row.label} className="rounded-2xl border border-line bg-panel p-4">
              <p className="text-sm font-bold text-fg [word-break:keep-all]">{row.label}</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                {row.cells.map((feature, cellIndex) => {
                  const planId = PLAN_ORDER[cellIndex]!;
                  return (
                    <div key={planId} className="flex items-center justify-between gap-2 rounded-lg bg-card px-2.5 py-2">
                      <dt className="font-semibold text-fg-3">{MEMBERSHIP_PLAN_POLICIES[planId].label}</dt>
                      <dd className="inline-flex items-center gap-1 font-semibold text-fg tabular-nums">
                        {feature.included
                          ? <Check size={13} aria-hidden="true" className="text-accent" />
                          : <Minus size={13} aria-hidden="true" className="text-fg-3" />}
                        {feature.value}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </li>
          ))}
        </ul>

        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘치는 비교 표를 키보드만으로 읽을 수 있어야 하므로 스크롤 영역에 포커스가 필요하다(WCAG 2.1.1). */}
        <div tabIndex={0} role="region" aria-label={t(COPY.compareTitle)} className="hidden overflow-x-auto rounded-2xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:block">
          <table className="w-full min-w-[34rem] border-collapse bg-panel text-sm">
            <caption className="sr-only">{t(COPY.compareTitle)}</caption>
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="px-4 py-3 text-left font-semibold text-fg-3"><span className="sr-only">{t(COPY.compareTitle)}</span></th>
                {PLAN_ORDER.map((id) => (
                  <th key={id} scope="col" className="px-4 py-3 text-center font-bold text-fg">
                    {MEMBERSHIP_PLAN_POLICIES[id].label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {featureRows.map((row) => (
                <tr key={row.label} className="border-b border-line/60 last:border-0">
                  <th scope="row" className="px-4 py-3 text-left font-medium text-fg-2 [word-break:keep-all]">
                    {row.label}
                  </th>
                  {row.cells.map((feature, cellIndex) => (
                    <td key={PLAN_ORDER[cellIndex]} className="px-4 py-3 text-center font-semibold text-fg tabular-nums">
                      <span className="inline-flex items-center justify-center gap-1.5">
                        {feature.included
                          ? <Check size={14} aria-hidden="true" className="text-accent" />
                          : <Minus size={14} aria-hidden="true" className="text-fg-3" />}
                        {feature.value}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionContainer>

      <SectionContainer
        id="credit-synergy-section"
        spacing="compact"
        className="mx-auto max-w-6xl"
      >
        <CreditSubscriptionSynergyCard />
      </SectionContainer>

      <SectionContainer
        id="faq"
        eyebrow={t(COPY.faqEyebrow)}
        title={t(COPY.faqTitle)}
        spacing="compact"
        className="mx-auto max-w-3xl"
      >
        <div className="grid gap-2.5">
          {[
            { q: COPY.faqFreeQ, a: COPY.faqFreeA },
            { q: COPY.faqDonateQ, a: COPY.faqDonateA },
            { q: COPY.faqTierQ, a: COPY.faqTierA },
            { q: COPY.faqPaidQ, a: COPY.faqPaidA },
          ].map((item) => (
            <details key={item.q} className="group rounded-xl border border-line bg-card/40 open:border-line-strong open:bg-card/70">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70 [&::-webkit-details-marker]:hidden">
                <span>{t(item.q)}</span>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 text-fg-3 transition-transform duration-200 group-open:rotate-180 group-open:text-accent motion-reduce:transition-none"
                />
              </summary>
              <p className="px-4 pb-4 text-sm leading-7 text-fg-2">{t(item.a)}</p>
            </details>
          ))}
        </div>
      </SectionContainer>

      <div className="flex flex-wrap justify-center gap-3 py-10 sm:py-12">
        <Link href="/studio/new" className={buttonClass({ variant: "outline", className: "min-h-11 gap-2" })}>{t(COPY.startCta)}</Link>
        <Link href="/about/compare" className={buttonClass({ variant: "outline", className: "min-h-11" })}>{t(COPY.competitorCompareCta)}</Link>
        <Link href="/membership" className={buttonClass({ variant: "quiet", className: "min-h-11" })}>{t(COPY.membershipPolicyCta)}</Link>
        <Link href="/support-us" className={buttonClass({ variant: "quiet", className: "min-h-11" })}>{t(COPY.supportCta)}</Link>
      </div>
    </PageShell>
  );
}
