import { Coins, Database, Download, Link2, ScrollText, UserRound } from "lucide-react";
import { useMemo } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import {
  ACTIVITY_POINT_POLICIES,
  MEMBERSHIP_ECONOMY_POLICY,
  MEMBERSHIP_PLAN_POLICIES,
} from "@toonstudio/contracts/membership-wallet";

import {
  GEMINI_ULTRA_STUDIO_VIGNETTES_16,
  NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/container";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { normalizeLocaleCode, useI18n, useT } from "@/shared/lib/i18n";
import { useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useApp } from "@/shared/lib/store";
import { toast } from "@/shared/lib/toast-store";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle, useMetaDescription, usePageSocialMeta } from "@/shared/seo/use-document-title";

import { MembershipActivityPanel } from "./membership/MembershipActivityPanel";
import { MembershipCreditGatePanel } from "./membership/MembershipCreditGatePanel";
import { MembershipMePanel } from "./membership/MembershipMePanel";
import { MembershipOpsPanel } from "./membership/MembershipOpsPanel";
import { MembershipPlanTable } from "./membership/MembershipPlanTable";
import { LoadingSkeleton, RetryNotice } from "./membership/MembershipStates";
import { COPY, TAB_COPY } from "./membership/membership-copy";
import { useMembershipData } from "./membership/use-membership-data";
import {
  buildMembershipPolicyCsv,
  downloadMembershipPolicyCsv,
  filterMembershipPlans,
  parseMembershipPlanFilterParam,
  type MembershipPlanFilterId,
} from "./membership-policy-csv";
import { CloudCreditHubDisclosure } from "@/domains/creator/public/cloud-credit-hub";
import { IntroTabs, type IntroTab } from "./public/intro-tabs";

/** 멤버십 정책의 네 묶음. '내 현황'은 로그인한 사람에게만 열린다. */
type MembershipTab = "mine" | "limits" | "points" | "rules";

/**
 * /membership — 멤버십·포인트·용량 정책.
 * 한 화면에 모든 정책을 쌓지 않고 '내 현황 · 등급별 한도 · 활동 포인트 · 운영 원칙' 탭으로 나눠 한 번에 하나만 보여 준다.
 * 수치는 정책 소스(packages/contracts)와 서버 카탈로그에서만 가져온다.
 */
