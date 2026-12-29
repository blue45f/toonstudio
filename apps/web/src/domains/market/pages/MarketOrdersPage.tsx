import { QueryInput } from "@/shared/components/QueryInput";
import type { CommerceOrderPublicEntry, CommerceOrderStatus } from "@toonstudio/contracts/commerce";
import {
  Check, CheckCircle2, ChevronDown, Clock, Coins, Copy, FileSpreadsheet,
  Headphones, Library, LoaderCircle, LogIn, RefreshCw, Search, ShieldAlert, XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { StatePicture } from "@/domains/auth/public/StatePicture";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PAGE_EXTRAS_PANEL } from "@/shared/components/scene/page-extras-host";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { copyText } from "@/shared/lib/copy-text";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { getCommerceConfig, listMyCommerceOrders, type CommerceConfigResponse } from "../commerce-api";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketOrderReceiptDialog } from "../components/MarketOrderReceiptDialog";
import { MarketOrderResourceActions, MarketOrderResourceBadge } from "../components/MarketOrderResourceActions";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";
import { MarketResourceCover } from "../components/MarketResourceCover";
import { syncMembershipWalletOverview } from "../models/market-credit-payment";
import { formatMarketDateTime } from "../models/market-kind";
import { buildMarketOrdersCsv } from "../models/market-orders-csv";
import { getCreatorMarketplaceResource } from "../remotes/market-resource-remote";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { ATELIER_ECOSYSTEM_PAGE_HEROES_24, NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4 } from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export type OrderFilterGroup = "all" | "completed" | "pending" | "partially-refunded" | "canceled";
export type OrderSortMode = "newest" | "amount-desc";

interface MarketOrdersState {
  readonly ownerId: string | null;
  readonly orders: readonly CommerceOrderPublicEntry[];
  readonly config: CommerceConfigResponse | null;
  readonly loading: boolean;
  readonly error: string | null;
}

const EMPTY_ORDERS_STATE: MarketOrdersState = {
  ownerId: null,
  orders: [],
  config: null,
  loading: false,
  error: null,
};

const PAYMENT_METHOD_LABELS: Readonly<Record<string, readonly [string, string]>> = {
  card: ["신용·체크카드", "Card"],
  apple_pay: ["애플페이", "Apple Pay"],
  samsung_pay: ["삼성페이", "Samsung Pay"],
  naver_pay: ["네이버페이", "Naver Pay"],
  kakao_pay: ["카카오페이", "Kakao Pay"],
  toss_pay: ["토스페이", "Toss Pay"],
  bank_transfer: ["계좌이체", "Bank transfer"],
  virtual_account: ["가상계좌", "Virtual account"],
  mobile: ["휴대폰 결제", "Mobile"],
  studio_credit: ["스튜디오 크레딧", "Studio Credits"],
  mock: ["테스트 결제", "Test payment"],
};

const ORDERS_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["market-orders"];
const ORDERS_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-production-serialization") ??
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";
const ORDER_THUMB_OUTLINE_CLASS =
  "relative h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-panel outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]";
const KRW_FMT = new Intl.NumberFormat("ko-KR");
const formatKrw = (amount: number): string => `₩${KRW_FMT.format(amount)}`;

function parseOrderFilter(raw: string | null): OrderFilterGroup {
  return raw === "completed" || raw === "pending" || raw === "partially-refunded" || raw === "canceled" ? raw : "all";
}

function classifyOrderGroup(status: CommerceOrderStatus): Exclude<OrderFilterGroup, "all"> {
  if (status === "DONE") return "completed";
  if (status === "PARTIAL_CANCELED") return "partially-refunded";
  if (status === "READY" || status === "IN_PROGRESS" || status === "WAITING_FOR_DEPOSIT") return "pending";
  return "canceled";
}

function providerModeLabel(mode: string | null | undefined, t: (ko: string, en: string) => string): string {
  if (mode === "mock") return t("테스트 결제", "Test payment");
  if (mode === "test") return t("모의 결제", "Sandbox payment");
  return t("테스트 환경", "Test mode");
}

