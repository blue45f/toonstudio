import { Suspense, useMemo, useState, type ReactNode } from "react";
import { Check, ChevronDown, Minus } from "lucide-react";

import { MEMBERSHIP_ECONOMY_POLICY, MEMBERSHIP_PLAN_POLICIES } from "@toonstudio/contracts/membership-wallet";

import { CountUp, PulseCta, TiltCard } from "@/domains/marketing/PricingPolish";
import { BusinessPlanPricingSection } from "@/domains/marketing/membership/BusinessPlanPricingSection";
import { TrustAndEpisodeCostSection } from "@/domains/marketing/membership/TrustAndEpisodeCostSection";
import { CreditSubscriptionSynergyCard } from "@/domains/marketing/membership/CreditSubscriptionSynergyCard";
import { PricingWorkstyleMatcher } from "@/domains/marketing/PricingWorkstyleMatcher";
import {
  formatPolicyNumber,
  formatPolicyStorage,
  getDefaultInputForWorkstyle,
  matchMembershipPlanByWorkstyle,
  type PricingWorkstyleInput,
} from "@/domains/marketing/pricing-workstyle-matcher";
import {
  PricingPlanCapacityBar,
  PricingVisualHeroStage,
  type PricingSpectrumDomain,
} from "@/app/routes/PricingVisualHeroStage";
import { AppBreadcrumb } from "@/app/components/breadcrumb";
import { resolveBreadcrumbTrail } from "@/app/routes/route-breadcrumb";
import { LAYOUT_TOKENS } from "@/shared/components/layout/layout-tokens";
import { HeroBlock, PageShell, SectionContainer } from "@/shared/components/layout";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cx } from "@/shared/lib/cx";
import { defineBilingualText, formatI18nTemplate, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import Link from "@/shared/navigation/router-link";

const LazyTeamPilotDemandSection = lazyRetry(
  () => import("@/domains/community/public/team-collaboration-feedback").then((module) => ({ default: module.TeamPilotDemandSection })),
  "TeamPilotDemandSection",
);

const COPY = {
  // 문서 제목·등급 카드 묶음 이름. 화면에는 머리말로 띄우지 않는다(브레드크럼이 이미 "요금제").
  eyebrow: defineBilingualText("pricingPage", "eyebrow", "요금제", "Pricing"),
  // 무료라는 안내는 이 제목 한 곳에만 쓴다.
  title: defineBilingualText("pricingPage", "title", "베타 기간에는 무료로 써요", "Free to use during the beta"),
  // Free 위 등급은 결제로 열 수 없고 베타 프로모션(membership_grant beta-founder)이나 운영자 적용으로만 부여된다.
  description: defineBilingualText(
    "pricingPage",
    "description",
    "Free 등급으로 바로 시작할 수 있어요. 그 위 등급은 아직 결제로 열 수 없고, 지금은 베타 혜택이나 운영 정책으로만 받아요.",
    "You can start on the Free tier right away. Higher tiers can't be bought yet — for now they're given only through beta perks or operations policy.",
  ),
  titlePaid: defineBilingualText("pricingPage", "titlePaid", "작업에 맞는 등급을 고르세요", "Pick the tier that fits your work"),
  descriptionPaid: defineBilingualText(
    "pricingPage",
    "descriptionPaid",
    "등급마다 저장공간, 크레딧, 협업 한도가 달라요. 자세한 한도는 멤버십 정책에서 확인하세요.",
    "Each tier has its own storage, credit, and collaboration limits. See the membership policy for the details.",
  ),
  planCardsLabel: defineBilingualText("pricingPage", "planCardsLabel", "베타 혜택 등급별로 들어 있는 것", "What each beta benefit tier includes"),
  betaTierHeading: defineBilingualText("pricingPage", "betaTierHeading", "베타 혜택 등급", "Beta benefit tiers"),
  betaTierNote: defineBilingualText(
    "pricingPage",
    "betaTierNote",
    "요금제가 아니에요. 정식 요금은 아래 사업계획서 티어만 따라요.",
    "Not a price plan. Regular pricing follows only the business-plan tiers below.",
  ),
  freePrice: defineBilingualText("pricingPage", "freePrice", "무료", "No cost"),
  priceNotSet: defineBilingualText("pricingPage", "priceNotSet", "베타 혜택으로 제공", "Included as a beta benefit"),
  storage: defineBilingualText("pricingPage", "storage", "저장공간", "Storage"),
  aiTokens: defineBilingualText("pricingPage", "aiTokens", "AI 월 토큰", "Monthly AI tokens"),
  credits: defineBilingualText("pricingPage", "credits", "월 크레딧", "Monthly credits"),
  collaborators: defineBilingualText("pricingPage", "collaborators", "협업 인원", "Collaborators"),
  marketSell: defineBilingualText("pricingPage", "marketSell", "마켓 판매", "Market selling"),
  hiResExport: defineBilingualText("pricingPage", "hiResExport", "고해상도 내보내기", "High-res export"),
  supported: defineBilingualText("pricingPage", "supported", "지원", "Included"),
  notSupported: defineBilingualText("pricingPage", "notSupported", "미지원", "Not included"),
  // 등급 찾기가 고른 등급 하나에만 붙는 표시.
  matchedFit: defineBilingualText("pricingPage", "matchedFit", "내 작업에 맞음", "Fits your work"),
  compareTitle: defineBilingualText("pricingPage", "compareTitle", "베타 혜택 등급 비교", "Compare beta benefit tiers"),
  compareTableLabel: defineBilingualText("pricingPage", "compareTableLabel", "등급 비교 표", "Tier comparison table"),
  compareCaption: defineBilingualText(
    "pricingPage",
    "compareCaption",
    "업로드, AI 같은 자세한 한도는 멤버십 정책에서 확인하세요.",
    "See the membership policy for upload, AI, and other detailed limits.",
  ),
  faqTitle: defineBilingualText("pricingPage", "faqTitle", "자주 묻는 질문", "Frequently asked questions"),
  faqFreeQ: defineBilingualText("pricingPage", "faqFreeQ", "Free 등급으로 무엇을 할 수 있나요?", "What can I do on the Free tier?"),
  faqFreeA: defineBilingualText(
    "pricingPage",
    "faqFreeA",
    "작품 만들기, 커뮤니티, 기본 AI 기능을 쓸 수 있어요. 한도는 위 표의 Free 칸과 같아요.",
    "You can create works and use the community and basic AI features. Its limits are in the Free column above.",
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
  faqPaidQ: defineBilingualText("pricingPage", "faqPaidQ", "요금은 언제부터 받나요?", "When will billing start?"),
  faqPaidA: defineBilingualText(
    "pricingPage",
    "faqPaidA",
    "사업계획서 기준 정식 요금(개인 9,900원, 팀 5석 29,000원, 팀 15석 79,000원, 제작사 990,000원, 부가세 별도)의 과금은 2027년 6월부터 시작할 예정이에요. 베타 기간에는 무료로 쓰고, 과금을 시작하기 전에 공지로 미리 알려 드릴게요.",
    "Regular pricing per the business plan (Personal KRW 9,900, Team 5 seats KRW 29,000, Team 15 seats KRW 79,000, Studio KRW 990,000, VAT excluded) is planned to start billing in June 2027. It's free during the beta, and we'll post a notice before billing starts.",
  ),
  membershipPolicyCta: defineBilingualText("pricingPage", "membershipPolicyCta", "멤버십 정책 자세히 보기", "See membership policy"),
  howToGetCta: defineBilingualText("pricingPage", "howToGetCta", "{plan} 받는 방법 보기", "How to get {plan}"),
  competitorCompareCta: defineBilingualText("pricingPage", "competitorCompareCta", "경쟁 도구 7종 기능·비용 비교", "Compare 7 creative tools"),
  supportCta: defineBilingualText("pricingPage", "supportCta", "ToonStudio 응원하기", "Support ToonStudio"),
  startCta: defineBilingualText("pricingPage", "startCta", "Free로 시작하기", "Start with Free"),
  // MEMBERSHIP_PLAN_POLICIES의 description은 한국어 고정이므로 페이지에서 bilingual로 덮는다.
  planDescriptionFree: defineBilingualText("pricingPage", "planDescriptionFree", "기본 창작과 커뮤니티 기능, 개인 작업에 맞는 시작 등급", "The starter tier for core creation, community, and personal projects"),
  planDescriptionCreator: defineBilingualText("pricingPage", "planDescriptionCreator", "작품을 꾸준히 만들고 공개하는 개인 창작자에게 맞는 등급", "The operating tier for creators who publish works regularly"),
  planDescriptionPro: defineBilingualText("pricingPage", "planDescriptionPro", "대용량 제작과 배포, 고급 협업이 필요한 전문 창작자 등급", "The professional tier for high-volume production and advanced collaboration"),
  planDescriptionTeam: defineBilingualText("pricingPage", "planDescriptionTeam", "스튜디오나 팀 단위로 여럿이 오래 제작할 때 쓰는 최상위 등급", "The top tier for studio-scale, long-term team production"),
  teamMatcherContextNote: defineBilingualText(
    "pricingPage",
    "teamMatcherContextNote",
    "위 등급 찾기에서 {count}명 협업을 선택하셨어요. 실제 팀 규모와 2주 파일럿 의향은 아래에서 직접 골라 남겨 주세요.",
    "You selected {count} collaborators above. Choose your actual team size and 2-week pilot intent directly below.",
  ),
} as const;

// 숫자는 등급 찾기와 같은 포매터를 쓴다(천 단위 쉼표: "1,000GB").
const formatStorage = formatPolicyStorage;
const formatCount = formatPolicyNumber;

const PLAN_ORDER = ["free", "creator", "pro", "team"] as const;

const PLAN_SPECTRUM_DOMAIN: Readonly<Record<(typeof PLAN_ORDER)[number], PricingSpectrumDomain>> = {
  free: "draw", creator: "character", pro: "3d", team: "collab",
};

/** MEMBERSHIP_PLAN_POLICIES.description은 한국어 고정이므로 페이지에서 bilingual로 덮는다. */
const PLAN_DESCRIPTIONS = {
  free: "planDescriptionFree",
  creator: "planDescriptionCreator",
  pro: "planDescriptionPro",
  team: "planDescriptionTeam",
} as const;

/** 플랜 카드 토큰 — LAYOUT_TOKENS.card.default(rounded-2xl border border-line bg-panel p-5). 고정 "추천" 강조는 두지 않는다. */
const PLAN_CARD_BASE = cx(LAYOUT_TOKENS.card.default, "flex flex-col");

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
  // 결제 CTA는 두지 않는다 — Free만 주 행동으로 강조하고, 나머지 등급은 받는 방법(베타 혜택·운영 정책)을
  // 설명하는 멤버십 정책으로 가는 차분한 보조 링크만 둔다.
  if (planId === "free") {
    return (
      <PulseCta href="/create" className="mt-6 w-full">
        {t(COPY.startCta)}
      </PulseCta>
    );
  }
  return (
    <Link
      href="/membership"
      className="ink-arrow mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-4 py-2.5 text-sm font-medium text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span>{formatI18nTemplate(t(COPY.howToGetCta), { plan: MEMBERSHIP_PLAN_POLICIES[planId].label })}</span>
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

  const paymentsEnabled = MEMBERSHIP_ECONOMY_POLICY.paymentsEnabled;
  const title = t(paymentsEnabled ? COPY.titlePaid : COPY.title);
  const description = t(paymentsEnabled ? COPY.descriptionPaid : COPY.description);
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

  const maxStorageBytes = Math.max(
    ...PLAN_ORDER.map((id) => Number(MEMBERSHIP_PLAN_POLICIES[id].entitlements["storage.bytes"])),
    1,
  );

  return (
    <PageShell
      hero={
        <>
          <div className="pt-4">
            <AppBreadcrumb items={resolveBreadcrumbTrail("/pricing")} />
          </div>
          <HeroBlock
            title={title}
            lede={description}
            media={<PricingVisualHeroStage matchedPlanId={workstyleMatch.planId} />}
          />
        </>
      }
    >
      <SectionContainer id="plans" spacing="compact" className="mx-auto max-w-6xl">
        <PricingWorkstyleMatcher
          input={matcherInput}
          match={workstyleMatch}
          onChangeInput={setMatcherInput}
        />
        <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-base font-bold text-fg">{t(COPY.betaTierHeading)}</h2>
          <p className="text-sm text-fg-2 [word-break:keep-all]">{t(COPY.betaTierNote)}</p>
        </div>
        <div role="group" aria-label={t(COPY.planCardsLabel)} className="grid gap-6 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4 xl:gap-4">
          {PLAN_ORDER.map((id) => {
            const plan = MEMBERSHIP_PLAN_POLICIES[id];
            const features = featuresByPlan[id];
            const isMatched = workstyleMatch.planId === plan.id;
            const storageBytes = Number(plan.entitlements["storage.bytes"]);
            return (
              <div
                key={plan.id}
                data-plan-id={plan.id}
                data-matched-plan={isMatched ? "true" : "false"}
                className="pricing-plan-slot flex"
              >
                <TiltCard
                  label={plan.label}
                  domain={PLAN_SPECTRUM_DOMAIN[plan.id]}
                  className={cx(PLAN_CARD_BASE, "w-full")}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-fg">{plan.label}</h2>
                    {isMatched ? (
                      <span
                        data-testid={`pricing-plan-matched-badge-${plan.id}`}
                        className="pricing-plan-matched-badge inline-flex items-center gap-1 text-xs font-bold [word-break:keep-all]"
                      >
                        <Check size={14} aria-hidden="true" />
                        {t(COPY.matchedFit)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 min-h-10 text-[0.8125rem] leading-5 text-fg-2 [word-break:keep-all]">{planDescription(t, plan.id)}</p>
                  <p className="mt-4 text-2xl font-extrabold tracking-tight text-fg [word-break:keep-all]">
                    {plan.id === "free" ? t(COPY.freePrice) : t(COPY.priceNotSet)}
                  </p>
                  <PricingPlanCapacityBar
                    planId={plan.id}
                    storageBytes={storageBytes}
                    maxStorageBytes={maxStorageBytes}
                  />
                  <ul className="mt-4 flex-1 space-y-2.5 border-t border-line pt-4 text-sm">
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

      <BusinessPlanPricingSection />

      <TrustAndEpisodeCostSection />

      <SectionContainer
        id="compare"
        title={t(COPY.compareTitle)}
        description={t(COPY.compareCaption)}
        spacing="compact"
        className="mx-auto max-w-4xl"
      >
        {/* 모바일(<640px): 가로 스크롤 없이 항목별 4등급 수치를 카드 리스트로 직관 비교 */}
        <ul aria-label={t(COPY.compareTableLabel)} className="space-y-3 sm:hidden">
          {featureRows.map((row) => (
            <li key={row.label} className="rounded-2xl border border-line bg-panel p-4">
              <p className="text-sm font-bold text-fg [word-break:keep-all]">{row.label}</p>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {row.cells.map((feature, cellIndex) => {
                  const planId = PLAN_ORDER[cellIndex]!;
                  return (
                    <div key={planId} className="flex items-center justify-between gap-2 border-t border-line/60 py-1.5">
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
        <div tabIndex={0} role="region" aria-label={t(COPY.compareTableLabel)} className="hidden overflow-x-auto rounded-2xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:block">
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
        id="team-pilot-demand-wrap"
        spacing="compact"
        className="mx-auto max-w-6xl"
      >
        <Suspense fallback={null}>
          <LazyTeamPilotDemandSection
            id="team-pilot-demand"
            defaultExpanded={false}
            contextNote={
              matcherInput.collaborators >= 2
                ? formatI18nTemplate(t(COPY.teamMatcherContextNote), {
                  count: String(matcherInput.collaborators),
                })
                : undefined
            }
          />
        </Suspense>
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
        <Link href="/create" className={buttonClass({ variant: "outline", className: "min-h-11 gap-2" })}>{t(COPY.startCta)}</Link>
        <Link href="/about/compare" className={buttonClass({ variant: "outline", className: "min-h-11" })}>{t(COPY.competitorCompareCta)}</Link>
        <Link href="/membership" className={buttonClass({ variant: "quiet", className: "min-h-11" })}>{t(COPY.membershipPolicyCta)}</Link>
        <Link href="/support-us" className={buttonClass({ variant: "quiet", className: "min-h-11" })}>{t(COPY.supportCta)}</Link>
      </div>
    </PageShell>
  );
}
