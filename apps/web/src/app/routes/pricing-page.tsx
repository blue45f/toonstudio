import { Suspense, useMemo, useState, type ReactNode } from "react";
import { BadgeInfo, Check, ChevronDown, HandHeart, Minus, Plus, Scale, ScrollText } from "lucide-react";

import { MEMBERSHIP_ECONOMY_POLICY, MEMBERSHIP_PLAN_POLICIES } from "@toonstudio/contracts/membership-wallet";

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
import { PricingVessels } from "@/app/routes/PricingVisualHeroStage";
import { Container } from "@/shared/components/section";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { defineBilingualText, formatI18nTemplate, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import "./pricing-page.css";

const LazyTeamPilotDemandSection = lazyRetry(
  () => import("@/domains/community/public/team-collaboration-feedback").then((module) => ({ default: module.TeamPilotDemandSection })),
  "TeamPilotDemandSection",
);

const COPY = {
  // 문서 제목·등급 카드 묶음 이름. 화면에는 머리말로 띄우지 않는다(브레드크럼이 이미 "요금제").
  eyebrow: defineBilingualText("pricingPage", "eyebrow", "요금제", "Pricing"),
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
  betaTierNote: defineBilingualText(
    "pricingPage",
    "betaTierNote",
    "요금제가 아니에요. 정식 요금은 아래 사업계획서 티어만 따라요.",
    "Not a price plan. Regular pricing follows only the business-plan tiers below.",
  ),
  nowFree: defineBilingualText("pricingPage", "nowFree", "지금 무료", "Free now"),
  betaTag: defineBilingualText("pricingPage", "betaTag", "베타", "Beta"),
  paymentsClosed: defineBilingualText("pricingPage", "paymentsClosed", "결제는 아직 열리지 않았어요", "Payments aren't open yet"),
  byokZeroNote: defineBilingualText(
    "pricingPage",
    "byokZeroNote",
    "기기 내·개인 키(BYOK) AI 작업은 항상 0C",
    "On-device and own-key (BYOK) AI work always uses 0C",
  ),
  foldPreviewCompare: defineBilingualText(
    "pricingPage",
    "foldPreviewCompare",
    "Free~Team 한도 · 정식 월 9,900원~",
    "Free–Team limits · KRW 9,900/mo+",
  ),
  foldPreviewPlans: defineBilingualText(
    "pricingPage",
    "foldPreviewPlans",
    "작업 방식으로 맞는 등급 찾기",
    "Match a tier to your workflow",
  ),
  foldPreviewCredits: defineBilingualText(
    "pricingPage",
    "foldPreviewCredits",
    "플랫폼 부담 AI 크레딧 기준",
    "Platform-funded AI credit model",
  ),
  foldPreviewTrust: defineBilingualText(
    "pricingPage",
    "foldPreviewTrust",
    "컷 수별 회차 예상 비용",
    "Estimated episode cost by cuts",
  ),
  foldPreviewFaq: defineBilingualText(
    "pricingPage",
    "foldPreviewFaq",
    "무료·후원·과금 시점 질문 4개",
    "4 answers on free, tips & billing",
  ),
  startShort: defineBilingualText("pricingPage", "startShort", "Free로 시작", "Start free"),
  matcherTitle: defineBilingualText("pricingPage", "matcherTitle", "내게 맞는 등급", "Find my tier"),
  creditTitle: defineBilingualText("pricingPage", "creditTitle", "크레딧", "Credits"),
  trustTitle: defineBilingualText("pricingPage", "trustTitle", "신뢰·회차 비용", "Trust and episode cost"),
  moreLabel: defineBilingualText("pricingPage", "moreLabel", "더보기", "More"),
  membershipShort: defineBilingualText("pricingPage", "membershipShort", "멤버십 정책", "Membership policy"),
  compareShort: defineBilingualText("pricingPage", "compareShort", "도구 비교", "Tool comparison"),
  supportShort: defineBilingualText("pricingPage", "supportShort", "응원하기", "Support us"),
  storage: defineBilingualText("pricingPage", "storage", "저장공간", "Storage"),
  aiTokens: defineBilingualText("pricingPage", "aiTokens", "AI 월 토큰", "Monthly AI tokens"),
  credits: defineBilingualText("pricingPage", "credits", "월 크레딧", "Monthly credits"),
  collaborators: defineBilingualText("pricingPage", "collaborators", "협업 인원", "Collaborators"),
  marketSell: defineBilingualText("pricingPage", "marketSell", "마켓 판매", "Market selling"),
  hiResExport: defineBilingualText("pricingPage", "hiResExport", "고해상도 내보내기", "High-res export"),
  supported: defineBilingualText("pricingPage", "supported", "지원", "Included"),
  notSupported: defineBilingualText("pricingPage", "notSupported", "미지원", "Not included"),
  compareTitle: defineBilingualText("pricingPage", "compareTitle", "베타 혜택 등급 비교", "Compare beta benefit tiers"),
  compareTableLabel: defineBilingualText("pricingPage", "compareTableLabel", "등급 비교 표", "Tier comparison table"),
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

interface PlanFeature {
  label: string;
  value: string;
  included: boolean;
}

function planFeatures(
  t: ReturnType<typeof useT>,
  plan: (typeof MEMBERSHIP_PLAN_POLICIES)[keyof typeof MEMBERSHIP_PLAN_POLICIES],
): PlanFeature[] {
  const entitlements = plan.entitlements;
  const marketSell = Boolean(entitlements["market.sell"]);
  const hiResExport = Boolean(entitlements["export.highResolution"]);
  return [
    { label: t(COPY.storage), included: true, value: formatStorage(Number(entitlements["storage.bytes"])) },
    { label: t(COPY.aiTokens), included: true, value: formatCount(Number(entitlements["ai.monthlyTokens"])) },
    { label: t(COPY.credits), included: true, value: formatCount(Number(entitlements["credit.monthlyIncluded"])) },
    { label: t(COPY.collaborators), included: true, value: formatCount(Number(entitlements["collaboration.members"])) },
    { label: t(COPY.marketSell), included: marketSell, value: t(marketSell ? COPY.supported : COPY.notSupported) },
    { label: t(COPY.hiResExport), included: hiResExport, value: t(hiResExport ? COPY.supported : COPY.notSupported) },
  ];
}

function FeatureMark({ included, size = 14 }: { readonly included: boolean; readonly size?: number }) {
  return included
    ? <Check size={size} aria-hidden="true" className="text-accent" />
    : <Minus size={size} aria-hidden="true" className="text-fg-3" />;
}

/** 펼쳐 보는 묶음 하나. 접힌 동안에는 이름표 한 줄만 보인다. */
function PricingFold({
  id,
  title,
  preview,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly preview?: string;
  readonly children: ReactNode;
}) {
  return (
    <details id={id} className="pricing-fold group">
      <summary className="pricing-fold__summary">
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="[word-break:keep-all]">{title}</span>
          {preview ? (
            <span className="text-xs font-medium text-fg-3 tabular-nums [word-break:keep-all]">
              {preview}
            </span>
          ) : null}
        </span>
        <ChevronDown size={18} aria-hidden="true" className="pricing-fold__chevron" />
      </summary>
      <div className="pricing-fold__body">{children}</div>
    </details>
  );
}

/**
 * 요금제: 그릇 넷(실제 저장공간 비율)과 "지금 무료". 결제가 아직 없다는 사실을 숨기지 않는다.
 * 비교 표·정식 요금·등급 찾기·크레딧·질문은 접힌 묶음 넷에 있다.
 */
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

  const more: MoreItem[] = [
    { label: t(COPY.membershipShort), icon: ScrollText, to: "/membership" },
    { label: t(COPY.compareShort), icon: Scale, to: "/about/compare" },
    { label: t(COPY.supportShort), icon: HandHeart, to: "/support-us" },
  ];

  return (
    <Container size="wide" className="pricing-scene py-3 sm:py-6">
      <SceneHead
        scene="threeboats"
        size="strip"
        title={t(COPY.eyebrow)}
        action={{ label: t(COPY.startShort), icon: Plus, to: "/create" }}
        more={more}
        moreLabel={t(COPY.moreLabel)}
      />

      <section className="pricing-now" aria-labelledby="pricing-now-price">
        {/* 공개 화면 본문 글자 하한(p 대상)이 큰 가격 글자를 덮지 않게 div로 둔다. */}
        <div id="pricing-now-price" className="pricing-now__price">
          {paymentsEnabled ? t(COPY.titlePaid) : <>{t(COPY.nowFree)} <span className="pricing-now__tag">{t(COPY.betaTag)}</span></>}
        </div>
        {paymentsEnabled ? null : (
          <p className="pricing-now__status" data-testid="pricing-payments-closed">
            <BadgeInfo size={18} aria-hidden="true" />
            {t(COPY.paymentsClosed)}
          </p>
        )}
        <p className="text-sm font-medium text-fg-2 tabular-nums [word-break:keep-all]" data-testid="pricing-byok-zero-note">
          {t(COPY.byokZeroNote)}
        </p>
      </section>

      <PricingVessels matchedPlanId={workstyleMatch.planId} />

      <div className="pricing-folds">
        <PricingFold id="compare" title={t(COPY.compareTitle)} preview={t(COPY.foldPreviewCompare)}>
          <p className="pricing-fold__note">{t(COPY.betaTierNote)}</p>
          {/* 좁은 화면: 가로 스크롤 없이 항목마다 네 등급을 나란히 */}
          <ul aria-label={t(COPY.compareTableLabel)} className="space-y-3 sm:hidden">
            {featureRows.map((row) => (
              <li key={row.label} className="rounded-xl border border-line p-4">
                <p className="text-sm font-bold text-fg [word-break:keep-all]">{row.label}</p>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                  {row.cells.map((feature, cellIndex) => {
                    const planId = PLAN_ORDER[cellIndex]!;
                    return (
                      <div key={planId} className="flex items-center justify-between gap-2 border-t border-line/60 py-1.5">
                        <dt className="font-semibold text-fg-3">{MEMBERSHIP_PLAN_POLICIES[planId].label}</dt>
                        <dd className="inline-flex items-center gap-1 font-semibold text-fg tabular-nums">
                          <FeatureMark included={feature.included} size={13} />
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
          <div tabIndex={0} role="region" aria-label={t(COPY.compareTableLabel)} className="hidden overflow-x-auto rounded-xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:block">
            <table className="w-full min-w-[34rem] border-collapse text-sm">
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
                    <th scope="row" className="px-4 py-3 text-left font-medium text-fg-2 [word-break:keep-all]">{row.label}</th>
                    {row.cells.map((feature, cellIndex) => (
                      <td key={PLAN_ORDER[cellIndex]} className="px-4 py-3 text-center font-semibold text-fg tabular-nums">
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <FeatureMark included={feature.included} />
                          {feature.value}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <BusinessPlanPricingSection />
        </PricingFold>

        <PricingFold id="plans" title={t(COPY.matcherTitle)} preview={t(COPY.foldPreviewPlans)}>
          <PricingWorkstyleMatcher input={matcherInput} match={workstyleMatch} onChangeInput={setMatcherInput} />
          <Suspense fallback={null}>
            <LazyTeamPilotDemandSection
              id="team-pilot-demand"
              defaultExpanded={false}
              contextNote={
                matcherInput.collaborators >= 2
                  ? formatI18nTemplate(t(COPY.teamMatcherContextNote), { count: String(matcherInput.collaborators) })
                  : undefined
              }
            />
          </Suspense>
        </PricingFold>

        <PricingFold id="credit-synergy-section" title={t(COPY.creditTitle)} preview={t(COPY.foldPreviewCredits)}>
          <CreditSubscriptionSynergyCard />
        </PricingFold>

        <PricingFold id="trust" title={t(COPY.trustTitle)} preview={t(COPY.foldPreviewTrust)}>
          <TrustAndEpisodeCostSection />
        </PricingFold>

        <PricingFold id="faq" title={t(COPY.faqTitle)} preview={t(COPY.foldPreviewFaq)}>
          <div className="grid gap-2.5">
            {[
              { q: COPY.faqFreeQ, a: COPY.faqFreeA },
              { q: COPY.faqDonateQ, a: COPY.faqDonateA },
              { q: COPY.faqTierQ, a: COPY.faqTierA },
              { q: COPY.faqPaidQ, a: COPY.faqPaidA },
            ].map((item) => (
              <details key={item.q} className="group rounded-xl border border-line open:border-line-strong">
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
        </PricingFold>
      </div>
    </Container>
  );
}
