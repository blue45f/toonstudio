import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CreditCard,
  FileSpreadsheet,
  Library,
  Link2,
  Loader2,
  ReceiptText,
  ShoppingCart,
  Store,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";
import type { TossWidgets } from "@/platform/toss-payments-sdk";

import {
  confirmMarketplaceCommercePayment,
  createMarketplaceCommerceOrder,
  getMarketplaceCommerceQuote,
  type MarketCommerceOrder,
} from "../commerce-api";
import { MarketPointPurchaseOption } from "../components/MarketPointPurchaseOption";
import { MarketResourceCover } from "../components/MarketResourceCover";
import { useMarketCart } from "../hooks/use-market-cart";
import { useMarketCheckoutPoints } from "../hooks/use-market-checkout-points";
import { useMarketLibrary } from "../hooks/use-market-library";
import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { useMarketStudioHandoff } from "../hooks/use-market-studio-handoff";
import { marketLicenseMeta } from "../models/market-kind";
import { isMarketQuoteForRecord, isNativePurchaseUnavailable, nativePurchaseUnavailableMessage } from "../models/market-quote";

import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import Link from "@/shared/navigation/router-link";
import {
  getCreatorMarketplaceResource,
  resolveCreatorMarketplaceCloudLibraryAcquisitionTarget,
} from "@/platform/creator-marketplace-client";
import { getApiErrorMessage, httpStatus } from "@/platform/api";
import { resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { loadTossPaymentsSdk } from "@/platform/toss-payments-sdk";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";
import { buildCheckoutQuoteCsv } from "./market-checkout-quote-csv";
import { MarketCheckoutPolicyDetails } from "./MarketCheckoutPolicyDetails";
import "../components/market-detail-head.css";
import "../components/market-cover-tile.css";
import "../components/market-store.css";

function formatKrw(value: number): string {
  return new Intl.NumberFormat("ko-KR", {
    style: "currency",
    currency: "KRW",
    maximumFractionDigits: 0,
  }).format(value);
}

function checkoutHref(resourceId: string): string {
  return "/market/checkout/" + encodeURIComponent(resourceId);
}

export function MarketCheckoutPage() {
  const { id = "" } = useParams<{ id: string }>();
  const session = useSession();
  const ownerId = session.ready && session.status === "authenticated" ? session.data.user.id ?? null : null;
  // 상품이나 계정이 바뀌면 견적·구매 동의·준비 주문의 소유권도 함께 초기화한다.
  const identity = JSON.stringify([id, session.ready, session.status, ownerId]);
  return <MarketCheckoutResourcePage key={identity} id={id} ownerId={ownerId} />;
}

function MarketCheckoutResourcePage({ id, ownerId }: { readonly id: string; readonly ownerId: string | null }) {
  const t = useBilingual("MarketCheckoutPage");
  const isKo = normalizeLocaleCode(useI18n((state) => state.lang)) === "ko";
  const location = useLocation();
  const navigate = useNavigate();
  const { data: session, ready, status } = useSession();
  const { record: detail, loading: resourceLoading, notFound, error: resourceError, staleSavedAt, reload: reloadResource } = useMarketResourceDetail(id);
  const record = !resourceLoading && !resourceError && !staleSavedAt && !notFound && detail?.id === id ? detail : null;
  const { acquireResource, acquireResourceWithOutcome, verifyResourceAcquisition } = useMarketLibrary();
  const { removeFromCart } = useMarketCart();
  const [completedRecord, setCompletedRecord] = useState<typeof record>(null);

  const quoteGeneration = useRef(0);
  const [candidate, setQuote] = useState<MarketplaceCommerceQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(true);
  const quote = !quoteLoading && record && isMarketQuoteForRecord(candidate, record) ? candidate : null;
  const [accepted, setAccepted] = useState(false);
  const [order, setOrder] = useState<MarketCommerceOrder | null>(null);
  const [widgets, setWidgets] = useState<TossWidgets | null>(null);
  const [working, setWorking] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [quoteNonce, setQuoteNonce] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copyLinkFailed, setCopyLinkFailed] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const callbackRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const widgetInstanceId = useId().replace(/[^a-zA-Z0-9_-]/gu, "");
  const paymentMethodsId = `market-payment-methods-${widgetInstanceId}`;
  const paymentAgreementId = `market-payment-agreement-${widgetInstanceId}`;
  const active = useCallback(() => mountedRef.current && getAuthUserId() === ownerId, [ownerId]);
  const reportError = useCallback(async (caught: unknown, fallback: string) => {
    if (!active()) return;
    const message = await getApiErrorMessage(caught, fallback);
    if (active()) setError(message);
  }, [active]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useDocumentTitle(t("마켓 결제 · ToonStudio", "Market checkout · ToonStudio"));
  useMetaDescription(t("마켓 리소스의 가격과 라이선스를 확인하고 안전하게 결제해요.", "Review the price and license of a market resource and pay securely."));

  const authenticated = ready && status === "authenticated" && Boolean(session.user.id);

  useEffect(() => {
    if (!id) {
      setQuoteLoading(false);
      return;
    }
    const controller = new AbortController();
    quoteGeneration.current += 1;
    setQuoteLoading(true);
    setQuote(null);
    setAccepted(false);
    setOrder(null);
    setWidgets(null);
    setError(null);
    void getMarketplaceCommerceQuote(id, controller.signal)
      .then((nextQuote) => {
        if (!controller.signal.aborted && active()) setQuote(nextQuote);
      })
      .catch(async (caught) => {
        if (controller.signal.aborted || !active()) return;
        const message = await getApiErrorMessage(caught, t("가격과 결제 정책을 불러오지 못했어요.", "Could not load the price and payment policy."));
        if (!controller.signal.aborted && active()) setError(message);
      })
      .finally(() => {
        if (!controller.signal.aborted && active()) setQuoteLoading(false);
      });
    return () => controller.abort();
  }, [active, id, authenticated, quoteNonce, t]);

  const reloadQuote = useCallback(() => {
    setQuoteNonce((n) => n + 1);
  }, []);

  const reloadCheckoutInformation = () => {
    if (working || resourceLoading || quoteLoading) return;
    reloadResource();
    if (!candidate || staleSavedAt) reloadQuote();
  };

  const copyCheckoutLink = async () => {
    if (!id) return;
    const shareUrl = `${window.location.origin}${checkoutHref(id)}`;
    setCopyLinkFailed(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard-unavailable");
      await navigator.clipboard.writeText(shareUrl);
      if (!mountedRef.current) return;
      setCopiedLink(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCopiedLink(false);
      }, 2200);
    } catch {
      if (!mountedRef.current) return;
      setCopiedLink(false);
      setCopyLinkFailed(true);
    }
  };

  const exportQuoteCsv = () => {
    if (!record || !quote) return;
    const nowIso = new Date().toISOString();
    const csv = buildCheckoutQuoteCsv({
      exportedAt: nowIso,
      resourceId: record.id,
      resourceName: record.name,
      publisherName: record.publisher.name,
      resourceVersion: record.resourceVersion,
      license: record.license,
      operationMode: quote.operationMode,
      amount: quote.checkoutRequired ? quote.amount : 0,
      currency: quote.currency ?? "KRW",
      orderId: order?.orderId ?? "",
      paymentStatus: completed ? "completed" : order ? "ready" : "quoted",
      receiptUrl,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-checkout-quote-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const resolveTargetAndRecord = useCallback(async () => {
    if (!id) throw new Error(t("리소스 식별자가 없어요.", "Missing resource identifier."));
    const target = await resolveCreatorMarketplaceCloudLibraryAcquisitionTarget(id);
    if (!active()) return null;
    if (target.state !== "available") {
      throw new Error(t("결제는 확인됐지만 현재 공개된 설치 대상을 찾을 수 없어요.", "Payment is confirmed, but no currently available install target was found."));
    }
    const currentId = target.currentHead.id;
    const targetRecord = record?.id === currentId
      ? record
      : await getCreatorMarketplaceResource(currentId);
    if (!active()) return null;
    return { currentId, targetRecord, logicalPackId: target.logicalPackId };
  }, [active, id, record, t]);

  const markAcquisitionCompleted = useCallback((targetRecord: NonNullable<typeof record>) => {
    removeFromCart(id);
    if (targetRecord.id !== id) removeFromCart(targetRecord.id);
    setCompletedRecord(targetRecord);
    setCompleted(true);
    return targetRecord.id;
  }, [id, removeFromCart]);

  const completeAcquisition = useCallback(async () => {
    if (!active()) return;
    const resolved = await resolveTargetAndRecord();
    if (!resolved) return;
    const acquired = await acquireResource(resolved.targetRecord, resolved.logicalPackId);
    if (!active()) return;
    if (!acquired) {
      throw new Error(t("결제는 확인됐지만 내 소재 보관을 완료하지 못했어요. 주문 내역은 유지돼요.", "Payment is confirmed, but adding to your assets did not complete. Your order history is kept."));
    }
    return markAcquisitionCompleted(resolved.targetRecord);
  }, [acquireResource, active, markAcquisitionCompleted, resolveTargetAndRecord, t]);

  useEffect(() => {
    if (!authenticated || !id || !active()) return;
    const params = new URLSearchParams(location.search);
    const state = params.get("payment");
    if (state === "fail") {
      const message = params.get("message") || t("결제가 완료되지 않았어요.", "The payment was not completed.");
      setError(message.slice(0, 300));
      return;
    }
    if (state !== "success") return;

    const paymentKey = params.get("paymentKey") || "";
    const orderId = params.get("orderId") || "";
    const amount = Number(params.get("amount"));
    const callbackKey = paymentKey + ":" + orderId + ":" + String(amount);
    if (
      !paymentKey
      || !orderId
      || !Number.isInteger(amount)
      || amount < 1
      || callbackRef.current === callbackKey
    ) return;
    callbackRef.current = callbackKey;
    setWorking(true);
    setError(null);
    void confirmMarketplaceCommercePayment({ paymentKey, orderId, amount })
      .then(async (confirmed) => {
        if (!active()) return;
        setReceiptUrl(confirmed.receiptUrl);
        await completeAcquisition();
        if (active()) navigate(checkoutHref(id), { replace: true });
      })
      .catch(async (caught) => {
        callbackRef.current = null;
        await reportError(caught, t("결제 승인 확인에 실패했어요.", "Failed to confirm the payment."));
      })
      .finally(() => {
        if (active()) setWorking(false);
      });
  }, [active, authenticated, completeAcquisition, id, location.search, navigate, reportError, t]);

  const { activeTargetId, canVerifyAcquisition, pointSpendRecorded, purchaseWithPoints, verifyPointAcquisition } = useMarketCheckoutPoints({
    id,
    ownerId,
    authenticated,
    accepted,
    working,
    record,
    quote,
    quoteGeneration,
    active,
    setWorking,
    setError,
    reportError,
    resolveTargetAndRecord,
    completeAcquisition,
    markAcquisitionCompleted,
    acquireResourceWithOutcome,
    verifyResourceAcquisition,
  });

  const preparePayment = async () => {
    if (!id || !authenticated || !active() || !accepted || !quote?.checkoutRequired || !quote.checkoutEnabled || pointSpendRecorded || working) return;
    const generation = quoteGeneration.current;
    const current = () => active() && generation === quoteGeneration.current;
    setWorking(true);
    setError(null);
    try {
      const nextOrder = await createMarketplaceCommerceOrder(id, crypto.randomUUID());
      if (!current()) return;
      if (nextOrder.productId !== quote.productId || nextOrder.productType !== quote.productType
        || nextOrder.currency !== quote.currency || nextOrder.amount !== quote.amount) {
        setQuote(null);
        setAccepted(false);
        setOrder(null);
        setWidgets(null);
        if (nextOrder.amount === quote.amount || !Number.isSafeInteger(nextOrder.amount)) {
          setError(t("주문 정보가 견적과 달라요. 다시 시도해 주세요.", "The order differs from the quote. Please try again."));
          return;
        }
        setError(
          t(
            `서버에서 확인된 결제 금액(${formatKrw(nextOrder.amount)})이 화면에 표시된 금액(${formatKrw(quote.amount)})과 달라요. 잠시 후 다시 시도해 주세요.`,
            `The server-confirmed payment amount (${formatKrw(nextOrder.amount)}) differs from the quoted amount (${formatKrw(quote.amount)}). Please try again later.`,
          ),
        );
        return;
      }
      setOrder(nextOrder);
      if (nextOrder.provider === "mock") {
        setWidgets(null);
        return;
      }
      if (!nextOrder.clientKey) {
        throw new Error(t("결제 클라이언트 키가 준비되지 않았어요.", "The payment client key is not ready."));
      }
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      if (!current()) return;
      const factory = await loadTossPaymentsSdk();
      if (!current()) return;
      const nextWidgets = factory(nextOrder.clientKey).widgets({
        customerKey: factory.ANONYMOUS,
      });
      await nextWidgets.setAmount({ currency: "KRW", value: nextOrder.amount });
      if (!current()) return;
      await nextWidgets.renderPaymentMethods({
        selector: `#${paymentMethodsId}`,
        variantKey: "DEFAULT",
      });
      if (!current()) return;
      await nextWidgets.renderAgreement({
        selector: `#${paymentAgreementId}`,
        variantKey: "AGREEMENT",
      });
      if (!current()) return;
      setWidgets(nextWidgets);
    } catch (caught) {
      if (!current()) return;
      setOrder(null);
      setWidgets(null);
      // 공개 릴리스나 권한이 달라졌을 때 같은 동의로 주문 생성을 반복하지 않는다.
      if (httpStatus(caught) === 409) {
        setQuote(null);
        setAccepted(false);
      }
      const message = await getApiErrorMessage(caught, t("결제 준비에 실패했어요.", "Failed to prepare the payment."));
      if (current()) setError(message);
    } finally {
      if (active()) setWorking(false);
    }
  };

  const requestTossPayment = async () => {
    if (!authenticated || !active() || !accepted || !widgets || !order || working) return;
    setWorking(true);
    setError(null);
    try {
      const successUrl = new URL(checkoutHref(id), window.location.origin);
      successUrl.searchParams.set("payment", "success");
      const failUrl = new URL(checkoutHref(id), window.location.origin);
      failUrl.searchParams.set("payment", "fail");
      await widgets.requestPayment({
        orderId: order.orderId,
        orderName: order.productName,
        successUrl: successUrl.toString(),
        failUrl: failUrl.toString(),
      });
    } catch (caught) {
      await reportError(caught, t("결제창을 열지 못했어요.", "Could not open the payment window."));
      if (active()) setWorking(false);
    }
  };

  const confirmMockPayment = async () => {
    if (!authenticated || !active() || !accepted || !order?.mockPaymentKey || working) return;
    setWorking(true);
    setError(null);
    try {
      const confirmed = await confirmMarketplaceCommercePayment({
        paymentKey: order.mockPaymentKey,
        orderId: order.orderId,
        amount: order.amount,
      });
      if (!active()) return;
      setReceiptUrl(confirmed.receiptUrl);
      await completeAcquisition();
    } catch (caught) {
      await reportError(caught, t("개발용 결제 승인에 실패했어요.", "Failed to approve the development mock payment."));
    } finally {
      if (active()) setWorking(false);
    }
  };

  const acquireWithoutPayment = async () => {
    if (!authenticated || !active() || !quote || quote.checkoutRequired || working) return;
    setWorking(true);
    setError(null);
    try {
      await completeAcquisition();
    } catch (caught) {
      await reportError(caught, t("내 소재에 추가하지 못했어요.", "Could not add it to your assets."));
    } finally {
      if (active()) setWorking(false);
    }
  };

  const license = record ? marketLicenseMeta(record.license) : null;
  const loading = quoteLoading || resourceLoading;
  const studioHandoff = useMarketStudioHandoff(
    completedRecord ?? record ?? { id, kind: "asset", resourceVersion: "1.0.0" },
  );

  const more: MoreItem[] = [
    ...(record && quote ? [
      { label: copiedLink ? t("주소 복사됨", "Link copied") : t("결제 주소 복사", "Copy checkout link"), icon: copiedLink ? Check : Link2, onSelect: () => void copyCheckoutLink() },
      { label: t("견적·증빙 CSV", "Export quote CSV"), icon: FileSpreadsheet, onSelect: exportQuoteCsv },
    ] : []),
    { label: t("장바구니", "Cart"), icon: ShoppingCart, to: "/market/cart" },
    { label: t("내 소재", "My assets"), icon: Library, to: "/market/library" },
    { label: t("주문 내역", "Orders"), icon: ReceiptText, to: "/market/orders" },
    { label: t("마켓 홈", "Market home"), icon: Store, to: "/market" },
  ];
  const showsOffer = Boolean(record && quote && !loading && !completed);

  return (
    <Container size="wide" className="market-pay py-2 [word-break:keep-all] sm:py-5">
      <nav className="market-detail-head__bar" aria-label={t("마켓", "Market")}>
        <Link
          href={id ? "/market/resource/" + encodeURIComponent(id) : "/market/browse"}
          className="market-detail-head__back min-h-11 [word-break:keep-all]"
          aria-label={t("리소스 상세로 돌아가기", "Back to resource details")}
        >
          <ArrowLeft size={20} aria-hidden="true" />
          <span aria-hidden="true">{t("리소스", "Resource")}</span>
        </Link>
        {/* 결제는 보호 화면이라 알림 칸이 없다. 복사 결과를 머리 줄에 바로 적는다. */}
        {copyLinkFailed || copiedLink ? (
          <span role="status" className="text-sm text-fg-2">
            {copiedLink
              ? t("주소를 복사했어요", "The link is copied")
              : t("복사하지 못했어요. 브라우저 주소를 직접 복사해 주세요.", "Could not copy. Copy the URL from your browser.")}
          </span>
        ) : null}
        <MoreMenu label={t("더보기", "More")} items={more} />
      </nav>
      {showsOffer ? null : <h1 className="sr-only">{t("마켓 결제", "Market checkout")}</h1>}

          {loading ? (
            <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-fg-3">
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              {t("결제 정보를 확인하는 중…", "Checking payment information…")}
            </div>
          ) : notFound ? (
            <div className="py-10 text-center">
              <p className="text-sm text-fg-2">{t("결제할 리소스 정보를 찾을 수 없어요.", "The resource to pay for could not be found.")}</p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <Link href="/market/browse" className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11" })}>
                  {t("리소스 다시 찾기", "Find resources again")}
                </Link>
                <Link href="/market/wishlist" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                  {t("위시리스트에서 확인", "Check in wishlist")}
                </Link>
              </div>
            </div>
          ) : resourceError || !record ? (
            <div role="alert" className="py-10 text-center">
              <p className="text-sm font-semibold text-fg">{t("지금은 리소스 정보를 불러올 수 없어요", "Resource information is unavailable right now")}</p>
              <button
                type="button"
                disabled={working}
                onClick={reloadCheckoutInformation}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11 disabled:opacity-40" })}
              >
                {t("다시 시도", "Try again")}
              </button>
            </div>
          ) : !quote ? (
            <div role="alert" className="py-10 text-center">
              <p className="text-sm text-fg-2">
                {error ?? t("가격과 결제 정책을 불러오지 못했어요.", "Could not load the price and payment policy.")}
              </p>
              <button
                type="button"
                disabled={working}
                onClick={reloadQuote}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}
              >
                {t("다시 시도", "Try again")}
              </button>
            </div>
          ) : completed ? (
            <div className="space-y-4 py-8 text-center [word-break:keep-all]">
              <StatePicture art="stamp" />
              <div>
                <h2 className="text-lg font-bold text-fg">{t("구매 및 내 소재 추가가 완료됐어요", "Purchase complete — added to your assets")}</h2>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <Link href={studioHandoff.href} className={buttonClass({ variant: "solid", size: "md", className: "min-h-11 [word-break:keep-all]" })}>
                  {t("Studio에서 바로 쓰기", "Use in Studio now")}
                </Link>
                <Link href="/market/library" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 [word-break:keep-all]" })}>
                  {t("내 소재 보기", "View my assets")}
                </Link>
                {receiptUrl ? (
                  <a
                    href={receiptUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 [word-break:keep-all]" })}
                  >
                    {t("영수증 보기", "View receipt")}
                  </a>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <div className="mb-4">
                <AtelierPageVisualHero
                  {...resolveAtelierClarityHeroLocale("market-rights-checkout", isKo ? "ko" : "en")}
                  testId="market-checkout-visual-hero"
                />
              </div>
              <p className="mb-3 rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg-2 [word-break:keep-all]">
                {t("베타 기간에는 실제 결제가 진행되지 않아요.", "No real payment is taken during the beta.")}
              </p>
              <div className="market-pay__sheet">
              <div aria-hidden="true" className="market-pay__cover"><MarketResourceCover record={record} /></div>
              <div className="market-pay__line [word-break:keep-all]">
                <h1>{record.name}</h1>
                <strong className="tabular-nums"><span className="sr-only">{t("이용 비용", "Price")} </span><span>{quote.checkoutRequired ? formatKrw(quote.amount) : t("무료", "Free")}</span></strong>
              </div>
              <div className="grid gap-3">
              {quote.checkoutRequired ? (
                <>
                  {!authenticated ? (
                    <div className="grid gap-2 text-sm text-fg-2 [word-break:keep-all]">
                      {t("로그인하면 결제와 구매 권한이 내 계정에 남아요.", "Sign in to link the payment and purchase rights to your account.")}
                      <button
                        type="button"
                        onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "market-checkout", mode: "login" })}
                        className={buttonClass({ variant: "solid", size: "md", className: "min-h-12 w-full [word-break:keep-all]" })}
                      >
                        {t("로그인", "Sign in")}
                      </button>
                    </div>
                  ) : (
                    <>
                      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm text-fg [word-break:keep-all]">
                        <input
                          type="checkbox"
                          checked={accepted}
                          onChange={(event) => setAccepted(event.target.checked)}
                          className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent focus:ring-accent"
                        />
                        <span className="leading-relaxed">
                          {t("표시된 가격, 환불·이용 정책과 리소스 라이선스를 확인했으며 구매에 동의해요.", "I have reviewed the displayed price, refund/usage policy, and resource license, and I agree to purchase.")}
                        </span>
                      </label>

                      {!quote.checkoutEnabled ? (
                        <div className="rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-fg [word-break:keep-all]">
                          {isNativePurchaseUnavailable(quote) ? nativePurchaseUnavailableMessage(t) : t("결제 서비스 준비 중이에요. 잠시 후 다시 시도해 주세요.", "Payment checkout is being set up. Please try again later.")}
                        </div>
                      ) : (
                        <>
                          {order?.provider === "toss" ? (
                            <div className="space-y-2">
                              <div id={paymentMethodsId} className="min-h-24 rounded-xl border border-line bg-panel" />
                              <div id={paymentAgreementId} className="min-h-16 rounded-xl border border-line bg-panel" />
                            </div>
                          ) : null}

                          {!order ? (
                            <button
                              type="button"
                              disabled={!accepted || pointSpendRecorded || working}
                              onClick={() => void preparePayment()}
                              className={buttonClass({
                                variant: "solid",
                                size: "md",
                                className: "min-h-11 w-full gap-2 tabular-nums disabled:opacity-40 [word-break:keep-all]",
                              })}
                            >
                              <CreditCard className="size-4" aria-hidden="true" />
                              {working ? t("결제 준비 중…", "Preparing payment…") : t(`${formatKrw(quote.amount)} 결제 준비`, `Prepare ${formatKrw(quote.amount)} payment`)}
                            </button>
                          ) : order.provider === "mock" ? (
                            <button
                              type="button"
                              disabled={!accepted || working}
                              onClick={() => void confirmMockPayment()}
                              className={buttonClass({
                                variant: "solid",
                                size: "md",
                                className: "min-h-11 w-full [word-break:keep-all]",
                              })}
                            >
                              {working ? t("승인 중…", "Approving…") : t("개발용 모의 결제 승인", "Approve development mock payment")}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!accepted || !widgets || working}
                              onClick={() => void requestTossPayment()}
                              className={buttonClass({
                                variant: "solid",
                                size: "md",
                                className: "min-h-11 w-full gap-2 tabular-nums disabled:opacity-40 [word-break:keep-all]",
                              })}
                            >
                              <CreditCard className="size-4" aria-hidden="true" />
                              {working ? t("결제창 여는 중…", "Opening payment window…") : t(`${formatKrw(order.amount)} 결제하기`, `Pay ${formatKrw(order.amount)}`)}
                            </button>
                          )}
                        </>
                      )}

                      <MarketPointPurchaseOption
                        resourceId={activeTargetId ?? record.id}
                        resourceName={record.name}
                        krwAmount={quote.amount}
                        agreed={accepted}
                        submitting={working}
                        serverCreditCharged={canVerifyAcquisition}
                        nativePurchaseUnavailable={isNativePurchaseUnavailable(quote)}
                        onPurchase={() => void purchaseWithPoints()}
                        onVerifyAcquisition={() => void verifyPointAcquisition()}
                      />
                    </>
                  )}
                </>
              ) : !authenticated ? (
                <div className="grid gap-2 text-sm text-fg-2">
                  {t("무료 소재도 로그인해야 내 소재에 담겨요.", "Sign-in is required to add even free resources to your assets.")}
                  <button
                    type="button"
                    onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "market-checkout", mode: "login" })}
                    className={buttonClass({ variant: "solid", size: "md", className: "min-h-12 w-full" })}
                  >
                    {t("로그인하고 계속", "Sign in and continue")}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={working}
                  onClick={() => void acquireWithoutPayment()}
                  className={buttonClass({
                    variant: "solid",
                    size: "md",
                    className: "min-h-11 w-full disabled:opacity-40",
                  })}
                >
                  {working ? t("내 소재에 추가 중…", "Adding to your assets…") : t("무료로 내 소재에 추가", "Add to my assets for free")}
                </button>
              )}

              {working && new URLSearchParams(location.search).get("payment") === "success" ? (
                <div role="status" className="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/5 p-3 text-xs text-fg-2">
                  <Loader2 className="size-4 animate-spin motion-reduce:animate-none text-accent" aria-hidden="true" />
                  {t("결제 승인과 계정 권한을 확인하고 있어요.", "Confirming the payment approval and account rights.")}
                </div>
              ) : null}

              {error ? (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-bad/40 bg-bad/10 p-3 text-xs leading-relaxed text-fg">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              ) : null}
              </div>
              <MarketCheckoutPolicyDetails license={license} quote={quote}>
                <p>{t("서버에서 상품과 금액을 다시 확인한 뒤 결제를 승인하고 계정에 이용 권한을 남겨요. 다른 기기에서도 다시 받을 수 있어요.", "The server re-validates the product and amount, approves the payment, and saves usage rights to your account so you can download again on other devices.")}</p>
                <p className="tabular-nums">{record.publisher.name} · v{record.resourceVersion}</p>
                <SurfaceTelemetryAudioHud
                  testId="market-checkout-telemetry-hud"
                  locale={isKo ? "ko" : "en"}
                  title={t("확인한 단계", "Checked steps")}
                  summaryBadge={quote.checkoutRequired ? t("유료 검증", "Paid check") : t("무료 검증", "Free check")}
                  segments={[
                    { id: "quote", label: t("서버 견적", "Server quote"), value: 1, tone: "good" },
                    { id: "consent", label: t("약관 동의", "Terms agreed"), value: !quote.checkoutRequired || accepted ? 1 : 0, tone: "accent" },
                    { id: "order", label: t("주문 준비", "Order ready"), value: order ? 1 : 0, tone: "cool" },
                  ]}
                />
              </MarketCheckoutPolicyDetails>
            </div>
            </>
          )}
    </Container>
  );
}
