/**
 * CreatorRevenueDashboardPage.tsx
 *
 * 창작자 수익 대시보드 (`/creator/revenue`).
 * 등록된 수익원 제공자들을 모아 기간별 수익·정산을 보여준다.
 */
// 수익화 i18n 네임스페이스는 셸 번들에서 분리됨 — 페이지 평가 시점에 동기 등록한다.
import "../../monetization-i18n";
import { ChartColumn, Check, ChevronDown, FileSpreadsheet, Film, Headphones, Info, Link2, LogIn, Music2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useI18n, useT } from "@/shared/lib/i18n";
import { defineBilingualText } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { cn } from "@/shared/lib/utils";
import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_BGM_6,
  FLOW_ATELIER_VIDEO_CLIPS_10,
  NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3,
} from "@/shared/audio/atelier-saturation-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LoadingState } from "@/shared/components/LoadingState";
import { copyText } from "@/shared/lib/copy-text";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { Container } from "@/shared/components/section";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

// 제공자 등록을 위해 트랙 index를 로드한다.
import { tipRevenueProvider } from "@/domains/monetization/tipping";
import { membershipRevenueProvider } from "@/domains/monetization/membership";

import {
  lastNMonths,
  monthRange,
  previousPeriod,
  type MonthlyRevenue,
  type RevenueSourceId,
} from "../models/revenue-model";
import { buildCreatorRevenueCsv } from "../models/creator-revenue-csv";
import { aggregateCreatorRevenue, computeSettlementBreakdown, formatKrw } from "../revenue-aggregator";
import { getPayoutAvailability } from "../models/payout-availability";
import { RevenueChart } from "../components/RevenueChart";
import { CountUp } from "@/shared/components/count-up";
import { PeriodDeltaBadge } from "../components/PeriodDeltaBadge";
import { RevenueSpectrumBar } from "../components/RevenueSpectrumBar";
import { revenueSourceColor, sharePercent } from "../components/revenue-source-presentation";
import { SettlementCard } from "../components/SettlementCard";
import { PayoutDialog } from "../components/PayoutDialog";
import { CreatorRevenueSimulatorPanel } from "../components/CreatorRevenueSimulatorPanel";
import { RevenueVisualPayoutHud } from "../components/RevenueVisualPayoutHud";
import { EpisodeTipRanking } from "@/domains/monetization/tipping/components/EpisodeTipRanking";
import { CreatorMonetizationNav } from "../../components/CreatorMonetizationNav";

import { SceneHead } from "@/shared/components/scene/SceneHead";

void [tipRevenueProvider, membershipRevenueProvider];

export type PeriodKey = "month" | "3m" | "6m";

function parsePeriodKey(raw: string | null): PeriodKey {
  return raw === "3m" || raw === "6m" ? raw : "month";
}

const EMPTY_BODY = defineBilingualText(
  "creatorRevenueDashboardPage",
  "emptyBody",
  "선택한 기간에 기록된 수익원이 없어요. 멤버십이나 후원이 시작되면 이곳에 바로 집계돼요.",
  "No revenue sources were recorded for the selected period. Memberships and tips appear here as soon as they start.",
);
const MEMBERSHIP_CTA = defineBilingualText(
  "creatorRevenueDashboardPage",
  "membershipCta",
  "멤버십 관리로 가기",
  "Open membership settings",
);
const SELLER_CTA = defineBilingualText(
  "creatorRevenueDashboardPage",
  "sellerCta",
  "마켓 판매자 대시보드로 가기",
  "Open the market seller dashboard",
);
// 정산 백엔드가 연결되기 전에는 아래 숫자가 "이 기기에 기록된" 집계이며
// 실제 입금·출금과 무관하다는 것을 숫자보다 먼저 분리해 고지한다.
const SETTLEMENT_NOT_CONNECTED_NOTICE = defineBilingualText(
  "creatorRevenueDashboardPage",
  "settlementNotConnectedNotice",
  "정산 연결 전 참고 집계예요 (이 기기 기록 기준 · 출금 신청 준비 중).",
  "Reference totals stored on this device (payout connection pending).",
);

