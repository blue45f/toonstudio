/**
 * 에셋 포인트 지갑 — account 하위의 잔액·내역·적립 안내 화면.
 */

import { QueryInput } from "@/shared/components/QueryInput";
import {
  ArrowRight,
  CalendarClock,
  Coins,
  Compass,
  FileSpreadsheet,
  History,
  Info,
  LogIn,
  Search,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import { ATELIER_CLARITY_PAGE_HEROES_24 } from "@/shared/audio/atelier-clarity-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";
import { useApp } from "@/shared/lib/store";

import { ASSET_POINT_EARN_RULES } from "./asset-points-policy";
import {
  countEarnsToday,
  ownedResourceIds,
  sortEventsNewestFirst,
  summarizeAssetPoints,
  type AssetPointEventKind,
} from "./asset-points-ledger";
import { buildAssetPointsLedgerCsv, formatAssetPointEventLabel } from "./asset-points-ledger-csv";
import { useAssetPointsStore, useCurrentOwnerAssetPointEvents } from "./asset-points-store";
import { awardDailyLoginBonus } from "./asset-points-triggers";
import { WalletPointsFlowVisualHud } from "./WalletPointsFlowVisualHud";

import { SceneHead } from "@/shared/components/scene/SceneHead";

const HISTORY_LIMIT = 20;

export type WalletHistoryFilter = "all" | AssetPointEventKind;

function parseHistoryFilter(raw: string | null): WalletHistoryFilter {
  return raw === "earn" || raw === "spend" || raw === "spend_refund" ? raw : "all";
}

export function AssetPointsWalletPage() {
  const t = useBilingual("AssetPointsWalletPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang === "ko";
  const locale = isKo ? "ko-KR" : "en-US";
  const number = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const userId = useApp((state) => state.userId);
  const [searchParams, setSearchParams] = useSearchParams();
  const historyFilter = parseHistoryFilter(searchParams.get("kind"));
  const historyQuery = searchParams.get("q") ?? "";

  const events = useCurrentOwnerAssetPointEvents();
  const claimUnownedEvents = useAssetPointsStore((state) => state.claimUnownedEvents);
  const [loginBonusPoints, setLoginBonusPoints] = useState<number | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const claimedForUserRef = useRef<string | null>(null);

  const hydrated = useSyncExternalStore(
    (cb) => useAssetPointsStore.persist.onFinishHydration(cb),
    () => useAssetPointsStore.persist.hasHydrated(),
    () => false,
  );

  useEffect(() => {
    if (hydrated && userId) claimUnownedEvents(userId);
  }, [hydrated, userId, claimUnownedEvents]);

  useEffect(() => {
    if (!hydrated || !userId || claimedForUserRef.current === userId) return;
    claimedForUserRef.current = userId;
    const result = awardDailyLoginBonus();
    if (result.granted) setLoginBonusPoints(result.points);
  }, [hydrated, userId]);

  const summary = useMemo(() => summarizeAssetPoints(events, new Date()), [events]);
  const sortedEvents = useMemo(() => sortEventsNewestFirst(events), [events]);
  const filteredHistory = useMemo(() => {
    const needle = historyQuery.trim().toLowerCase();
    return sortedEvents.filter((event) => {
      if (historyFilter !== "all" && event.kind !== historyFilter) return false;
      if (!needle) return true;
      const label = formatAssetPointEventLabel(event, t).toLowerCase();
      return `${label} ${event.resourceName ?? ""} ${event.activityKey ?? ""}`
        .toLowerCase()
        .includes(needle);
    });
  }, [historyFilter, historyQuery, sortedEvents, t]);
  const visibleHistory = useMemo(
    () => (showAllHistory ? filteredHistory : filteredHistory.slice(0, HISTORY_LIMIT)),
    [filteredHistory, showAllHistory],
  );

  const ownedSpends = useMemo(() => {
    const owned = ownedResourceIds(events);
    return sortEventsNewestFirst(
      events.filter(
        (event) => event.kind === "spend" && event.resourceId && owned.has(event.resourceId),
      ),
    );
  }, [events]);

  const updateHistoryParams = (patch: { kind?: WalletHistoryFilter; q?: string }) => {
    const next = new URLSearchParams(searchParams);
    const nextKind = patch.kind ?? historyFilter;
    const nextQ = patch.q ?? historyQuery;
    if (nextKind === "all") next.delete("kind");
    else next.set("kind", nextKind);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    setSearchParams(next, { replace: true });
  };

  const handleExportCsv = () => {
    if (filteredHistory.length === 0) return;
    const csv = buildAssetPointsLedgerCsv(filteredHistory, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-points-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  if (!userId) {
    const liveRules = Object.values(ASSET_POINT_EARN_RULES).filter((rule) => rule.status === "live");
    return (
      <Container size="wide" className="py-4 sm:py-6">
        <div data-own-control-size="" className="space-y-5 [word-break:keep-all]">
          <SceneHead scene="chest" size="strip" title={t("조개", "Shells")} titleId="points-title"
            action={{ label: t("로그인", "Sign in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "asset-points-wallet", mode: "login" }) }} />
          <StatePicture className="mt-8" art="key" title={t("로그인하면 모은 조개가 보여요", "Sign in to see your shells")} />
          <AtelierPageVisualHero
            imageSrc={ATELIER_CLARITY_PAGE_HEROES_24["points-ledger-clarity"].src}
            imageAlt={t(ATELIER_CLARITY_PAGE_HEROES_24["points-ledger-clarity"].altKo, ATELIER_CLARITY_PAGE_HEROES_24["points-ledger-clarity"].altEn)}
            eyebrow={t("조개 지갑", "Shells wallet")}
            title={t("쌓은 조개로 소재 교환", "Trade earned shells for assets")}
            subtitle={t("로그인하면 오늘의 보너스부터 쌓여 마켓 브러시·배경과 바꿀 수 있어요.", "Sign in to earn today's bonus and swap shells for market brushes and backgrounds.")}
            chips={[
              { label: t("유효기간", "Validity"), value: t("365일", "365d") },
              { label: t("적립 경로", "Earn rules"), value: `${liveRules.length}${t("종", "")}` },
            ]}
            disclosureLabel={t("포인트로 할 수 있는 일", "What points do")}
            disclosureCount={3}
          >
            <ul className="m-0 list-none space-y-2 p-0 text-sm leading-6 text-fg-2">
              <li className="flex gap-2">
                <Coins size={16} className="mt-1 shrink-0 text-accent" aria-hidden />
                {t("쌓은 포인트는 마켓에서 브러시나 배경 같은 소재로 바꿀 수 있어요.", "Exchange earned points for market assets such as brushes and materials.")}
              </li>
              <li className="flex gap-2">
                <Compass size={16} className="mt-1 shrink-0 text-accent" aria-hidden />
                {t("로그인하면 오늘의 보너스부터 자동 적립돼요. 작품 활동으로도 쌓여요.", "Signing in grants today's bonus automatically, and creating earns more.")}
              </li>
              <li className="flex gap-2">
                <Info size={16} className="mt-1 shrink-0 text-accent" aria-hidden />
                {t("포인트는 현금이 아니며 충전할 수 없어요. 지급일로부터 365일 동안 유효하며, 만료가 가까운 포인트부터 자동 차감돼요.", "Points are not cash and cannot be purchased. They stay valid for 365 days and spend oldest-expiring first.")}
              </li>
            </ul>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {liveRules.map((rule) => (
                <span
                  key={rule.key}
                  className="inline-flex items-center rounded-full border border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-fg-2 tabular-nums"
                >
                  {t(rule.labelKo, rule.labelEn)} +{rule.points}P
                </span>
              ))}
            </div>
          </AtelierPageVisualHero>
        </div>
      </Container>
    );
  }

  if (userId && !hydrated) {
    return (
      <Container size="prose" className="py-10 sm:py-16">
        <div aria-busy="true">
          <div className="skeleton h-4 w-28 rounded" aria-hidden />
          <div className="skeleton mt-3 h-9 w-52 rounded-lg" aria-hidden />
          <div className="skeleton mt-6 h-32 rounded-3xl" aria-hidden />
          <p role="status" className="mt-4 text-sm text-fg-2">
            {t("포인트 적립·사용 내역을 불러오는 중이에요…", "Loading your points history…")}
          </p>
        </div>
      </Container>
    );
  }

  return (
    <Container size="wide" className="py-4 sm:py-6">
      <div data-own-control-size="" className="[word-break:keep-all]">
        <SceneHead scene="scales" size="strip" title={t("조개", "Shells")} titleId="points-title"
          action={{ label: t("모으기", "Earn"), icon: Compass, to: "/studio" }} />

        <div className="mt-5">
          <AtelierPageVisualHero
            imageSrc={ATELIER_CLARITY_PAGE_HEROES_24["points-ledger-clarity"].src}
            imageAlt={t(ATELIER_CLARITY_PAGE_HEROES_24["points-ledger-clarity"].altKo, ATELIER_CLARITY_PAGE_HEROES_24["points-ledger-clarity"].altEn)}
            eyebrow={t("조개 지갑", "Shells wallet")}
            title={t("쌓은 조개로 소재 교환", "Trade earned shells for assets")}
            subtitle={t("잔액과 만료 일정을 확인하고 마켓 브러시·배경으로 바꿔요.", "Check your balance and expiry, then swap for market brushes and backgrounds.")}
            chips={[
              { label: t("사용 가능", "Available"), value: `${number.format(summary.balance)}P` },
              { label: t("30일 만료", "30-day expiry"), value: `${number.format(summary.expiringSoonPoints)}P` },
              { label: t("교환 소재", "Assets"), value: `${number.format(ownedSpends.length)}${t("개", "")}` },
            ]}
            disclosureLabel={t("포인트 유효기간(365일) · 차감 규칙 안내", "365-day validity & FIFO deduction rules")}
            disclosureCount={2}
          >
            <p className="text-xs leading-6 text-fg-3">{t("포인트는 현금이 아니에요 · 충전·환전·양도 불가", "Points aren't cash · no top-up, cash-out, or transfer")}</p>
            <p className="text-xs leading-6 text-fg-3">
              {t(
                "현금성 재화가 아니므로 충전·환전·양도·환불되지 않으며, 지급 후 365일 유효·만료 임박순으로 차감돼요.",
                "Non-cash reward: no top-up, cash-out, transfer, or refund; valid 365 days and deducted earliest-expiry first.",
              )}
            </p>
          </AtelierPageVisualHero>
        </div>

        {loginBonusPoints !== null ? (
          <div
            role="status"
            className="mt-6 flex items-center gap-2 rounded-2xl border border-good/30 bg-good/5 p-4 text-sm font-semibold text-fg"
          >
            <Compass size={16} className="text-good" aria-hidden />
            {t(
              `오늘의 로그인 보너스 +${loginBonusPoints}P가 적립됐어요.`,
              `Today's login bonus +${loginBonusPoints}P has been added.`,
            )}
          </div>
        ) : null}

        <PageExtra>
          <WalletPointsFlowVisualHud
            balance={summary.balance}
            lifetimeEarned={summary.lifetimeEarned}
            lifetimeSpent={summary.lifetimeSpent}
            expiringSoon={summary.expiringSoonPoints}
            ownedCount={ownedSpends.length}
          />
        </PageExtra>

        <section
          aria-label={t("지갑 구분 요약", "Wallet distinction summary")}
          className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <div className="min-w-0 rounded-2xl border border-line bg-card p-4">
            <p className="text-sm font-bold text-fg [word-break:keep-all]">
              {t("소재 활동 포인트(조개)", "Asset activity points (Shells)")}
            </p>
            <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
              {t(
                "마켓 브러시·배경 교환용이에요. 이 기기 지갑에 저장되며 현금으로 충전·환전할 수 없어요.",
                "Used to exchange market brushes and backgrounds. Stored in this device wallet and not cash.",
              )}
            </p>
          </div>
          <div className="min-w-0 rounded-2xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-fg [word-break:keep-all]">
                {t("서버 활동 포인트", "Server activity points")}
              </p>
              <Link
                to="/membership/usage"
                className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-bold text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {t("이용 내역 열기", "Open usage log")}
                <ArrowRight size={13} aria-hidden />
              </Link>
            </div>
            <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
              {t(
                "작품 공개·댓글 같은 활동으로 쌓이며 서버 멤버십 지갑에 따로 기록돼요.",
                "Earned from publishing and comments, tracked separately in the server membership wallet.",
              )}
            </p>
          </div>
        </section>

        <section className="mt-6 grid gap-4 lg:grid-cols-3">
          <article className="rounded-3xl border border-line bg-panel p-6">
            <Wallet size={20} className="text-accent" aria-hidden />
            <p className="mt-4 text-xs font-bold text-fg-3">{t("사용 가능 포인트", "Available points")}</p>
            <p className="mt-1 text-3xl font-bold text-fg tabular-nums">
              {number.format(summary.balance)}
              <span className="ml-1 text-base font-bold text-fg-3">P</span>
            </p>
            <details className="mt-2 rounded-xl border border-line bg-card/60 px-3">
              <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-semibold text-fg-3 [&::-webkit-details-marker]:hidden">{t("누적 내역 보기", "Totals")}</summary>
              <p className="pb-2.5 text-xs text-fg-3 tabular-nums">
                {t(
                  `누적 적립 ${number.format(summary.lifetimeEarned)}P · 누적 사용 ${number.format(summary.lifetimeSpent)}P`,
                  `Lifetime earned ${number.format(summary.lifetimeEarned)}P · spent ${number.format(summary.lifetimeSpent)}P`,
                )}
              </p>
            </details>
          </article>

          <article className="rounded-3xl border border-line bg-panel p-6">
            <CalendarClock size={20} className="text-accent" aria-hidden />
            <p className="mt-4 text-xs font-bold text-fg-3">{t("만료 예정", "Expiring soon")}</p>
            <p className="mt-1 text-3xl font-bold text-fg tabular-nums">
              {number.format(summary.expiringSoonPoints)}
              <span className="ml-1 text-base font-bold text-fg-3">P</span>
            </p>
            <details className="mt-2 rounded-xl border border-line bg-card/60 px-3">
              <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-semibold text-fg-3 [&::-webkit-details-marker]:hidden">{t("만료 기준 보기", "Expiry details")}</summary>
              <p className="pb-2.5 text-xs leading-5 text-fg-3">
                {summary.nextExpiryAt
                  ? t(
                      `30일 안에 만료되는 포인트예요. 가장 빠른 만료: ${new Date(summary.nextExpiryAt).toLocaleDateString(locale)}`,
                      `Points expiring within 30 days. Earliest expiry: ${new Date(summary.nextExpiryAt).toLocaleDateString(locale)}`,
                    )
                  : t(
                      "30일 안에 만료되는 포인트가 없어요. 포인트는 지급일로부터 365일 동안 유효해요.",
                      "No points expire within 30 days. Points stay valid for 365 days from the grant date.",
                    )}
              </p>
            </details>
          </article>

          <article className="rounded-3xl border border-line bg-panel p-6">
            <ShoppingBag size={20} className="text-accent" aria-hidden />
            <p className="mt-4 text-xs font-bold text-fg-3">{t("포인트로 산 소재", "Assets bought with points")}</p>
            <p className="mt-1 text-3xl font-bold text-fg tabular-nums">
              {number.format(ownedSpends.length)}
              <span className="ml-1 text-base font-bold text-fg-3">{t("개", "")}</span>
            </p>
            <Link
              to="/market/library"
              className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {t("내 소재 관리", "My assets")}
              <ArrowRight size={14} aria-hidden />
            </Link>
          </article>
        </section>

        <section
          aria-label={t("다음 행동", "Next step")}
          className={`mt-6 flex flex-wrap items-center justify-between gap-3 rounded-3xl border p-5 ${
            summary.expiringSoonPoints > 0
              ? "border-warn/40 bg-warn/5"
              : "border-accent/30 bg-accent-soft/40"
          }`}
        >
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-fg tabular-nums">
              {summary.expiringSoonPoints > 0
                ? t(
                    `만료 예정 ${number.format(summary.expiringSoonPoints)}P부터 사용하세요`,
                    `Spend the ${number.format(summary.expiringSoonPoints)}P that expire soon first`,
                  )
                : summary.balance > 0
                  ? t(
                      `지금 ${number.format(summary.balance)}P로 소재를 교환할 수 있어요`,
                      `You can exchange ${number.format(summary.balance)}P for assets now`,
                    )
                  : t("아직 쓸 포인트가 없어요", "No points to spend yet")}
            </h2>
            <details className="mt-2 rounded-xl border border-line bg-card/60 px-3">
              <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">{t("사용 안내 보기", "Usage note")}</summary>
              <p className="pb-2.5 text-sm leading-6 text-fg-2">
                {summary.expiringSoonPoints > 0
                  ? t(
                      "포인트는 만료가 가까운 순서대로 차감돼요. 만료 전에 마켓 소재로 교환하세요.",
                      "Points closest to expiry are spent first. Exchange them for market assets before they lapse.",
                    )
                  : summary.balance > 0
                    ? t(
                        "마켓에서 포인트로 살 수 있는 소재를 확인하고, 산 소재는 내 소재에서 관리하세요.",
                        "Browse assets you can buy with points in the market, and manage purchases under My assets.",
                      )
                    : t(
                        "오늘의 로그인 보너스와 작품 활동으로 첫 포인트를 쌓을 수 있어요. 아래 적립 방법을 확인하세요.",
                        "Earn your first points with today's login bonus and creative activity. See how to earn below.",
                      )}
              </p>
            </details>
          </div>
          {summary.balance > 0 ? (
            <Link
              to="/market"
              className={buttonClass({
                className: "min-h-11 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              })}
            >
              {t("포인트로 살 소재 보기", "Browse assets to buy with points")}
              <ArrowRight size={15} aria-hidden />
            </Link>
          ) : (
            <a
              href="#points-earn"
              className={buttonClass({
                className: "min-h-11 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              })}
            >
              {t("포인트 쌓는 법 보기", "See how to earn")}
              <ArrowRight size={15} aria-hidden />
            </a>
          )}
        </section>

        <div className="mt-8 grid gap-5 lg:grid-cols-[1fr_1fr]">
          <section id="points-earn" aria-labelledby="points-earn-title" className="scroll-mt-24 rounded-3xl border border-line bg-panel p-6">
            <div className="flex items-center gap-2">
              <Coins size={18} className="text-accent" aria-hidden />
              <h2 id="points-earn-title" className="text-xl font-bold text-fg">{t("포인트 쌓는 법", "How to earn")}</h2>
            </div>
            <div className="mt-5 space-y-3">
              {Object.values(ASSET_POINT_EARN_RULES).map((rule) => {
                const usedToday = countEarnsToday(events, rule.key, new Date());
                const remaining = Math.max(0, rule.dailyLimit - usedToday);
                return (
                  <div key={rule.key} className="rounded-2xl border border-line bg-card/45 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-bold text-fg">{t(rule.labelKo, rule.labelEn)}</span>
                      <span className="text-xs font-bold text-accent tabular-nums">+{rule.points}P</span>
                    </div>
                    <details className="mt-1">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-semibold text-fg-3 [&::-webkit-details-marker]:hidden">{t("일일 한도 보기", "Daily limit")}</summary>
                      <p className="pb-1 text-xs text-fg-3 tabular-nums">
                        {rule.status === "live"
                          ? t(
                              `하루 ${rule.dailyLimit}회까지 · 오늘 ${remaining}회 남음`,
                              `Up to ${rule.dailyLimit} a day · ${remaining} left today`,
                            )
                          : t("연결 준비 중이에요.", "Coming soon.")}
                      </p>
                    </details>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 space-y-2">
              <details className="rounded-xl border border-line bg-card/60 px-3">
                <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-semibold text-fg-3 [&::-webkit-details-marker]:hidden">{t("활동 포인트 분리 안내", "Activity points note")}</summary>
                <p className="pb-2.5 text-xs leading-5 text-fg-3">
                  {t(
                    "작품 공개·댓글 같은 활동 포인트는 서버 멤버십 지갑에 따로 쌓여요.",
                    "Activity points for publishing and comments are tracked separately in the server membership wallet.",
                  )}
                </p>
              </details>
              <Link
                to="/membership/usage"
                className="inline-flex min-h-11 items-center rounded-lg px-1.5 text-xs font-bold text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {t("멤버십 이용 내역에서 보기", "See membership usage")}
              </Link>
            </div>
          </section>

          <section aria-labelledby="points-history-title" className="rounded-3xl border border-line bg-panel p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History size={18} className="text-accent" aria-hidden />
                <h2 id="points-history-title" className="text-xl font-bold text-fg">{t("적립·사용 내역", "History")}</h2>
              </div>
              {sortedEvents.length > 0 ? (
                <button
                  type="button"
                  data-testid="wallet-export-csv"
                  disabled={filteredHistory.length === 0}
                  onClick={handleExportCsv}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45"
                >
                  <FileSpreadsheet size={14} aria-hidden />
                  {t("이용 내역 CSV 저장", "Export CSV")}
                </button>
              ) : null}
            </div>

            {sortedEvents.length > 0 ? (
              <div className="mt-4 space-y-2.5">
                <div
                  role="group"
                  aria-label={t("이용 내역 유형 필터", "History kind filter")}
                  className="flex flex-wrap gap-1.5"
                >
                  {([
                    ["all", t("전체", "All")],
                    ["earn", t("적립", "Earned")],
                    ["spend", t("사용", "Spent")],
                    ["spend_refund", t("환불", "Refunded")],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      data-testid={`wallet-history-filter-${key}`}
                      aria-pressed={historyFilter === key}
                      onClick={() => updateHistoryParams({ kind: key })}
                      className={`inline-flex min-h-11 items-center rounded-full border px-3 text-xs font-semibold transition-colors ${
                        historyFilter === key
                          ? "border-accent bg-accent text-on-accent"
                          : "border-line bg-card text-fg-2 hover:border-accent/45"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="relative block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
                  <QueryInput
                    type="search"
                    data-testid="wallet-history-search"
                    value={historyQuery}
                    onChange={(event) => updateHistoryParams({ q: event.target.value })}
                    placeholder={t("내역·소재명 검색", "Search history or asset")}
                    aria-label={t("내역·소재명 검색", "Search history or asset")}
                    className="min-h-11 w-full rounded-xl border border-line bg-card pl-8 pr-3 text-xs text-fg outline-none focus:border-accent"
                  />
                </label>
              </div>
            ) : null}

            {sortedEvents.length === 0 ? (
              <ActionableEmptyState
                art="none"
                icon={Coins}
                className="mt-5 p-4 sm:p-5"
                title={t("아직 내역이 없어요", "No history yet")}
                description={t(
                  "오늘의 로그인 보너스부터 시작해 보세요. 쌓은 포인트는 마켓 소재로 교환할 수 있어요.",
                  "Your daily login bonus is a good start. Earned points can be exchanged for market assets.",
                )}
                primary={{ href: "/market", label: t("포인트로 살 소재 보기", "Browse assets to buy with points") }}
              />
            ) : filteredHistory.length === 0 ? (
              <div className="mt-5 rounded-2xl border border-dashed border-line bg-card/45 p-6 text-center">
                <p className="text-sm text-fg-2">{t("선택한 조건에 맞는 적립·사용 내역이 없어요.", "No history events match these filters.")}</p>
                <button
                  type="button"
                  onClick={() => updateHistoryParams({ kind: "all", q: "" })}
                  className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-4 text-xs font-semibold text-fg-2 hover:bg-raised"
                >
                  {t("필터 초기화", "Reset filters")}
                </button>
              </div>
            ) : (
              <>
                <ul className="mt-4 space-y-2">
                  {visibleHistory.map((event) => (
                    <li
                      key={event.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card/45 p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-fg">{formatAssetPointEventLabel(event, t)}</p>
                        <p className="mt-0.5 text-xs text-fg-3">
                          {new Date(event.occurredAt).toLocaleString(locale)}
                        </p>
                      </div>
                      <span
                        className={
                          event.kind === "spend"
                            ? "shrink-0 text-sm font-bold text-fg-2"
                            : "shrink-0 text-sm font-bold text-good"
                        }
                      >
                        {event.kind === "spend" ? "−" : "+"}
                        {number.format(event.amount)}P
                      </span>
                    </li>
                  ))}
                </ul>
                {filteredHistory.length > HISTORY_LIMIT && !showAllHistory ? (
                  <button
                    type="button"
                    data-testid="wallet-history-show-all"
                    onClick={() => setShowAllHistory(true)}
                    className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line bg-card text-xs font-semibold text-fg-2 hover:bg-raised"
                  >
                    {t(`전체 내역 ${filteredHistory.length}건 모두 보기`, `Show all ${filteredHistory.length} entries`)}
                  </button>
                ) : null}
              </>
            )}
          </section>
        </div>

      </div>
    </Container>
  );
}

export default AssetPointsWalletPage;
