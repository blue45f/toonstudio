/**
 * MyMembershipsPage.tsx
 *
 * 팬용 내 멤버십 관리 페이지 (`/memberships`).
 * 가입 중인 멤버십 목록, 월 구독 합계, 상태·검색 필터 및 CSV 원장 저장을 제공한다.
 */
// 수익화 i18n 네임스페이스는 셸 번들에서 분리됨 — 페이지 평가 시점에 동기 등록한다.
import { QueryInput } from "@/shared/components/QueryInput";
import "../../monetization-i18n";
import { ChevronDown, Crown, FileSpreadsheet, LogIn, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useI18n, useT } from "@/shared/lib/i18n";
import { defineBilingualText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { cn } from "@/shared/lib/utils";
import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LoadingState } from "@/shared/components/LoadingState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { formatMembershipKrw, type MembershipSubscription, type SubscriptionStatus } from "../models/membership-model";
import { listSubscriptionsByMember, subscribeMembershipStore } from "../models/membership-store";
import { MyMembershipCard } from "../components/MyMembershipCard";
import { CreatorMonetizationNav } from "../../components/CreatorMonetizationNav";
import { buildMyMembershipsCsv } from "./membership-subscriptions-csv";

const BROWSE_CTA = defineBilingualText("myMembershipsPage", "browseCta", "멤버십 작품 찾아보기", "Browse membership titles");
const MY_MEMBERSHIPS_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["my-memberships"];
export type MembershipListStatusFilter = "all" | SubscriptionStatus;

function parseStatusFilter(raw: string | null): MembershipListStatusFilter {
  return raw === "active" || raw === "cancelled" || raw === "expired" ? raw : "all";
}