const SOURCE_ORDER: readonly RevenueSourceId[] = ["tips", "membership", "early-access", "market", "custom"];
const CREATOR_REVENUE_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["creator-revenue"];
const REVENUE_BGM = FLOW_ATELIER_BGM_6[3];
const REVENUE_GUIDE = NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3[1];
const REVENUE_REEL = FLOW_ATELIER_VIDEO_CLIPS_10[3];
const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function sourceLabelKey(sourceId: RevenueSourceId): string {
  return `revenue.source.${sourceId}`;
}

export function CreatorRevenueDashboardPage() {
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const periodKey = parsePeriodKey(searchParams.get("period"));
  const { data: session, ready, status } = useSession();
  const { isExpert } = useStudioUiExperienceLevel();
  const [simOpen, setSimOpen] = useState(isExpert);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [linkCopyFailed, setLinkCopyFailed] = useState(false);
  const [activeHeroMedia, setActiveHeroMedia] = useState<"bgm" | "guide" | "reel" | null>(null);

  useEffect(() => {
    setSimOpen(isExpert);
  }, [isExpert]);

  const setPeriodKey = (next: PeriodKey) => {
    const params = new URLSearchParams(searchParams);
    if (next === "month") params.delete("period");
    else params.set("period", next);
    setSearchParams(params, { replace: true });
  };

  const reaPayoutBar = <CreatorRevenueSimulatorPanel isKo={isKo} />;
  const revenueSimulatorDisclosure = (
    <details
      data-testid="revenue-simulator-disclosure"
      className="group/rev-sim mt-5 rounded-2xl border border-line bg-panel/60 px-4 py-1"
      open={simOpen}
      onToggle={(e) => setSimOpen(e.currentTarget.open)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
        <span>{pickLang("정산 시뮬레이터", "Payout simulator")}</span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-3 transition-transform duration-150 group-open/rev-sim:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="border-t border-line/70 py-4">{reaPayoutBar}</div>
    </details>
  );
  const revenueVisualHero = (
    <AtelierPageVisualHero
      testId="creator-revenue-visual-hero"
      imageSrc={CREATOR_REVENUE_HERO.src}
      imageAlt={pickLang(CREATOR_REVENUE_HERO.altKo, CREATOR_REVENUE_HERO.altEn)}
      eyebrow={pickLang(CREATOR_REVENUE_HERO.eyebrowKo, CREATOR_REVENUE_HERO.eyebrowEn)}
      title={pickLang(CREATOR_REVENUE_HERO.titleKo, CREATOR_REVENUE_HERO.titleEn)}
      subtitle={pickLang(CREATOR_REVENUE_HERO.subtitleKo, CREATOR_REVENUE_HERO.subtitleEn)}
      chips={CREATOR_REVENUE_HERO.chips.map((chip) => ({
        label: pickLang(chip.labelKo, chip.labelEn),
        value: pickLang(chip.valueKo, chip.valueEn),
      }))}
      disclosureLabel={pickLang("정산 브리핑 · 집중 오디오 · 모션 릴", "Settlement briefing · focus audio · motion reel")}
      disclosureCount={3}
    >
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={activeHeroMedia === "bgm"}
          onClick={() => setActiveHeroMedia((prev) => (prev === "bgm" ? null : "bgm"))}
          className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "bgm" ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-accent"}`}
        >
          <Music2 size={14} aria-hidden="true" />
          <span>{pickLang(`${REVENUE_BGM.titleKo} (${REVENUE_BGM.durationLabel})`, `${REVENUE_BGM.titleEn} (${REVENUE_BGM.durationLabel})`)}</span>
        </button>
        <button
          type="button"
          aria-pressed={activeHeroMedia === "guide"}
          onClick={() => setActiveHeroMedia((prev) => (prev === "guide" ? null : "guide"))}
          className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "guide" ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-accent"}`}
        >
          <Headphones size={14} aria-hidden="true" />
          <span>{pickLang(`${REVENUE_GUIDE.titleKo} (2:00)`, `${REVENUE_GUIDE.titleEn} (2:00)`)}</span>
        </button>
        <button
          type="button"
          aria-pressed={activeHeroMedia === "reel"}
          onClick={() => setActiveHeroMedia((prev) => (prev === "reel" ? null : "reel"))}
          className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "reel" ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-accent"}`}
        >
          <Film size={14} aria-hidden="true" />
          <span>{pickLang(`${REVENUE_REEL.titleKo} (${REVENUE_REEL.durationLabel})`, `${REVENUE_REEL.titleEn} (${REVENUE_REEL.durationLabel})`)}</span>
        </button>
      </div>
      {activeHeroMedia === "bgm" ? (
        <div className="rounded-xl bg-panel/70 p-2.5">
          <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
            {pickLang(REVENUE_BGM.titleKo, REVENUE_BGM.titleEn)} · {pickLang(REVENUE_BGM.moodKo, REVENUE_BGM.moodEn)}
          </p>
          <audio controls preload="none" src={REVENUE_BGM.src} aria-label={pickLang(REVENUE_BGM.titleKo, REVENUE_BGM.titleEn)} className="w-full">
            <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={isKo ? "ko" : "en"} label={pickLang("자막", "Captions")} />
          </audio>
        </div>
      ) : null}
      {activeHeroMedia === "guide" ? (
        <div className="rounded-xl bg-panel/70 p-2.5">
          <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
            {pickLang(REVENUE_GUIDE.titleKo, REVENUE_GUIDE.titleEn)} · {REVENUE_GUIDE.lufsTarget} LUFS
          </p>
          <audio controls preload="none" src={REVENUE_GUIDE.src} aria-label={pickLang(REVENUE_GUIDE.titleKo, REVENUE_GUIDE.titleEn)} className="w-full">
            <track kind="captions" src={REVENUE_GUIDE.captionsSrc} srcLang={isKo ? "ko" : "en"} label={pickLang("한국어 자막", "Korean captions")} default />
          </audio>
        </div>
      ) : null}
      {activeHeroMedia === "reel" ? (
        <div className="rounded-xl bg-panel/70 p-2.5">
          <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
            {pickLang(REVENUE_REEL.titleKo, REVENUE_REEL.titleEn)} · {pickLang(REVENUE_REEL.badgeKo, REVENUE_REEL.badgeEn)}
          </p>
          <video controls muted={REVENUE_REEL.mutedDefault} playsInline preload="none" poster={REVENUE_REEL.posterSrc} src={REVENUE_REEL.videoSrc} aria-label={pickLang(REVENUE_REEL.titleKo, REVENUE_REEL.titleEn)} className="aspect-video w-full rounded-lg bg-panel object-cover">
            <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={isKo ? "ko" : "en"} label={pickLang("자막", "Captions")} />
          </video>
        </div>
      ) : null}
    </AtelierPageVisualHero>
  );

  const creatorId = session?.user.id ?? null;
  const authenticated = ready && status === "authenticated" && Boolean(creatorId);

  useDocumentTitle(t("revenue.dashboard.documentTitle"));

  const months = useMemo(() => lastNMonths(6), []);
  const period = useMemo(() => {
    const current = months[months.length - 1] ?? "2026-10";
    if (periodKey === "month") return monthRange(current);
    const span = periodKey === "3m" ? 3 : 6;
    const start = months[months.length - span] ?? current;
    const { from } = monthRange(start);
    const { to } = monthRange(current);
    return { from, to };
  }, [periodKey, months]);

  const summary = useMemo(() => {
    if (!creatorId) return null;
    return aggregateCreatorRevenue({ creatorId, period });
  }, [creatorId, period]);

  // 전월 대비는 같은 길이의 직전 기간을 실제로 다시 집계해 비교한다.
  const prevSummary = useMemo(() => {
    if (!creatorId) return null;
    return aggregateCreatorRevenue({ creatorId, period: previousPeriod(period) });
  }, [creatorId, period]);

  const chartData: readonly MonthlyRevenue[] = useMemo(() => {
    if (!creatorId) return [];
    return months.map((month) => {
      const monthSummary = aggregateCreatorRevenue({
        creatorId,
        period: monthRange(month),
      });
      return { month, amount: monthSummary.totalAmount };
    });
  }, [creatorId, months]);

  if (!ready) {
    return (
      <Container className="py-16">
        <LoadingState label={t("revenue.dashboard.loading")} />
      </Container>
    );
  }

  if (!authenticated || !summary) {
    return (
      <Container className="py-4 sm:py-6 [word-break:keep-all]">
        <SceneHead scene="jars" size="strip" title={pickLang("수익", "Revenue")} titleId="revenue-title"
          corner={<CreatorMonetizationNav current="/creator/revenue" />}
          action={{ label: pickLang("로그인", "Log in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "creator-revenue", mode: "login" }) }} />
        <div className="mt-5">{revenueVisualHero}</div>
        {revenueSimulatorDisclosure}
      </Container>
    );
  }

  const netKrw = computeSettlementBreakdown(summary.totalAmount).netCreatorPayoutKrw;
  const sortedSources = [...summary.bySource].sort(
    (a, b) => SOURCE_ORDER.indexOf(a.sourceId) - SOURCE_ORDER.indexOf(b.sourceId),
  );
  const deltaLabel =
    periodKey === "month"
      ? t("revenue.dashboard.vsPrevMonth")
      : t("revenue.dashboard.vsPrevPeriod");
  const amountSuffix = isKo ? "원" : " KRW";

  const handleCopyLink = async () => {
    const copied = await copyText(`${window.location.origin}${location.pathname}${location.search}`);
    setLinkCopied(copied);
    setLinkCopyFailed(!copied);
    if (copied) window.setTimeout(() => setLinkCopied(false), 1800);
  };

  const handleExportCsv = () => {
    const csv = buildCreatorRevenueCsv({
      periodKey,
      totalAmount: summary.totalAmount,
      netKrw,
      sources: sortedSources,
      monthly: chartData,
      isKo,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-revenue-${periodKey}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  return (
    <Container className="py-4 sm:py-6 [word-break:keep-all]">
      <SceneHead scene="jars" size="strip" title={pickLang("수익", "Revenue")} titleId="revenue-title"
        corner={<CreatorMonetizationNav current="/creator/revenue" />} />
      <header className="mt-4 flex flex-wrap items-end justify-end gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-xl border border-line p-1" role="group" aria-label={t("revenue.dashboard.periodLabel")}>
            {(["month", "3m", "6m"] as const).map((key) => (
              <button
                key={key}
                type="button"
                data-testid={`revenue-period-${key}`}
                onClick={() => setPeriodKey(key)}
                aria-pressed={periodKey === key}
                className={cn(
                  "min-h-11 min-w-11 rounded-lg px-3 py-1.5 text-sm font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  periodKey === key ? "bg-accent/15 text-accent" : "text-fg-3 hover:text-fg",
                )}
              >
                {t(`revenue.dashboard.period.${key}`)}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="revenue-copy-link"
            onClick={() => void handleCopyLink()}
            className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5 text-xs" })}
          >
            {linkCopied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Link2 className="h-3.5 w-3.5" aria-hidden />}
            {linkCopied ? pickLang("주소 복사됨", "Link copied") : pickLang("기간 주소 복사", "Copy period URL")}
          </button>
          {linkCopyFailed ? (
            <span role="alert" className="text-xs text-fg-2">
              {pickLang("주소를 복사하지 못했어요. 브라우저 주소창에서 복사해 주세요.", "Could not copy the link. Copy it from your browser’s address bar.")}
            </span>
          ) : null}
          <button
            type="button"
            data-testid="revenue-export-csv"
            onClick={handleExportCsv}
            className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5 text-xs" })}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />
            {pickLang("기록 CSV 저장 (참고 수치)", "Export records CSV (reference)")}
          </button>
        </div>
      </header>

      <nav aria-label={t("revenue.dashboard.title")} className="mt-3 flex flex-wrap gap-2">
        <Link href="/creator/membership" className={buttonClass({ variant: "ghost", className: "min-h-11" })}>
          {t(MEMBERSHIP_CTA)}
        </Link>
        <Link href="/market/seller" className={buttonClass({ variant: "ghost", className: "min-h-11" })}>
          {t(SELLER_CTA)}
        </Link>
        <Link href="/studio/growth-ip#rights" className={buttonClass({ variant: "ghost", className: "min-h-11" })}>
          {pickLang("IP 확장·시즌 펀딩 스튜디오", "Open IP expansion & season funding")}
        </Link>
      </nav>

      {!getPayoutAvailability().submissionEnabled ? (
        <p
          role="status"
          data-testid="revenue-settlement-not-connected-notice"
          className="mt-4 flex items-start gap-2 rounded-2xl border border-line bg-panel/50 px-4 py-3 text-sm text-fg-3"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
          <span>{t(SETTLEMENT_NOT_CONNECTED_NOTICE)}</span>
        </p>
      ) : null}

      <section aria-label={t("revenue.dashboard.summaryTitle")} className="mt-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-line bg-panel/50 p-5 sm:col-span-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-fg-3">{t("revenue.dashboard.totalRevenue")}</h2>
              <p className="text-xs tabular-nums text-fg-3">
                {t(`revenue.dashboard.period.${periodKey}`)}
                {" · "}
                {t("revenue.dashboard.entryCount", { count: summary.entryCount })}
              </p>
            </div>
            <p className="mt-2">
              <CountUp
                value={summary.totalAmount}
                separator
                suffix={amountSuffix}
                duration={0.9}
                className="text-5xl font-bold tracking-tight tabular-nums text-fg"
              />
            </p>
            <div className="mt-3">
              {prevSummary ? (
                <PeriodDeltaBadge
                  current={summary.totalAmount}
                  previous={prevSummary.totalAmount}
                  label={deltaLabel}
                  noPreviousLabel={t("revenue.dashboard.noPrevData")}
                />
              ) : null}
            </div>
          </div>

          {sortedSources.map((bucket) => (
            <div key={bucket.sourceId} className="rounded-2xl border border-line bg-panel/50 p-5">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-fg-3">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: revenueSourceColor(bucket.sourceId) }}
                  aria-hidden
                />
                {t(sourceLabelKey(bucket.sourceId))}
              </p>
              <p className="mt-2">
                <CountUp
                  value={bucket.amount}
                  separator
                  suffix={amountSuffix}
                  duration={0.9}
                  className="text-3xl font-bold tracking-tight tabular-nums text-fg"
                />
              </p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-fg/10" role="presentation">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(2, sharePercent(bucket.amount, summary.totalAmount))}%`,
                    backgroundColor: revenueSourceColor(bucket.sourceId),
                  }}
                />
              </div>
              <p className="mt-1.5 text-xs tabular-nums text-fg-3">
                {sharePercent(bucket.amount, summary.totalAmount)}%
                {" · "}
                {t("revenue.dashboard.entryCount", { count: bucket.count })}
              </p>
            </div>
          ))}
        </div>
        <RevenueVisualPayoutHud
          grossKrw={summary.totalAmount}
          netKrw={netKrw}
          entryCount={summary.entryCount}
          isKo={isKo}
        />
      </section>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section aria-label={t("revenue.dashboard.monthlyTrend")} className="rounded-2xl border border-line bg-panel/50 p-4 sm:p-6">
            <h2 className="text-base font-bold text-fg">{t("revenue.dashboard.monthlyTrend")}</h2>
            <RevenueChart data={chartData} className="mt-4" />
          </section>

          <section aria-label={t("revenue.dashboard.sourceBreakdown")} className="rounded-2xl border border-line bg-panel/50 p-4 sm:p-6">
            <h2 className="text-base font-bold text-fg">{t("revenue.dashboard.sourceBreakdown")}</h2>
            {summary.bySource.length === 0 ? (
              <ActionableEmptyState
                art="none"
                className="mt-4"
                icon={ChartColumn}
                title={t("revenue.dashboard.empty")}
                description={t(EMPTY_BODY)}
                primary={{ href: "/creator/membership", label: t(MEMBERSHIP_CTA) }}
              />
            ) : (
              <>
                <div className="mt-4">
                  <RevenueSpectrumBar
                    bySource={sortedSources}
                    total={summary.totalAmount}
                    sourceLabel={(sourceId) => t(sourceLabelKey(sourceId))}
                  />
                </div>
                <ul className="mt-5 space-y-3">
                  {sortedSources.map((bucket) => (
                    <li key={bucket.sourceId} className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex items-center gap-2 font-semibold text-fg">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: revenueSourceColor(bucket.sourceId) }}
                          aria-hidden
                        />
                        {t(sourceLabelKey(bucket.sourceId))}
                      </span>
                      <span className="tabular-nums text-fg-3">
                        {formatKrw(bucket.amount)}
                        {" · "}
                        {t("revenue.dashboard.entryCount", { count: bucket.count })}
                        {" · "}
                        {sharePercent(bucket.amount, summary.totalAmount)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {creatorId ? <EpisodeTipRanking creatorId={creatorId} /> : null}
        </div>

        <div className="space-y-6">
          <SettlementCard
            grossKrw={summary.totalAmount}
            onPayoutClick={() => setPayoutOpen(true)}
          />
        </div>
      </div>

      <PayoutDialog open={payoutOpen} netKrw={netKrw} onClose={() => setPayoutOpen(false)} />
      <div className="mt-6">{revenueVisualHero}</div>
      {revenueSimulatorDisclosure}
    </Container>
  );
}