function resolveOrderResourceId(order: CommerceOrderPublicEntry): string | null {
  const explicit = typeof order.resourceId === "string" ? order.resourceId.trim() : "";
  if (explicit) return explicit;
  return order.productId && !order.productId.includes("/") ? order.productId : null;
}

export function MarketOrdersPage() {
  const t = useBilingual("MarketOrdersPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const [searchParams, setSearchParams] = useSearchParams();
  const filterGroup = parseOrderFilter(searchParams.get("status"));
  const search = searchParams.get("q") ?? "";
  const sortMode: OrderSortMode = searchParams.get("sort") === "amount-desc" ? "amount-desc" : "newest";

  useDocumentTitle(t("주문·결제 내역 · 툰스튜디오 마켓", "Orders & Receipts · ToonStudio Market"));
  useMetaDescription(
    t(
      "툰스튜디오 소재 마켓에서 결제한 주문 내역, 영수증, 이용 권한 상태를 확인하세요.",
      "Review your ToonStudio Market orders, payment receipts, and entitlement status.",
    ),
  );

  const { data: session, ready, status: sessionStatus } = useSession();
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const userId = ready && sessionStatus === "authenticated" ? (session.user.id ?? null) : null;

  const [orderState, setOrderState] = useState<MarketOrdersState>(EMPTY_ORDERS_STATE);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [failedOrderCopyId, setFailedOrderCopyId] = useState<string | null>(null);
  const [ordersAudioOpen, setOrdersAudioOpen] = useState(false);
  const [telemetryOpen, setTelemetryOpen] = useState(isExpert);
  const [resolvedResources, setResolvedResources] = useState<Readonly<Record<string, CreatorMarketplaceResourceRecord>>>({});
  const [quickPreviewRecord, setQuickPreviewRecord] = useState<CreatorMarketplaceResourceRecord | null>(null);
  const [receiptDialog, setReceiptDialog] = useState<{
    readonly order: CommerceOrderPublicEntry;
    readonly mode: "receipt" | "cancel";
  } | null>(null);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  const requestGenerationRef = useRef(0);
  const attemptedResourceIdsRef = useRef<Set<string>>(new Set());
  const { orders, config, loading, error } = orderState.ownerId === userId
    ? orderState
    : { ...EMPTY_ORDERS_STATE, loading: userId !== null };

  useEffect(() => {
    setTelemetryOpen(isExpert);
  }, [isExpert]);

  useEffect(() => {
    attemptedResourceIdsRef.current.clear();
    setResolvedResources({});
    setQuickPreviewRecord(null);
    setReceiptDialog(null);
    setCancelNotice(null);
  }, [userId]);

  useEffect(() => {
    if (!userId || orders.length === 0) return;
    const missingIds = [
      ...new Set(
        orders
          .map((order) => resolveOrderResourceId(order))
          .filter((id): id is string => id !== null && !attemptedResourceIdsRef.current.has(id)),
      ),
    ];
    if (missingIds.length === 0) return;
    for (const id of missingIds) attemptedResourceIdsRef.current.add(id);

    const controller = new AbortController();
    void Promise.allSettled(
      missingIds.map(async (id) => ({ id, record: await getCreatorMarketplaceResource(id, controller.signal) })),
    ).then((results) => {
      if (controller.signal.aborted) return;
      const additions: Record<string, CreatorMarketplaceResourceRecord> = {};
      for (const result of results) {
        if (result.status === "fulfilled" && result.value.record) additions[result.value.id] = result.value.record;
      }
      if (Object.keys(additions).length > 0) setResolvedResources((prev) => ({ ...prev, ...additions }));
    });
    return () => controller.abort();
  }, [orders, userId]);

  const loadOrders = useCallback(async () => {
    const generation = ++requestGenerationRef.current;
    if (!userId) {
      setOrderState(EMPTY_ORDERS_STATE);
      return;
    }
    setOrderState((current) => ({
      ...(current.ownerId === userId ? current : EMPTY_ORDERS_STATE),
      ownerId: userId,
      loading: true,
      error: null,
    }));
    try {
      const [ordersRes, configRes] = await Promise.all([
        listMyCommerceOrders(),
        getCommerceConfig().catch(() => null),
      ]);
      if (requestGenerationRef.current !== generation) return;
      setOrderState({
        ownerId: userId,
        orders: Array.isArray(ordersRes.items) ? ordersRes.items : [],
        config: configRes,
        loading: false,
        error: null,
      });
    } catch (caught) {
      if (requestGenerationRef.current !== generation) return;
      setOrderState((current) => ({
        ...current,
        loading: false,
        error: caught instanceof Error && caught.message
          ? caught.message
          : t("주문 내역을 불러오지 못했어요.", "Could not load your orders."),
      }));
    }
  }, [t, userId]);

  useEffect(() => {
    void loadOrders();
    return () => { requestGenerationRef.current += 1; };
  }, [loadOrders]);

  const handleOrderCanceled = useCallback((updated: CommerceOrderPublicEntry) => {
    if (updated.provider === "studio_credit") syncMembershipWalletOverview();
    setCancelNotice(
      updated.provider === "studio_credit"
        ? t("주문이 취소됐어요. 사용한 크레딧이 지갑으로 환불됐어요.", "Order canceled. Used credits were returned to your wallet.")
        : t("미사용 주문 결제가 취소됐어요.", "Your unused order was canceled."),
    );
    void loadOrders();
  }, [loadOrders, t]);

  const updateOrderParams = (patch: { status?: OrderFilterGroup; q?: string; sort?: OrderSortMode }) => {
    const next = new URLSearchParams(searchParams);
    const nextStatus = patch.status ?? filterGroup;
    const nextQ = patch.q ?? search;
    const nextSort = patch.sort ?? sortMode;
    if (nextStatus === "all") next.delete("status");
    else next.set("status", nextStatus);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    if (nextSort === "newest") next.delete("sort");
    else next.set("sort", nextSort);
    setSearchParams(next, { replace: true });
  };

  const summary = useMemo(() => {
    let completedCount = 0;
    let pendingCount = 0;
    let partiallyRefundedCount = 0;
    let canceledCount = 0;
    let confirmedNetPaidKrw = 0;
    let unknownRefundBalanceCount = 0;
    for (const order of orders) {
      const group = classifyOrderGroup(order.status);
      if (group === "completed") {
        completedCount += 1;
        confirmedNetPaidKrw += order.balanceAmount ?? order.amount;
      } else if (group === "pending") {
        pendingCount += 1;
      } else if (group === "partially-refunded") {
        partiallyRefundedCount += 1;
        const balance = order.balanceAmount ?? null;
        if (balance === null) unknownRefundBalanceCount += 1;
        else confirmedNetPaidKrw += balance;
      } else {
        canceledCount += 1;
      }
    }
    return {
      totalCount: orders.length,
      completedCount,
      pendingCount,
      partiallyRefundedCount,
      canceledCount,
      confirmedNetPaidKrw:
        unknownRefundBalanceCount > 0 && unknownRefundBalanceCount === completedCount + partiallyRefundedCount
          ? null
          : confirmedNetPaidKrw,
      hasUnknownRefundBalance: unknownRefundBalanceCount > 0,
    };
  }, [orders]);

  const normalizedQuery = search.trim().toLowerCase();
  const filteredOrders = useMemo(() => {
    const matched = orders.filter((order) => {
      if (filterGroup !== "all" && classifyOrderGroup(order.status) !== filterGroup) return false;
      if (!normalizedQuery) return true;
      return (
        order.productName.toLowerCase().includes(normalizedQuery)
        || order.orderId.toLowerCase().includes(normalizedQuery)
        || order.productId.toLowerCase().includes(normalizedQuery)
        || (order.resourceId?.toLowerCase().includes(normalizedQuery) ?? false)
      );
    });
    if (sortMode === "amount-desc") {
      return [...matched].sort((left, right) => (right.balanceAmount ?? right.amount) - (left.balanceAmount ?? left.amount));
    }
    return matched;
  }, [filterGroup, normalizedQuery, orders, sortMode]);

  const handleCopyOrderId = async (orderId: string) => {
    const copied = await copyText(orderId);
    setCopiedOrderId(copied ? orderId : null);
    setFailedOrderCopyId(copied ? null : orderId);
    if (copied) window.setTimeout(() => setCopiedOrderId((cur) => (cur === orderId ? null : cur)), 1800);
  };

  const handleExportCsv = () => {
    if (filteredOrders.length === 0) return;
    const blob = new Blob([buildMarketOrdersCsv(filteredOrders, isKo)], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-market-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  function statusBadge(status: CommerceOrderStatus) {
    switch (status) {
      case "DONE": return { label: t("결제 완료", "Paid"), className: "border-good/30 bg-good/10 text-good", icon: CheckCircle2 };
      case "WAITING_FOR_DEPOSIT": return { label: t("입금 대기", "Waiting for deposit"), className: "border-warn/30 bg-warn/10 text-warn", icon: Clock };
      case "READY":
      case "IN_PROGRESS": return { label: t("결제 진행 중", "In progress"), className: "border-accent/30 bg-accent/10 text-accent", icon: Clock };
      case "PARTIAL_CANCELED": return { label: t("부분 환불", "Partially refunded"), className: "border-warn/30 bg-warn/10 text-warn", icon: XCircle };
      case "CANCELED": return { label: t("결제 취소", "Canceled"), className: "border-line bg-raised text-fg-3", icon: XCircle };
      case "ABORTED":
      case "EXPIRED": return { label: t("실패·만료", "Aborted / Expired"), className: "border-bad/30 bg-bad/10 text-bad", icon: XCircle };
    }
  }

  const ordersVisualHero = (
    <div className="mt-6">
      <AtelierPageVisualHero
        testId="market-orders-visual-hero"
        imageSrc={ORDERS_HERO.src}
        imageAlt={t(ORDERS_HERO.altKo, ORDERS_HERO.altEn)}
        eyebrow={t(ORDERS_HERO.eyebrowKo, ORDERS_HERO.eyebrowEn)}
        title={t(ORDERS_HERO.titleKo, ORDERS_HERO.titleEn)}
        subtitle={t(ORDERS_HERO.subtitleKo, ORDERS_HERO.subtitleEn)}
        chips={ORDERS_HERO.chips.map((chip) => ({ label: t(chip.labelKo, chip.labelEn), value: t(chip.valueKo, chip.valueEn) }))}
        disclosureLabel={t("주문·권리 관리 오디오 브리핑", "Orders & rights audio briefing")}
        disclosureCount={1}
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="market-orders-guide-audio-toggle"
            aria-pressed={ordersAudioOpen}
            onClick={() => setOrdersAudioOpen((open) => !open)}
            className={`${HERO_MEDIA_BTN_CLASS} ${ordersAudioOpen ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-accent"}`}
          >
            <Headphones size={14} aria-hidden="true" />
            <span>{t(ORDERS_AUDIO_GUIDE.titleKo, ORDERS_AUDIO_GUIDE.titleEn)}</span>
          </button>
        </div>
        {ordersAudioOpen ? (
          <div className="rounded-xl bg-panel/60 p-2.5">
            <audio controls preload="none" src={ORDERS_AUDIO_GUIDE.src} aria-label={t(ORDERS_AUDIO_GUIDE.titleKo, ORDERS_AUDIO_GUIDE.titleEn)} className="w-full">
              <track kind="captions" src={ORDERS_AUDIO_GUIDE.captionsSrc} srcLang="ko" label={t("한국어 자막", "Korean captions")} default />
            </audio>
          </div>
        ) : null}
      </AtelierPageVisualHero>
    </div>
  );

  return (
    <Container size="wide" data-ui-experience={experienceLevel} className="py-4 sm:py-6 [word-break:keep-all]">
      <SceneHead
        scene="record"
        size="strip"
        title={t("주문 내역", "Orders")}
        corner={<MarketNavHeader className="mb-0" />}
        moreLabel={t("더보기", "More")}
        more={[
          { label: t("내 소재", "My assets"), icon: Library, to: "/market/library" },
          { label: t("크레딧 내역 보기", "View credit history"), icon: Coins, to: "/account/points" },
          ...(userId ? [
            { label: t("새로고침", "Refresh"), icon: RefreshCw, onSelect: () => void loadOrders(), disabled: loading },
            ...(orders.length > 0 ? [{ id: "export-csv", label: t("CSV 받기", "Download CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv, disabled: filteredOrders.length === 0 }] : []),
          ] : []),
        ]}
      />
      <PageExtra>
        <p className="m-0 text-sm leading-6 text-fg-2">{t("결제한 유료 소재의 주문 상태와 영수증을 확인해요.", "Review paid asset order status and receipts.")}</p>
        {config?.policyNotice ? <p className="m-0 text-sm leading-6 text-fg-2">{config.policyNotice}</p> : null}
      </PageExtra>

      {!ready ? (
        <div role="status" className="mt-8 rounded-2xl border border-line bg-card p-8 text-center">
          <LoaderCircle className="mx-auto size-8 animate-spin motion-reduce:animate-none text-accent" aria-hidden="true" />
          <p className="mt-3 text-sm text-fg-2">{t("계정 정보를 확인하고 있어요…", "Checking your session…")}</p>
        </div>
      ) : !userId ? (
        <>
          <div className="mt-8 rounded-2xl border border-line bg-card p-8 text-center [word-break:keep-all]">
            <StatePicture art="key" title={t("로그인하면 주문과 영수증이 보여요", "Sign in to see your orders and receipts")} />
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "market-orders", mode: "login" })}
                className={buttonClass({ variant: "solid", size: "md", className: "min-h-11 gap-2" })}
              >
                <LogIn className="size-4" aria-hidden="true" />
                {t("로그인하고 주문 내역 보기", "Sign in to view orders")}
              </button>
              <Link href="/market/browse" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>
                {t("소재 둘러보기", "Browse market")}
              </Link>
            </div>
          </div>
          {ordersVisualHero}
        </>
      ) : (
        <>
          <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-line bg-card p-4">
              <dt className="text-xs font-semibold text-fg-3">{t("전체 주문", "Total orders")}</dt>
              <dd className="numeral tnum mt-1 text-xl font-bold tabular-nums text-fg">{summary.totalCount}</dd>
            </div>
            <div className="rounded-2xl border border-line bg-card p-4">
              <dt className="text-xs font-semibold text-fg-3">{t("결제 완료", "Completed")}</dt>
              <dd className="numeral tnum mt-1 text-xl font-bold tabular-nums text-good">{summary.completedCount}</dd>
            </div>
            <div className="rounded-2xl border border-line bg-card p-4">
              <dt className="text-xs font-semibold text-fg-3">{t("진행·입금 대기", "Pending")}</dt>
              <dd className="numeral tnum mt-1 text-xl font-bold tabular-nums text-fg">{summary.pendingCount}</dd>
            </div>
            <div className="rounded-2xl border border-line bg-card p-4">
              <dt className="text-xs font-semibold text-fg-3">{t("환불 반영 결제액", "Net paid after refunds")}</dt>
              <dd className="numeral tnum mt-1 text-xl font-bold tabular-nums text-accent">
                {summary.confirmedNetPaidKrw === null ? t("금액 확인 필요", "Amount unavailable") : formatKrw(summary.confirmedNetPaidKrw)}
              </dd>
              <dd className="mt-1 text-xs leading-relaxed text-fg-3">
                {summary.hasUnknownRefundBalance
                  ? t("조회된 주문 중 확인된 금액만 포함", "Includes only confirmed amounts from the listed orders")
                  : t("조회된 주문 기준", "Based on the listed orders")}
              </dd>
            </div>
          </dl>

          <details
            data-testid="market-orders-telemetry-disclosure"
            className="group/market-orders-hud mt-4 rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
            open={telemetryOpen}
            onToggle={(event) => setTelemetryOpen(event.currentTarget.open)}
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
              <span>{t("주문 상태 분포 · 오디오 요약", "Order status distribution & audio summary")}</span>
              <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open/market-orders-hud:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="pb-3 pt-1" {...{ [PAGE_EXTRAS_PANEL]: "" }}>
              <SurfaceTelemetryAudioHud
                testId="market-orders-telemetry-hud"
                audioButtonTestId="market-orders-telemetry-audio-btn"
                active={telemetryOpen}
                locale={isKo ? "ko" : "en"}
                title={t("주문 상태 분포", "Order status distribution")}
                summaryBadge={t(`전체 ${summary.totalCount}건`, `${summary.totalCount} orders`)}
                segments={[
                  { id: "done", label: t("결제 완료", "Paid"), value: summary.completedCount, tone: "good" },
                  { id: "pending", label: t("결제 대기", "Pending"), value: summary.pendingCount, tone: "accent" },
                  { id: "refund", label: t("부분 환불", "Partial refund"), value: summary.partiallyRefundedCount, tone: "cool" },
                  { id: "canceled", label: t("취소·실패", "Canceled"), value: summary.canceledCount, tone: summary.canceledCount > 0 ? "warn" : "muted" },
                ]}
              />
            </div>
          </details>

          <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-line bg-panel p-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("주문 상태 필터", "Order status filter")}>
              {(
                [
                  ["all", t("전체", "All"), summary.totalCount],
                  ["completed", t("결제 완료", "Paid"), summary.completedCount],
                  ["pending", t("결제 대기", "Pending"), summary.pendingCount],
                  ["partially-refunded", t("부분 환불", "Partially refunded"), summary.partiallyRefundedCount],
                  ["canceled", t("취소·실패", "Canceled"), summary.canceledCount],
                ] as const
              ).map(([id, label, count]) => {
                const active = filterGroup === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`market-orders-filter-${id}`}
                    aria-pressed={active}
                    onClick={() => updateOrderParams({ status: id })}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      active ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:text-fg",
                    )}
                  >
                    <span>{label}</span>
                    <span className="numeral tnum tabular-nums opacity-80">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/account/points"
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
              >
                <Coins className="size-4" aria-hidden="true" />
                {t("크레딧 내역 보기", "View credit history")}
              </Link>
              <select
                data-testid="market-orders-sort"
                value={sortMode}
                onChange={(event) => updateOrderParams({ sort: event.target.value as OrderSortMode })}
                aria-label={t("주문 정렬", "Sort orders")}
                className="min-h-11 rounded-xl border border-line bg-card px-3 text-base text-fg focus:border-accent focus:outline-none sm:text-sm"
              >
                <option value="newest">{t("최신 주문순", "Newest first")}</option>
                <option value="amount-desc">{t("결제 금액 높은순", "Highest amount")}</option>
              </select>
              <div className="relative flex-1 sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" aria-hidden="true" />
                <QueryInput
                  type="search"
                  data-testid="market-orders-search"
                  value={search}
                  onChange={(event) => updateOrderParams({ q: event.target.value })}
                  aria-label={t("주문번호 또는 소재명 검색", "Search by order ID or asset name")}
                  placeholder={t("주문번호·소재명 검색…", "Search order ID or asset…")}
                  className="min-h-11 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-base text-fg focus:border-accent focus:outline-none sm:text-sm"
                />
              </div>
            </div>
          </div>

          {cancelNotice ? (
            <p role="status" className="mt-5 rounded-xl border border-good/35 bg-good/10 px-4 py-3 text-sm font-medium text-fg [word-break:keep-all]">
              {cancelNotice}
            </p>
          ) : null}

          {error && orders.length > 0 ? (
            <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-fg">
              <div className="flex items-center gap-2">
                <ShieldAlert className="size-4 shrink-0 text-bad" aria-hidden="true" />
                <span>{error}</span>
              </div>
              <button type="button" onClick={() => void loadOrders()} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                {t("다시 불러오기", "Reload")}
              </button>
            </div>
          ) : null}

          {loading ? (
            <div aria-hidden="true" className="mt-6 space-y-3">
              {Array.from({ length: 3 }, (_, idx) => (
                <div key={idx} className="skeleton h-24 rounded-2xl border border-line" />
              ))}
            </div>
          ) : error !== null && orders.length === 0 ? (
            <div role="alert" className="mt-6 rounded-2xl border border-bad/40 bg-bad/10 p-8 text-center [word-break:keep-all]">
              <ShieldAlert className="mx-auto size-8 text-bad" aria-hidden="true" />
              <h2 className="mt-3 text-base font-bold text-fg">{t("주문 내역을 불러오지 못했어요", "Could not load your orders")}</h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-fg-2 sm:text-sm">{error}</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => void loadOrders()} className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 gap-1.5" })}>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  {t("다시 불러오기", "Reload")}
                </button>
                <Link href="/account/points" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
                  <Coins className="size-4" aria-hidden="true" />
                  {t("크레딧 내역 보기", "View credit history")}
                </Link>
              </div>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-line bg-panel/60 p-10 text-center">
              <StatePicture art={orders.length === 0 ? "basket" : "search"} />
              <h2 className="mt-3 text-base font-bold text-fg">
                {orders.length === 0 ? t("아직 결제한 마켓 주문 내역이 없어요", "No market orders yet") : t("선택한 조건에 맞는 주문이 없어요", "No orders match your filter")}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-fg-2 [word-break:keep-all] sm:text-sm">
                {orders.length === 0
                  ? t("유료 소재를 결제하면 주문번호와 영수증이 이곳에 기록돼요.", "Paid package orders and receipts appear here after checkout.")
                  : t("상태 필터나 검색어를 초기화해 전체 주문을 확인해 보세요.", "Reset your status filter or search query.")}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {orders.length > 0 ? (
                  <button type="button" onClick={() => updateOrderParams({ status: "all", q: "", sort: "newest" })} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                    {t("필터 초기화", "Reset filters")}
                  </button>
                ) : null}
                <Link href="/market/browse" className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11" })}>
                  {t("소재 둘러보기", "Browse market")}
                </Link>
                <Link href="/market/library" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                  {t("내 소재 확인", "Open My Assets")}
                </Link>
                <Link href="/account/points" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
                  <Coins className="size-4" aria-hidden="true" />
                  {t("크레딧 내역 보기", "View credit history")}
                </Link>
              </div>
            </div>
          ) : (
            <ul className="mt-6 space-y-3">
              {filteredOrders.map((order) => {
                const badge = statusBadge(order.status);
                const BadgeIcon = badge.icon;
                const normalizedMethod = order.method.trim().toLowerCase();
                const isStudioCreditOrder = normalizedMethod === "studio_credit" || order.provider === "studio_credit";
                const methodTuple = isStudioCreditOrder
                  ? PAYMENT_METHOD_LABELS.studio_credit
                  : PAYMENT_METHOD_LABELS[normalizedMethod] ?? PAYMENT_METHOD_LABELS[order.method];
                const methodLabel = methodTuple ? t(methodTuple[0], methodTuple[1]) : order.method || t("결제 수단 미지정", "Unspecified");
                const timestamp = order.canceledAt ?? order.approvedAt;
                const partiallyRefunded = order.status === "PARTIAL_CANCELED";
                const refundBalance = order.balanceAmount ?? null;
                const isCopied = copiedOrderId === order.orderId;
                const resolvedResourceId = resolveOrderResourceId(order);
                const resolvedRecord = resolvedResourceId ? (resolvedResources[resolvedResourceId] ?? null) : null;
                const canApplyToStudio =
                  resolvedResourceId !== null
                  && (order.status === "DONE" || (order.status === "PARTIAL_CANCELED" && (order.balanceAmount ?? order.amount) > 0));
                const creditAmount = isStudioCreditOrder ? (order.creditAmount ?? Math.round(order.amount / 10)) : null;

                return (
                  <li key={order.orderId} className="rounded-2xl border border-line bg-card p-4 transition-colors motion-reduce:transition-none hover:border-line-strong sm:p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        {resolvedRecord ? (
                          <div aria-hidden="true" data-testid={`market-order-thumb-${order.orderId}`} className={ORDER_THUMB_OUTLINE_CLASS}>
                            <MarketResourceCover record={resolvedRecord} />
                          </div>
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold", badge.className)}>
                              <BadgeIcon className="size-3.5" aria-hidden="true" />
                              {badge.label}
                            </span>
                            <span className="font-mono text-xs tabular-nums text-fg-3">#{order.orderId}</span>
                            <button
                              type="button"
                              data-testid={`market-order-copy-${order.orderId}`}
                              onClick={() => void handleCopyOrderId(order.orderId)}
                              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                              aria-label={
                                isCopied
                                  ? t(`복사됨 · 주문번호 ${order.orderId}`, `Copied · order ID ${order.orderId}`)
                                  : t(`번호 복사 · 주문번호 ${order.orderId}`, `Copy ID · order ${order.orderId}`)
                              }
                            >
                              {isCopied ? <Check className="size-3 text-good" aria-hidden="true" /> : <Copy className="size-3" aria-hidden="true" />}
                              {isCopied ? t("복사됨", "Copied") : t("번호 복사", "Copy ID")}
                            </button>
                            {failedOrderCopyId === order.orderId ? (
                              <span role="status" className="text-xs text-fg-2">
                                {t("복사하지 못했어요. 위 주문번호를 직접 선택해 주세요.", "Could not copy. Select the order ID above instead.")}
                              </span>
                            ) : null}
                            {order.providerMode && order.providerMode !== "live" ? (
                              <span className="rounded bg-raised px-1.5 py-0.5 text-xs font-semibold text-fg-3">
                                {providerModeLabel(order.providerMode, t)}
                              </span>
                            ) : null}
                            <MarketOrderResourceBadge record={resolvedRecord} />
                          </div>

                          <h2 className="mt-1.5 truncate text-base font-bold text-fg">{order.productName}</h2>

                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-3">
                            <span>{methodLabel}</span>
                            {creditAmount !== null ? <span className="tabular-nums">{KRW_FMT.format(creditAmount)} C</span> : null}
                            {timestamp ? (
                              <span className="tabular-nums">
                                {order.canceledAt ? t("취소 시각", "Canceled") : t("승인 시각", "Approved")}: {formatMarketDateTime(timestamp)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                        {partiallyRefunded ? (
                          <div className="space-y-0.5 sm:text-right">
                            <p className="text-xs text-fg-3">{t("환불 후 결제액", "Paid after refund")}</p>
                            <p className="numeral tnum text-lg font-extrabold tabular-nums text-fg">
                              {refundBalance === null ? t("금액 확인 필요", "Amount unavailable") : formatKrw(refundBalance)}
                            </p>
                          </div>
                        ) : (
                          <p className="numeral tnum text-lg font-extrabold tabular-nums text-fg">{formatKrw(order.balanceAmount ?? order.amount)}</p>
                        )}
                        <MarketOrderResourceActions
                          order={order}
                          resourceId={resolvedResourceId}
                          record={resolvedRecord}
                          canApplyToStudio={canApplyToStudio}
                          onQuickPreview={setQuickPreviewRecord}
                          onOpenReceipt={(target) => setReceiptDialog({ order: target, mode: "receipt" })}
                          onRequestCancel={(target) => setReceiptDialog({ order: target, mode: "cancel" })}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {ordersVisualHero}
          {quickPreviewRecord ? (
            <MarketQuickPreviewDialog
              record={quickPreviewRecord}
              onClose={() => setQuickPreviewRecord(null)}
              returnTo="/market/orders"
            />
          ) : null}
          {receiptDialog ? (
            <MarketOrderReceiptDialog
              order={receiptDialog.order}
              initialMode={receiptDialog.mode}
              onClose={() => setReceiptDialog(null)}
              onCanceled={handleOrderCanceled}
            />
          ) : null}
        </>
      )}
    </Container>
  );
}