export function MembershipPolicyPage() {
  useBilingualI18nRevision();
  const t = useT();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const planFilter = parseMembershipPlanFilterParam(searchParams.get("plan"));
  const language = useI18n((state) => state.lang);
  const isEnglish = (normalizeLocaleCode(language) ?? "").startsWith("en");
  const ko = !isEnglish;
  const pageLang = isEnglish ? "en" : "ko";
  const memberHero = resolveAtelierUltraHeroLocale("atelier-membership-charter", pageLang);
  const formatter = useMemo(() => new Intl.NumberFormat(isEnglish ? "en-US" : "ko-KR"), [isEnglish]);

  const userId = useApp((state) => state.userId);
  const { catalog, catalogStatus, retryCatalog, overview, overviewStatus, retryOverview } = useMembershipData(userId);

  const title = t(COPY.docTitle);
  const description = t(COPY.docDescription);
  useDocumentTitle(title);
  useMetaDescription(description);
  usePageSocialMeta({ canonicalPath: "/membership", title, description });

  const plans = catalog?.plans ?? Object.values(MEMBERSHIP_PLAN_POLICIES);
  const filteredPlans = useMemo(
    () => filterMembershipPlans(plans, planFilter),
    [planFilter, plans],
  );
  const activities = catalog?.activityRewards ?? Object.values(ACTIVITY_POINT_POLICIES);
  const pointExpiryDays = (catalog?.economy ?? MEMBERSHIP_ECONOMY_POLICY).pointExpiryDays;

  const tabs: readonly IntroTab<MembershipTab>[] = [
    ...(userId ? [{ id: "mine", label: t(TAB_COPY.tabMine), icon: UserRound } satisfies IntroTab<MembershipTab>] : []),
    { id: "limits", label: t(TAB_COPY.tabLimits), icon: Database },
    { id: "points", label: t(TAB_COPY.tabPoints), icon: Coins },
    { id: "rules", label: t(TAB_COPY.tabRules), icon: ScrollText },
  ];

  const planFilterOptions: readonly { id: MembershipPlanFilterId; label: string }[] = [
    { id: "all", label: isEnglish ? "All plans" : "전체 등급" },
    { id: "free", label: "Free" },
    { id: "creator", label: "Creator" },
    { id: "pro", label: "Pro" },
    { id: "team", label: "Team" },
  ];

  function handleSelectPlanFilter(nextPlan: MembershipPlanFilterId) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextPlan === "all") next.delete("plan");
      else next.set("plan", nextPlan);
      return next;
    }, { replace: true });
  }

  async function handleCopyPolicyLink() {
    try {
      await navigator.clipboard?.writeText(
        `${window.location.origin}${location.pathname}${location.search}${location.hash}`,
      );
      toast(isEnglish ? "Link copied" : "주소를 복사했어요", { tone: "success" });
    } catch {
      toast(isEnglish ? "Copy it from the address bar" : "주소 표시줄에서 복사하세요", { tone: "error" });
    }
  }

  function handleExportPolicyCsv() {
    const csv = buildMembershipPolicyCsv(
      filteredPlans,
      activities,
      pointExpiryDays,
      !isEnglish,
    );
    downloadMembershipPolicyCsv("toonstudio-membership-policy.csv", csv);
  }

  return (
    <div lang={pageLang} className="min-h-[calc(100dvh-var(--site-header-height,4.25rem))] bg-canvas py-5 sm:py-8 lg:py-10">
      <Container size="wide">
        <SceneHead
          scene="badge"
          title={isEnglish ? "Membership" : "멤버십"}
          titleId="membership-title"
          action={{ label: isEnglish ? "Start" : "시작", to: "/pricing" }}
          more={[
            { label: t(TAB_COPY.heroPrimary), to: "/pricing" },
            { label: t(COPY.linkEvents), to: "/events" },
            { label: isEnglish ? "Creator membership settings" : "작가 후원 멤버십 설정", to: "/creator/membership" },
            { label: isEnglish ? "Copy link" : "주소 복사", icon: Link2, onSelect: () => void handleCopyPolicyLink() },
            { label: isEnglish ? "Export policy CSV" : "정책 기준표 CSV", icon: Download, onSelect: handleExportPolicyCsv },
          ] satisfies MoreItem[]}
          moreLabel={isEnglish ? "More" : "더보기"}
        />
        <AtelierPageVisualHero
          {...memberHero}
          testId="membership-policy-visual-hero"
          actions={
            <AtelierDockedMediaDeck
              ko={ko}
              heroPreview={{ src: memberHero.imageSrc, alt: memberHero.imageAlt }}
              audioGuide={NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4[1]}
              visualCard={GEMINI_ULTRA_STUDIO_VIGNETTES_16[3]}
              testIdPrefix="membership-media"
            />
          }
        />
        <PageExtra>
          <ul>
            {[COPY.chipNoPayment, COPY.chipNotCash, COPY.chipFairUse].map((chip) => <li key={chip}>{t(chip)}</li>)}
            <li>
              {isEnglish
                ? "Covers beta benefit grades & AI credits (Free–Team), separate from subscription pricing."
                : "베타 혜택 등급(Free~Team)·무료 AI 크레딧 정책이며 정식 구독 요금과는 별개예요."}
            </li>
          </ul>
        </PageExtra>

        {/* 첫 화면에서 정책의 실제 규모가 읽히게 — 수치는 탭 안쪽과 같은 정책 소스에서만 가져온다. */}
        <section aria-label={t(COPY.summaryLabel)} className="mt-5 rounded-2xl border border-line bg-card p-4 sm:p-5">
          <dl className="grid grid-cols-3 gap-3">
            <div>
              <dt className="text-xs font-semibold text-fg-3">{t(COPY.summaryPlans)}</dt>
              <dd className="mt-1 text-2xl font-bold tabular-nums text-fg">{formatter.format(plans.length)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-fg-3">{t(COPY.summaryActivities)}</dt>
              <dd className="mt-1 text-2xl font-bold tabular-nums text-fg">{formatter.format(activities.length)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-fg-3">{t(COPY.summaryExpiry)}</dt>
              <dd className="mt-1 text-2xl font-bold tabular-nums text-fg">
                {pointExpiryDays == null ? t(COPY.summaryExpiryIndefinite) : t(COPY.summaryExpiryDays, { days: formatter.format(pointExpiryDays) })}
              </dd>
            </div>
          </dl>
        </section>

        <section
          aria-label={t(COPY.currencyStripLabel)}
          className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <div className="min-w-0 rounded-2xl border border-line bg-card p-4">
            <p className="text-sm font-bold text-fg tabular-nums [word-break:keep-all]">
              {t(COPY.currencyPointTitle)}
            </p>
            <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
              {t(COPY.currencyPointDesc)}
            </p>
          </div>
          <div className="min-w-0 rounded-2xl border border-line bg-card p-4">
            <p className="text-sm font-bold text-fg tabular-nums [word-break:keep-all]">
              {t(COPY.currencyCreditTitle)}
            </p>
            <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
              {t(COPY.currencyCreditDesc)}
            </p>
          </div>
        </section>

        <MembershipCreditGatePanel formatter={formatter} />

        <CloudCreditHubDisclosure dataTestId="membership-cloud-credit-hub" className="mt-3" />

        <IntroTabs
          tabs={tabs}
          fallback={userId ? "mine" : "limits"}
          label={t(TAB_COPY.tabsLabel)}
          idPrefix="membership"
          param="tab"
          mount="visited"
          className="mt-6"
          panelClassName="mt-4"
        >
          {(id) => id === "mine" ? (
            <>
              {overviewStatus === "loading" ? <LoadingSkeleton label={t(COPY.overviewLoading)} /> : null}
              {overviewStatus === "error" ? <RetryNotice message={t(COPY.overviewError)} onRetry={retryOverview} retryLabel={t(COPY.retry)} /> : null}
              {overviewStatus === "ready" && overview ? <MembershipMePanel overview={overview} formatter={formatter} /> : null}
            </>
          ) : id === "limits" ? (
            <section aria-labelledby="membership-plan-title">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="membership-plan-title" className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">{t(COPY.resourceTitle)}</h2>
                  <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">
                    {t(COPY.resourceDescription)}{" "}
                    <Link href="/pricing" className="inline-flex min-h-11 items-center font-bold text-accent">{t(COPY.resourceLink)}</Link>
                  </p>
                </div>
                <div
                  role="group"
                  aria-label={isEnglish ? "Filter membership plan" : "멤버십 등급 필터"}
                  data-testid="membership-plan-filter-bar"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {planFilterOptions.map((option) => {
                    const active = planFilter === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={active}
                        data-testid={`membership-plan-filter-${option.id}`}
                        onClick={() => handleSelectPlanFilter(option.id)}
                        className={cn(
                          "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                          active
                            ? "border-accent bg-accent text-on-accent"
                            : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {catalogStatus === "loading" ? (
                <div className="mt-4"><LoadingSkeleton label={t(COPY.catalogLoading)} /></div>
              ) : (
                <div className="mt-4 grid gap-3">
                  {catalogStatus === "error" ? <RetryNotice message={t(COPY.catalogError)} onRetry={retryCatalog} retryLabel={t(COPY.retry)} /> : null}
                  <MembershipPlanTable plans={filteredPlans} formatter={formatter} />
                </div>
              )}
            </section>
          ) : id === "points" ? (
            <MembershipActivityPanel activities={activities} formatter={formatter} />
          ) : (
            <MembershipOpsPanel pointExpiryDays={pointExpiryDays} formatter={formatter} />
          )}
        </IntroTabs>
      </Container>
    </div>
  );
}

export default MembershipPolicyPage;
