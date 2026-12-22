import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  Link2,
  Loader2,
  ShieldCheck,
  WalletCards,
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
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketResourceCover } from "../components/MarketResourceCover";
import { useMarketLibrary } from "../hooks/use-market-library";
import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { marketLicenseMeta } from "../models/market-kind";
import { isMarketQuoteForRecord, paymentMethodLabel } from "../models/market-quote";

import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import Link from "@/shared/navigation/router-link";
import {
  getCreatorMarketplaceResource,
  resolveCreatorMarketplaceCloudLibraryAcquisitionTarget,
} from "@/platform/creator-marketplace-client";
import { getApiErrorMessage, httpStatus } from "@/platform/api";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { loadTossPaymentsSdk } from "@/platform/toss-payments-sdk";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";
import { buildCheckoutQuoteCsv } from "./market-checkout-quote-csv";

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
  const { acquireResource } = useMarketLibrary();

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

  const completeAcquisition = useCallback(async () => {
    if (!active()) return;
    if (!id) throw new Error(t("리소스 식별자가 없어요.", "Missing resource identifier."));
    const target = await resolveCreatorMarketplaceCloudLibraryAcquisitionTarget(id);
    if (!active()) return;
    if (target.state !== "available") {
      throw new Error(t("결제는 확인됐지만 현재 공개된 설치 대상을 찾을 수 없어요.", "Payment is confirmed, but no currently available install target was found."));
    }
    const currentId = target.currentHead.id;
    const targetRecord = record?.id === currentId
      ? record
      : await getCreatorMarketplaceResource(currentId);
    if (!active()) return;
    const acquired = await acquireResource(targetRecord, target.logicalPackId);
    if (!active()) return;
    if (!acquired) {
      throw new Error(t("결제는 확인됐지만 내 소재 보관을 완료하지 못했어요. 주문 내역은 유지돼요.", "Payment is confirmed, but adding to your assets did not complete. Your order history is kept."));
    }
    setCompleted(true);
    return currentId;
  }, [acquireResource, active, id, record, t]);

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

  const preparePayment = async () => {
    if (!id || !authenticated || !active() || !accepted || !quote?.checkoutRequired || !quote.checkoutEnabled || working) return;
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

  return (
    <Container size="wide" className="py-7 sm:py-10">
      <MarketNavHeader />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={id ? "/market/resource/" + encodeURIComponent(id) : "/market/browse"}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-fg-2 hover:text-fg"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t("리소스 상세로 돌아가기", "Back to resource details")}
        </Link>
        {record && quote ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="market-checkout-copy-link"
              onClick={() => void copyCheckoutLink()}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 text-xs" })}
            >
              {copiedLink ? <Check className="size-3.5 text-good" aria-hidden="true" /> : <Link2 className="size-3.5" aria-hidden="true" />}
              {copiedLink ? t("주소 복사됨", "Link copied") : t("결제 주소 복사", "Copy checkout link")}
            </button>
            {copyLinkFailed ? (
              <span role="status" className="text-xs text-fg-2">
                {t("복사하지 못했어요. 브라우저 주소를 직접 복사해 주세요.", "Could not copy. Copy the URL from your browser.")}
              </span>
            ) : null}
            <button
              type="button"
              data-testid="market-checkout-export-quote-csv"
              onClick={exportQuoteCsv}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 text-xs" })}
            >
              <FileSpreadsheet className="size-3.5" aria-hidden="true" />
              {t("견적·증빙 CSV", "Export quote CSV")}
            </button>
          </div>
        ) : null}
      </div>

      <div className="mx-auto mt-4 max-w-3xl">
        <div className="rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-7">
          <div className="flex items-start gap-3 border-b border-line pb-5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <WalletCards className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-fg">{t("마켓 결제", "Market checkout")}</h1>
              <p className="mt-1 text-xs leading-relaxed text-fg-3">
                {t("서버에서 상품과 금액을 다시 검증한 뒤 결제를 승인하고 계정 이용 권한을 부여해요.", "The server re-validates the product and amount, then approves the payment and grants usage rights to your account.")}
              </p>
            </div>
          </div>

          {loading ? (
            <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-fg-3">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {t("결제 정보를 확인하는 중…", "Checking payment information…")}
            </div>
          ) : notFound ? (
            <div className="py-10 text-center">
              <p className="text-sm text-fg-2">{t("결제할 리소스 정보를 찾을 수 없어요.", "The resource to pay for could not be found.")}</p>
              <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-fg-3">
                {t("링크가 만료되었거나 리소스가 내려갔을 수 있어요. 마켓에서 다시 찾거나 위시리스트를 확인해 보세요.", "The link may have expired or the resource may have been taken down. Search the market again or check your wishlist.")}
              </p>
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
              <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-fg-3">
                {t("네트워크 상태를 확인한 뒤 다시 시도해 주세요. 같은 리소스의 결제 정보로 돌아가요.", "Check your network connection and try again to return to checkout for this resource.")}
              </p>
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
            <div className="space-y-4 py-8 text-center">
              <CheckCircle2 className="mx-auto size-12 text-good" aria-hidden="true" />
              <div>
                <h2 className="text-lg font-bold text-fg">{t("구매 및 내 소재 추가가 완료됐어요", "Purchase complete — added to your assets")}</h2>
                <p className="mt-1 text-sm text-fg-2">
                  {t("계정에 이용 권한이 기록되어 다른 기기에서도 다시 확인할 수 있어요.", "Usage rights are recorded on your account, so you can access them again on other devices.")}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <Link href="/market/library" className={buttonClass({ variant: "solid", size: "md", className: "min-h-11" })}>
                  {t("내 소재 보기", "View my assets")}
                </Link>
                {receiptUrl ? (
                  <a
                    href={receiptUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                  >
                    {t("영수증 보기", "View receipt")}
                  </a>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="space-y-5 pt-5">
              <SurfaceTelemetryAudioHud
                testId="market-checkout-telemetry-hud"
                locale={isKo ? "ko" : "en"}
                title={t("결제·권한 부여 검증 단계", "Checkout & entitlement verification")}
                summaryBadge={quote.checkoutRequired ? t("유료 검증", "Paid check") : t("무료 검증", "Free check")}
                segments={[
                  { id: "quote", label: t("서버 견적", "Server quote"), value: 1, tone: "good" },
                  { id: "consent", label: t("약관 동의", "Terms agreed"), value: !quote.checkoutRequired || accepted ? 1 : 0, tone: "accent" },
                  { id: "order", label: t("주문 준비", "Order ready"), value: order ? 1 : 0, tone: "cool" },
                ]}
              />
              <section className="rounded-xl border border-line bg-panel p-4">
                <div className="flex items-start justify-between gap-4">
                  <div aria-hidden="true" className="relative hidden aspect-[16/10] w-28 shrink-0 overflow-hidden rounded-lg border border-line/70 sm:block">
                    <MarketResourceCover record={record} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-fg">{record.name}</p>
                    <p className="mt-1 text-xs text-fg-3">
                      {record.publisher.name} · v{record.resourceVersion}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-semibold uppercase tracking-wide text-fg-3">
                      {t("이용 비용", "Price")}
                    </p>
                    <p className="mt-0.5 text-lg font-extrabold text-fg">
                      {quote.checkoutRequired ? formatKrw(quote.amount) : t("무료", "Free")}
                    </p>
                  </div>
                </div>
                {license ? (
                  <div className="mt-3 border-t border-line pt-3 text-xs text-fg-2">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <ShieldCheck className="size-3.5 text-good" aria-hidden="true" />
                      {license.label}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-fg-3">
                      {license.summary}
                    </p>
                  </div>
                ) : null}
              </section>

              <section className="rounded-xl border border-accent/25 bg-accent/5 p-4">
                <p className="text-xs font-semibold text-fg">
                  {t("현재 운영 정책", "Current operation policy")} · {quote.operationMode === "free" ? t("무료", "Free") : t("유료", "Paid")}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-fg-2">
                  {quote.policyNotice}
                </p>
              </section>

              {quote.checkoutRequired ? (
                <>
                  <section>
                    <p className="mb-2 text-xs font-semibold text-fg">{t("지원 결제수단", "Supported payment methods")}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {quote.paymentMethods.map((method) => (
                        <span
                          key={method}
                          className="rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-fg-2"
                        >
                          {paymentMethodLabel(method, t)}
                        </span>
                      ))}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-fg-3">
                      {t("실제 표시되는 간편결제는 PG 계약, 브라우저·기기, 카드사 지원 여부에 따라 달라질 수 있어요.", "The express payment options actually shown may vary depending on the PG contract, browser/device, and card issuer support.")}
                    </p>
                  </section>

                  {!authenticated ? (
                    <div className="rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-fg">
                      {t("결제와 구매 권한을 계정에 연결하려면 먼저 로그인해 주세요.", "Please sign in first to link the payment and purchase rights to your account.")}
                      <button
                        type="button"
                        onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "market-checkout", mode: "login" })}
                        className="ml-2 min-h-11 font-semibold text-accent underline"
                      >
                        {t("로그인", "Sign in")}
                      </button>
                    </div>
                  ) : !quote.checkoutEnabled ? (
                    <div className="rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-fg">
                      {t("운영 모드는 유료지만 PG 키 또는 계약 설정이 아직 준비되지 않아 결제를 시작할 수 없어요.", "Operation mode is paid, but the PG key or contract setup is not ready yet, so payment cannot start.")}
                    </div>
                  ) : (
                    <>
                      <label className="flex min-h-11 cursor-pointer items-start gap-2 rounded-xl border border-line bg-panel p-3 text-xs text-fg-2">
                        <input
                          type="checkbox"
                          checked={accepted}
                          onChange={(event) => setAccepted(event.target.checked)}
                          className="mt-0.5 rounded border-line text-accent focus:ring-accent"
                        />
                        <span className="leading-relaxed">
                          {t("표시된 가격, 환불·이용 정책과 리소스 라이선스를 확인했으며 구매에 동의해요.", "I have reviewed the displayed price, refund/usage policy, and resource license, and I agree to purchase.")}
                        </span>
                      </label>

                      {order?.provider === "toss" ? (
                        <div className="space-y-2">
                          <div id={paymentMethodsId} className="min-h-24 rounded-xl border border-line bg-panel" />
                          <div id={paymentAgreementId} className="min-h-16 rounded-xl border border-line bg-panel" />
                        </div>
                      ) : null}

                      {!order ? (
                        <button
                          type="button"
                          disabled={!accepted || working}
                          onClick={() => void preparePayment()}
                          className={buttonClass({
                            variant: "solid",
                            size: "md",
                            className: "min-h-11 w-full gap-2 disabled:opacity-40",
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
                            className: "min-h-11 w-full",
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
                            className: "min-h-11 w-full gap-2 disabled:opacity-40",
                          })}
                        >
                          <CreditCard className="size-4" aria-hidden="true" />
                          {working ? t("결제창 여는 중…", "Opening payment window…") : t(`${formatKrw(order.amount)} 결제하기`, `Pay ${formatKrw(order.amount)}`)}
                        </button>
                      )}
                    </>
                  )}
                </>
              ) : !authenticated ? (
                <div className="rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-fg">
                  {t("무료 리소스도 내 소재에 추가하려면 로그인이 필요해요.", "Sign-in is required to add even free resources to your assets.")}
                  <button
                    type="button"
                    onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "market-checkout", mode: "login" })}
                    className={buttonClass({ variant: "solid", size: "sm", className: "ml-2 min-h-11" })}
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
                  <Loader2 className="size-4 animate-spin text-accent" aria-hidden="true" />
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
          )}
        </div>
      </div>
    </Container>
  );
}
