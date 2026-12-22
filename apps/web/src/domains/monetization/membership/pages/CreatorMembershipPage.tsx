/**
 * CreatorMembershipPage.tsx
 *
 * 창작자용 멤버십 관리 페이지 (`/creator/membership`).
 * 티어 생성·수정, 멤버 수, 월·연간 recurring 수익 추정치, 상태·검색 필터 및 CSV 저장을 제공한다.
 */
// 수익화 i18n 네임스페이스는 셸 번들에서 분리됨 — 페이지 평가 시점에 동기 등록한다.
import "../../monetization-i18n";
import { ChevronDown, Crown, Eye, FileSpreadsheet, Pencil, Plus, Search, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useInRouterContext, useNavigate } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useI18n, useT } from "@/shared/lib/i18n";
import { defineBilingualText } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LoadingState } from "@/shared/components/LoadingState";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { Container } from "@/shared/components/section";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import {
  formatMembershipKrw,
  sumMonthlyRecurring,
  type MembershipTier,
} from "../models/membership-model";
import {
  listTiersByCreator,
  subscribeMembershipStore,
} from "../models/membership-store";
import { MembershipTierEditor } from "../components/MembershipTierEditor";
import { MembershipTierCard } from "../components/MembershipTierCard";
import { MembershipTierVisualLadder } from "../components/MembershipTierVisualLadder";
import { buildCreatorMembershipTiersCsv } from "../models/membership-tiers-csv";
import { CreatorMonetizationNav } from "../../components/CreatorMonetizationNav";

const REVENUE_CTA = defineBilingualText(
  "creatorMembershipPage",
  "revenueCta",
  "수익 대시보드",
  "Revenue dashboard",
);

export type CreatorTierStatusFilter = "all" | "active" | "paused";

function RouterSyncedMembershipPage() {
  const navigate = useNavigate();
  const routerReplace = (url: string) => navigate(url, { replace: true });
  return <CreatorMembershipPageContent routerReplace={routerReplace} />;
}

export function CreatorMembershipPage() {
  return useInRouterContext() ? (
    <RouterSyncedMembershipPage />
  ) : (
    <CreatorMembershipPageContent routerReplace={null} />
  );
}