export function MyMembershipsPage() {
  const t = useT();
  const bt = useBilingual("domains.monetization.MyMembershipsPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = parseStatusFilter(searchParams.get("status"));
  const searchQuery = searchParams.get("q") ?? "";

  const { data: session, ready, status } = useSession();
  const { isExpert } = useStudioUiExperienceLevel();
  const [hudOpen, setHudOpen] = useState(isExpert);
  const [subscriptions, setSubscriptions] = useState<readonly MembershipSubscription[]>([]);

  useEffect(() => {
    setHudOpen(isExpert);
  }, [isExpert]);

  const memberId = session?.user.id ?? null;
  const authenticated = ready && status === "authenticated" && Boolean(memberId);

  const refresh = useCallback(() => {
    if (memberId) setSubscriptions(listSubscriptionsByMember(memberId));
  }, [memberId]);

  useEffect(() => {
    refresh();
    return subscribeMembershipStore(refresh);
  }, [refresh]);

  useDocumentTitle(t("membership.myPage.documentTitle"));

  const summary = useMemo(() => {
    const active = subscriptions.filter((sub) => sub.status === "active");
    const monthlySpend = active.reduce((sum, sub) => sum + sub.monthlyPriceKrw, 0);
    return {
      total: subscriptions.length,
      activeCount: active.length,
      cancelledCount: subscriptions.filter((sub) => sub.status === "cancelled").length,
      expiredCount: subscriptions.filter((sub) => sub.status === "expired").length,
      monthlySpend,
    };
  }, [subscriptions]);

  const filteredSubscriptions = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return subscriptions.filter((sub) => {
      if (statusFilter !== "all" && sub.status !== statusFilter) return false;
      if (needle && !`${sub.creatorId} ${sub.tierId} ${sub.id}`.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [searchQuery, statusFilter, subscriptions]);

  const updateFilter = (key: "status" | "q", value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const handleExportCsv = () => {
    if (filteredSubscriptions.length === 0) return;
    const csv = buildMyMembershipsCsv(filteredSubscriptions, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-memberships-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  if (!ready) {
    return (
      <Container className="py-16">
        <LoadingState label={t("membership.myPage.loading")} />
      </Container>
    );
  }

  const heroChips = MY_MEMBERSHIPS_HERO.chips.map((chip) => ({
    label: bt(chip.labelKo, chip.labelEn),
    value: bt(chip.valueKo, chip.valueEn),
  }));

  if (!authenticated) {
    return (
      <Container className="py-4 sm:py-6 [word-break:keep-all]">
        <SceneHead
          scene="relay"
          size="strip"
          title={t("membership.myPage.title")}
          corner={<CreatorMonetizationNav current="/memberships" />}
          action={{ label: t("membership.myPage.login"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "my-memberships", mode: "login" }) }}
        />
        <StatePicture className="mt-8" art="key" title={bt("로그인하면 내 구독이 보여요", "Sign in to see your subscriptions")} />
        <AtelierPageVisualHero
          testId="my-memberships-visual-hero"
          imageSrc={MY_MEMBERSHIPS_HERO.src}
          imageAlt={bt(MY_MEMBERSHIPS_HERO.altKo, MY_MEMBERSHIPS_HERO.altEn)}
          eyebrow={bt(MY_MEMBERSHIPS_HERO.eyebrowKo, MY_MEMBERSHIPS_HERO.eyebrowEn)}
          title={bt(MY_MEMBERSHIPS_HERO.titleKo, MY_MEMBERSHIPS_HERO.titleEn)}
          subtitle={bt(MY_MEMBERSHIPS_HERO.subtitleKo, MY_MEMBERSHIPS_HERO.subtitleEn)}
          chips={heroChips}
          disclosureLabel={bt("이용·로그인 안내", "Sign-in guide")}
          disclosureCount={1}
        >
          <p className="m-0">{t("membership.myPage.loginRequired")}</p>
        </AtelierPageVisualHero>
      </Container>
    );
  }

  const membershipsVisualHero = (
    <AtelierPageVisualHero
      testId="my-memberships-visual-hero"
      imageSrc={MY_MEMBERSHIPS_HERO.src}
      imageAlt={bt(MY_MEMBERSHIPS_HERO.altKo, MY_MEMBERSHIPS_HERO.altEn)}
      eyebrow={bt(MY_MEMBERSHIPS_HERO.eyebrowKo, MY_MEMBERSHIPS_HERO.eyebrowEn)}
      title={bt(MY_MEMBERSHIPS_HERO.titleKo, MY_MEMBERSHIPS_HERO.titleEn)}
      subtitle={bt(MY_MEMBERSHIPS_HERO.subtitleKo, MY_MEMBERSHIPS_HERO.subtitleEn)}
      chips={heroChips}
      disclosureLabel={bt("구독·결제 안내", "Subscription & billing guide")}
      disclosureCount={1}
    >
      <p className="m-0">{t("membership.myPage.subtitle")}</p>
    </AtelierPageVisualHero>
  );

  return (
    <Container className="py-4 sm:py-6 [word-break:keep-all]">
      <SceneHead
        scene="relay"
        size="strip"
        title={t("membership.myPage.title")}
        corner={<CreatorMonetizationNav current="/memberships" />}
        moreLabel={bt("더보기", "More")}
        more={subscriptions.length > 0
          ? [{ id: "export-csv", label: bt("CSV 받기", "Download CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv, disabled: filteredSubscriptions.length === 0 }]
          : []}
      />

      {subscriptions.length === 0 ? (
        <>
          <div className="mt-5">{membershipsVisualHero}</div>
          <ActionableEmptyState
            art="generic"
            className="mt-6"
            icon={Crown}
            title={t("membership.myPage.emptyTitle")}
            description={t("membership.myPage.emptyBody")}
            primary={{ href: "/discover", label: t(BROWSE_CTA) }}
          />
        </>
      ) : (
        <div className="mt-5 space-y-4">
          <div
            data-testid="my-memberships-summary"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel/60 p-4"
          >
            <div>
              <p className="text-xs font-semibold text-fg-3">
                {bt("월 정기 후원 합계 (유효 구독 기준)", "Active monthly recurring total")}
              </p>
              <p className="mt-1 text-xl font-bold tabular-nums text-fg">
                {isKo
                  ? formatMembershipKrw(summary.monthlySpend)
                  : `${summary.monthlySpend.toLocaleString("en-US")} KRW`}
              </p>
            </div>
            <p className="text-xs tabular-nums text-fg-2">
              {bt(
                `구독 중 ${summary.activeCount}건 · 해지 예정 ${summary.cancelledCount}건 · 만료 ${summary.expiredCount}건`,
                `Active ${summary.activeCount} · Cancelled ${summary.cancelledCount} · Expired ${summary.expiredCount}`,
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label={bt("구독 상태 필터", "Filter by subscription status")} className="flex flex-wrap gap-1.5">
              {([
                ["all", `${bt("전체", "All")} (${summary.total})`],
                ["active", `${bt("구독 중", "Active")} (${summary.activeCount})`],
                ["cancelled", `${bt("해지됨", "Cancelled")} (${summary.cancelledCount})`],
                ["expired", `${bt("만료됨", "Expired")} (${summary.expiredCount})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  data-testid={`my-memberships-filter-${key}`}
                  aria-pressed={statusFilter === key}
                  onClick={() => updateFilter("status", key)}
                  className={cn(
                    "min-h-11 rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    statusFilter === key
                      ? "border-accent/60 bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:border-accent/45",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
              <QueryInput
                type="search"
                data-testid="my-memberships-search"
                value={searchQuery}
                onChange={(event) => updateFilter("q", event.target.value)}
                placeholder={bt("창작자·후원 등급 이름 검색", "Search creator or tier name")}
                aria-label={bt("창작자·후원 등급 이름 검색", "Search creator or tier name")}
                className="min-h-11 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-xs text-fg"
              />
            </label>
          </div>

          {filteredSubscriptions.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line bg-panel/35 p-8 text-center text-sm text-fg-3">
              {bt("선택한 조건에 맞는 멤버십 구독이 없어요.", "No memberships match these filters.")}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredSubscriptions.map((subscription) => (
                <MyMembershipCard
                  key={subscription.id}
                  subscription={subscription}
                  onChanged={refresh}
                />
              ))}
            </div>
          )}

          <details
            data-testid="my-memberships-telemetry-disclosure"
            className="group/my-memberships-hud rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
            open={hudOpen}
            onToggle={(e) => setHudOpen(e.currentTarget.open)}
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <span className="tabular-nums">
                {bt("멤버십 상태 분포 · 오디오 요약", "Membership status split & audio summary")}
              </span>
              <ChevronDown
                size={15}
                aria-hidden="true"
                className="shrink-0 text-fg-3 transition-transform duration-150 group-open/my-memberships-hud:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div data-page-extras-panel="" className="border-t border-line/70 py-3">
              <SurfaceTelemetryAudioHud
                testId="my-memberships-telemetry-hud"
                audioButtonTestId="my-memberships-audio-btn"
                active={hudOpen}
                locale={isKo ? "ko" : "en"}
                title={bt("멤버십 상태 분포", "Membership status split")}
                summaryBadge={bt(`총 ${summary.total}건`, `${summary.total} total`)}
                segments={[
                  { id: "active", label: bt("유효 구독", "Active subs"), value: summary.activeCount, tone: "good" },
                  { id: "cancelled", label: bt("해지 대기", "Cancelling"), value: summary.cancelledCount, tone: "warn" },
                  { id: "expired", label: bt("만료 이력", "Expired"), value: summary.expiredCount, tone: "muted" },
                ]}
              />
            </div>
          </details>

          <div className="mt-5">{membershipsVisualHero}</div>
        </div>
      )}
    </Container>
  );
}