function CreatorMembershipPageContent({
  routerReplace,
}: Readonly<{
  routerReplace: ((url: string) => void) | null;
}>) {
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const { data: session, ready, status } = useSession();
  const [tiers, setTiers] = useState<readonly MembershipTier[]>([]);
  const [showEditor, setShowEditor] = useState(false);
  const [editingTier, setEditingTier] = useState<MembershipTier | null>(null);
  const [tierFilter, setTierFilter] = useState<CreatorTierStatusFilter>(() => {
    if (typeof window === "undefined") return "all";
    const raw = new URLSearchParams(window.location.search).get("tierStatus");
    return raw === "active" || raw === "paused" ? raw : "all";
  });
  const [tierQuery, setTierQuery] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("tierQ") ?? "",
  );

  const syncWindowUrl = (nextStatus: CreatorTierStatusFilter, nextQ: string) => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (nextStatus === "all") params.delete("tierStatus");
    else params.set("tierStatus", nextStatus);
    if (!nextQ.trim()) params.delete("tierQ");
    else params.set("tierQ", nextQ);
    const search = params.toString() ? `?${params.toString()}` : "";
    const targetUrl = `${window.location.pathname}${search}${window.location.hash}`;
    if (routerReplace) {
      routerReplace(targetUrl);
    } else {
      window.history.replaceState(window.history.state, "", targetUrl);
    }
  };

  const filteredTiers = useMemo(() => {
    const needle = tierQuery.trim().toLowerCase();
    return tiers.filter((tier) => {
      if (tierFilter === "active" && !tier.isActive) return false;
      if (tierFilter === "paused" && tier.isActive) return false;
      if (needle && !`${tier.name} ${tier.description} ${tier.id}`.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [tierFilter, tierQuery, tiers]);

  const creatorId = session?.user.id ?? null;
  const authenticated = ready && status === "authenticated" && Boolean(creatorId);

  const refresh = useCallback(() => {
    if (creatorId) setTiers(listTiersByCreator(creatorId));
  }, [creatorId]);

  useEffect(() => {
    refresh();
    return subscribeMembershipStore(refresh);
  }, [refresh]);

  useDocumentTitle(t("membership.creatorPage.documentTitle"));

  const handleSaved = () => {
    setShowEditor(false);
    setEditingTier(null);
    refresh();
  };

  const handleExportCsv = () => {
    if (filteredTiers.length === 0) return;
    const csv = buildCreatorMembershipTiersCsv(filteredTiers, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `creator-membership-tiers-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  if (!ready) {
    return (
      <Container className="py-16">
        <LoadingState label={t("membership.creatorPage.loading")} />
      </Container>
    );
  }

  if (!authenticated) {
    return (
      <Container className="py-10 [word-break:keep-all]">
        <header className="mb-4 flex items-center gap-2">
          <Crown className="h-6 w-6 text-accent" aria-hidden />
          <h1 className="m-0 text-2xl font-bold text-fg">{t("membership.creatorPage.title")}</h1>
        </header>
        <AtelierPageVisualHero
          imageSrc="/brand/atelier-page-heroes/hero-creator-membership.webp"
          imageAlt={pickLang(
            "팬 후원 등급 카드와 정기 수익 흐름을 한눈에 정리한 창작자 멤버십 일러스트",
            "Illustration of creator membership tier cards and monthly recurring revenue overview",
          )}
          eyebrow={pickLang("창작자 후원 · 정기 멤버십", "Creator membership · recurring")}
          title={pickLang("후원 등급 한눈에 관리", "Manage supporter tiers clearly")}
          subtitle={pickLang(
            "팬 후원 등급을 만들고 월 정기 수익을 바로 확인해요.",
            "Create fan supporter tiers and track monthly recurring revenue at a glance.",
          )}
          chips={[
            { label: pickLang("용도", "Purpose"), value: pickLang("팬 후원", "Fan support") },
            { label: pickLang("정기 수익", "Recurring"), value: pickLang("월 단위", "Monthly") },
          ]}
          primaryAction={
            <button
              type="button"
              onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "creator-membership", mode: "login" })}
              className={cn(buttonClass({ variant: "solid" }), "min-h-11")}
            >
              {t("membership.creatorPage.login")}
            </button>
          }
          disclosureLabel={pickLang("이용·로그인 안내", "Sign-in guide")}
          disclosureCount={1}
        >
          <p className="m-0">{t("membership.creatorPage.loginRequired")}</p>
        </AtelierPageVisualHero>
        <SiteDisclosure title={pickLang("수익화 메뉴", "Monetization menu")} className="mt-5">
          <CreatorMonetizationNav current="/creator/membership" />
        </SiteDisclosure>
      </Container>
    );
  }

  const monthlyRecurring = sumMonthlyRecurring(tiers);
  const annualRecurring = monthlyRecurring * 12;
  const totalMembers = tiers.reduce((sum, tier) => sum + tier.memberCount, 0);
  const formattedMonthly = isKo
    ? formatMembershipKrw(monthlyRecurring)
    : `${monthlyRecurring.toLocaleString("en-US")} KRW`;

  return (
    <Container className="space-y-5 py-8 [word-break:keep-all]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="m-0 flex items-center gap-2 text-2xl font-bold text-fg">
          <Crown className="h-6 w-6 text-accent" aria-hidden />
          {t("membership.creatorPage.title")}
        </h1>
        <div className="flex flex-wrap gap-2">
          {tiers.length > 0 && (
            <button
              type="button"
              data-testid="creator-membership-export-csv"
              disabled={filteredTiers.length === 0}
              onClick={handleExportCsv}
              className={cn(buttonClass({ variant: "outline" }), "min-h-11 gap-1.5 text-xs")}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden />
              {pickLang("후원 등급 내역 CSV 저장", "Export tiers CSV")}
            </button>
          )}
          <a href="/creator/revenue" className={cn(buttonClass({ variant: "ghost" }), "min-h-11")}>
            {t(REVENUE_CTA)}
          </a>
          <a href="/membership" data-testid="creator-membership-platform-link" className={cn(buttonClass({ variant: "outline" }), "min-h-11 text-xs")}>
            {pickLang("플랫폼 작업 등급(Free~Team) · AI 크레딧", "Platform plans (Free–Team)")}
          </a>
          <button
            type="button"
            onClick={() => { setEditingTier(null); setShowEditor((v) => !v); }}
            className={cn(buttonClass({ variant: "solid" }), "min-h-11 gap-1.5")}
          >
            <Plus className="h-4 w-4" aria-hidden />
            {t("membership.creatorPage.newTier")}
          </button>
        </div>
      </header>

      <AtelierPageVisualHero
        imageSrc="/brand/atelier-page-heroes/hero-creator-membership.webp"
        imageAlt={pickLang(
          "팬 후원 등급 카드와 정기 수익 흐름을 한눈에 정리한 창작자 멤버십 일러스트",
          "Illustration of creator membership tier cards and monthly recurring revenue overview",
        )}
        eyebrow={pickLang("창작자 후원 · 정기 멤버십", "Creator membership · recurring")}
        title={pickLang("후원 등급 한눈에 관리", "Manage supporter tiers clearly")}
        subtitle={pickLang(
          "팬 후원 등급을 만들고 월 정기 수익을 바로 확인해요.",
          "Create fan supporter tiers and track monthly recurring revenue at a glance.",
        )}
        chips={
          tiers.length > 0
            ? [
                { label: t("membership.creatorPage.statTiers"), value: String(tiers.length) },
                { label: t("membership.creatorPage.statMembers"), value: String(totalMembers) },
                { label: t("membership.creatorPage.statMonthly"), value: formattedMonthly },
              ]
            : [
                { label: t("membership.creatorPage.statTiers"), value: "0" },
                { label: pickLang("상태", "Status"), value: pickLang("준비 중", "Draft") },
              ]
        }
        disclosureLabel={pickLang("운영·연간 환산 수익 안내", "Guide & annualized projection")}
        disclosureCount={tiers.length > 0 ? 2 : 1}
      >
        <p className="m-0">{t("membership.creatorPage.subtitle")}</p>
        {tiers.length > 0 && (
          <p data-testid="creator-membership-annual-projection" className="m-0 font-semibold tabular-nums text-fg">
            {pickLang(
              `연간 환산 약 ${formatMembershipKrw(annualRecurring)}`,
              `Annualized ~${annualRecurring.toLocaleString("en-US")} KRW`,
            )}
          </p>
        )}
      </AtelierPageVisualHero>

      {tiers.length > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
            <Eye className="h-4 w-4 text-accent" aria-hidden />
            {t("membership.creatorPage.statusActive", { count: tiers.filter((tier) => tier.isActive).length })}
          </span>
          <a href="#creator-membership-preview" className="inline-flex min-h-11 items-center rounded-lg px-2 font-semibold text-accent hover:underline">
            {t("membership.creatorPage.previewTitle")}
          </a>
        </div>
      )}

      {showEditor && creatorId && (
        <div className="mt-6">
          <MembershipTierEditor
            creatorId={creatorId}
            editingTier={editingTier}
            onSaved={handleSaved}
            onCancel={() => { setShowEditor(false); setEditingTier(null); }}
          />
        </div>
      )}

      <section aria-label={t("membership.creatorPage.tierList")} className="mt-6 space-y-4">
        {tiers.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label={pickLang("후원 등급 상태 필터", "Tier status filter")} className="flex flex-wrap gap-1.5">
              {([
                ["all", pickLang("전체", "All")],
                ["active", pickLang("공개 중", "Active")],
                ["paused", pickLang("비공개", "Paused")],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  data-testid={`creator-tier-filter-${key}`}
                  aria-pressed={tierFilter === key}
                  onClick={() => {
                    setTierFilter(key);
                    syncWindowUrl(key, tierQuery);
                  }}
                  className={cn(
                    "min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors",
                    tierFilter === key
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg-2 hover:border-accent/45",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
              <input
                type="search"
                data-testid="creator-tier-search"
                value={tierQuery}
                onChange={(event) => {
                  const next = event.target.value;
                  setTierQuery(next);
                  syncWindowUrl(tierFilter, next);
                }}
                placeholder={pickLang("후원 등급 이름·설명 검색", "Search tier name or description")}
                aria-label={pickLang("후원 등급 이름·설명 검색", "Search tier name or description")}
                className="min-h-11 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-xs text-fg"
              />
            </label>
          </div>
        )}

        {tiers.length === 0 && !showEditor ? (
          <div className="rounded-2xl border border-dashed border-line p-10 text-center">
            <Users className="mx-auto h-8 w-8 text-fg-3/50" aria-hidden />
            <p className="mt-2 text-sm font-semibold text-fg">{t("membership.creatorPage.emptyTitle")}</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-fg-3">
              {t("membership.creatorPage.emptyBody")}
            </p>
            <button
              type="button"
              onClick={() => { setEditingTier(null); setShowEditor(true); }}
              className={cn(buttonClass({ variant: "solid", size: "sm" }), "mt-4 min-h-11 gap-1.5")}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t("membership.creatorPage.newTier")}
            </button>
          </div>
        ) : filteredTiers.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-fg-3">
            {pickLang("선택한 조건에 맞는 후원 등급이 없어요.", "No tiers match these filters.")}
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredTiers.map((tier, index) => {
              const isEditing = showEditor && editingTier?.id === tier.id;
              return (
                <MembershipTierCard
                  key={tier.id}
                  tier={tier}
                  index={index}
                  highlighted={isEditing}
                  footer={
                    <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
                      <span className="flex items-center gap-1 text-xs tabular-nums text-fg-3">
                        <Users className="h-3.5 w-3.5" aria-hidden />
                        {t("membership.creatorPage.tierMembers", { count: tier.memberCount })}
                      </span>
                      {isEditing ? (
                        <span className="rounded-full bg-accent/15 px-2.5 py-1 text-xs font-semibold text-accent">
                          {t("membership.creatorPage.editingNow")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { setEditingTier(tier); setShowEditor(true); }}
                          className={cn(buttonClass({ variant: "outline", size: "sm" }), "min-h-11 gap-1.5")}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                          {t("membership.creatorPage.edit")}
                        </button>
                      )}
                    </div>
                  }
                />
              );
            })}
          </div>
        )}
      </section>

      {tiers.length > 0 && (
        <details className="group rounded-2xl border border-line bg-panel/60 px-3 py-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span>
              {pickLang("후원 등급 계단 · 수익 분포 도식", "Supporter tier staircase & contribution map")}
            </span>
            <ChevronDown
              size={15}
              aria-hidden="true"
              className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="border-t border-line/70 pb-3">
            <MembershipTierVisualLadder
              tiers={tiers}
              monthlyRecurring={monthlyRecurring}
              isKo={isKo}
            />
          </div>
        </details>
      )}

      {tiers.length > 0 && (
        <section id="creator-membership-preview" aria-label={t("membership.creatorPage.previewTitle")} className="mt-6 scroll-mt-24">
          <details className="group rounded-2xl border border-line bg-card px-4 py-1">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <span className="inline-flex items-center gap-2">
                <Eye className="h-4 w-4 text-accent" aria-hidden />
                {t("membership.creatorPage.previewTitle")}
              </span>
              <ChevronDown
                size={15}
                aria-hidden="true"
                className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="border-t border-line/70 py-4">
              <p className="m-0 text-sm text-fg-3">{t("membership.creatorPage.previewBody")}</p>
              {tiers.some((tier) => tier.isActive) ? (
                <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {tiers
                    .filter((tier) => tier.isActive)
                    .map((tier, index) => (
                      <MembershipTierCard key={tier.id} tier={tier} index={index} />
                    ))}
                </div>
              ) : (
                <p className="mb-0 mt-4 rounded-2xl border border-dashed border-line p-6 text-center text-sm text-fg-3">
                  {t("membership.creatorPage.previewEmpty")}
                </p>
              )}
            </div>
          </details>
        </section>
      )}
      <SiteDisclosure title={pickLang("수익화 메뉴", "Monetization menu")} className="mt-5">
        <CreatorMonetizationNav current="/creator/membership" />
      </SiteDisclosure>
    </Container>
  );
}
