import * as Dialog from "@radix-ui/react-dialog";
import type { CommerceOrderPublicEntry, CommerceOrderReceipt, CommerceOrderStatus } from "@toonstudio/contracts/commerce";
import { AlertTriangle, ExternalLink, LoaderCircle, ReceiptText, RefreshCw, X } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

import {
  cancelMyCommerceOrder,
  fetchMyCommerceOrderReceipt,
  isCommerceOrderAlreadyConsumedError,
} from "../commerce-api";
import { formatMarketDateTime } from "../models/market-kind";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface MarketOrderReceiptDialogProps {
  readonly order: CommerceOrderPublicEntry | null;
  readonly initialMode?: "receipt" | "cancel";
  readonly onClose: () => void;
  readonly onCanceled?: (updated: CommerceOrderPublicEntry) => void;
}

const KRW_FORMATTER = new Intl.NumberFormat("ko-KR");
const formatKrw = (amount: number): string => `₩${KRW_FORMATTER.format(amount)}`;

function ReceiptRow({ label, value, mono = false, strong = false }: {
  readonly label: string; readonly value: ReactNode; readonly mono?: boolean; readonly strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 tabular-nums">
      <dt className="text-fg-3">{label}</dt>
      <dd className={`text-right ${mono ? "font-mono" : ""} ${strong ? "font-bold text-fg" : "font-medium text-fg-2"}`}>{value}</dd>
    </div>
  );
}

function receiptStatusLabel(status: CommerceOrderStatus, t: (ko: string, en: string) => string): string {
  switch (status) {
    case "DONE": return t("결제 완료", "Paid");
    case "CANCELED": return t("결제 취소", "Canceled");
    case "PARTIAL_CANCELED": return t("부분 환불", "Partially refunded");
    case "WAITING_FOR_DEPOSIT": return t("입금 대기", "Waiting for deposit");
    case "READY":
    case "IN_PROGRESS": return t("결제 진행 중", "In progress");
    case "ABORTED":
    case "EXPIRED": return t("실패·만료", "Aborted / Expired");
  }
}

function receiptProviderLabel(
  provider: CommerceOrderReceipt["provider"],
  method: string | undefined,
  t: (ko: string, en: string) => string,
): string {
  if (provider === "studio_credit") return t("스튜디오 크레딧", "Studio Credits");
  if (provider === "mock") return t("테스트 결제", "Test payment");
  return method ? `Toss Payments · ${method}` : "Toss Payments";
}

function isAbortError(error: unknown): boolean {
  return (error instanceof DOMException || error instanceof Error) && error.name === "AbortError";
}

export function MarketOrderReceiptDialog({
  order,
  initialMode = "receipt",
  onClose,
  onCanceled,
}: MarketOrderReceiptDialogProps) {
  const t = useBilingual("MarketOrdersPage");
  const reasonId = useId();
  const [receipt, setReceipt] = useState<CommerceOrderReceipt | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [cancelMode, setCancelMode] = useState(initialMode === "cancel");
  const [cancelReason, setCancelReason] = useState("");
  const [canceling, setCanceling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const orderId = order?.orderId ?? null;

  useEffect(() => {
    setCancelMode(initialMode === "cancel");
    setCancelReason("");
    setCancelError(null);
  }, [initialMode, orderId]);

  useEffect(() => {
    if (!orderId) { setReceipt(null); setLoadError(null); setLoading(false); return undefined; }
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    setReceipt(null);
    void fetchMyCommerceOrderReceipt(orderId, controller.signal)
      .then((next) => { if (!controller.signal.aborted) { setReceipt(next); setLoading(false); } })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || isAbortError(caught)) return;
        setLoadError(
          caught instanceof Error && caught.message.trim()
            ? caught.message.trim()
            : t("전자 영수증을 불러오지 못했어요.", "Could not load the electronic receipt."),
        );
        setLoading(false);
      });
    return () => controller.abort();
  }, [orderId, reloadTick, t]);

  if (!order) return null;

  const canCancel = order.status === "DONE" && order.cancelable === true && (!receipt || receipt.status === "DONE");
  const isCreditOrder = (receipt?.provider ?? order.provider) === "studio_credit";
  const creditAmount = receipt?.creditAmount ?? order.creditAmount ?? Math.round((receipt?.totalAmount ?? order.amount) / 10);
  const refundedCredits = receipt?.refundedCredits ?? order.refundedCredits ?? 0;
  const externalReceiptUrl = (receipt?.providerReceiptUrl || order.receiptUrl || "").trim();

  const handleConfirmCancel = async () => {
    if (!canCancel || canceling) return;
    setCanceling(true);
    setCancelError(null);
    try {
      const updated = await cancelMyCommerceOrder(order.orderId, cancelReason.trim() || undefined);
      onCanceled?.(updated);
      onClose();
    } catch (caught: unknown) {
      const consumed = typeof isCommerceOrderAlreadyConsumedError === "function" && isCommerceOrderAlreadyConsumedError(caught);
      const fallback = consumed
        ? t("이미 다운로드하거나 스튜디오에서 사용한 주문은 직접 취소할 수 없어요.", "Used orders cannot be self-canceled.")
        : t("결제를 취소하지 못했어요. 잠시 후 다시 시도해 주세요.", "Could not cancel the order.");
      setCancelError(caught instanceof Error && caught.message.trim() ? caught.message.trim() : fallback);
    } finally {
      setCanceling(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !canceling) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[180] bg-[oklch(0.12_0.012_70/0.68)]" />
        <Dialog.Content
          aria-modal="true"
          onEscapeKeyDown={(event) => { if (canceling) event.preventDefault(); }}
          onPointerDownOutside={(event) => { if (canceling) event.preventDefault(); }}
          className="fixed left-1/2 top-1/2 z-[181] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-line-strong bg-panel p-5 shadow-2xl focus:outline-none sm:p-6 [word-break:keep-all]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent/25 bg-accent-soft text-accent">
                <ReceiptText className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <Dialog.Title className="text-base font-bold text-fg">{t("전자 영수증", "Electronic receipt")}</Dialog.Title>
                <Dialog.Description className="mt-1 text-xs leading-relaxed text-fg-3">
                  {order.productName} · #{order.orderId}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                disabled={canceling}
                aria-label={t("영수증 창 닫기", "Close receipt dialog")}
                className="inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-45"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <div className="mt-5 space-y-4">
            {loading ? (
              <div role="status" className="flex flex-col items-center gap-2 rounded-xl border border-line bg-card p-6 text-center text-xs text-fg-2">
                <LoaderCircle className="size-6 animate-spin motion-reduce:animate-none text-accent" aria-hidden="true" />
                <span>{t("전자 영수증을 불러오고 있어요…", "Loading electronic receipt…")}</span>
              </div>
            ) : loadError ? (
              <div role="alert" className="rounded-xl border border-bad/40 bg-bad/10 p-4 text-xs text-fg">
                <p className="font-semibold text-bad">{loadError}</p>
                <button type="button" onClick={() => setReloadTick((v) => v + 1)} className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11 gap-1.5" })}>
                  <RefreshCw className="size-3.5" aria-hidden="true" /> {t("다시 불러오기", "Retry")}
                </button>
              </div>
            ) : receipt ? (
              <dl className="divide-y divide-line rounded-xl border border-line bg-card text-xs">
                <ReceiptRow label={t("주문번호", "Order ID")} value={receipt.orderId} mono />
                <ReceiptRow label={t("소재명", "Asset")} value={receipt.resourceTitle} strong />
                <ReceiptRow label={t("상태", "Status")} value={receiptStatusLabel(receipt.status, t)} strong />
                <ReceiptRow label={t("결제 수단", "Payment method")} value={receiptProviderLabel(receipt.provider, receipt.method, t)} />
                <ReceiptRow label={t("총 결제 금액", "Total amount")} value={formatKrw(receipt.totalAmount)} strong />
                <ReceiptRow label={t("남은 결제 잔액", "Remaining balance")} value={formatKrw(receipt.balanceAmount)} strong />
                {isCreditOrder ? <ReceiptRow label={t("사용 크레딧", "Credits spent")} value={`${KRW_FORMATTER.format(creditAmount)} C`} strong /> : null}
                {isCreditOrder && (refundedCredits > 0 || receipt.status === "CANCELED") ? (
                  <ReceiptRow label={t("환불 크레딧", "Refunded credits")} value={`${KRW_FORMATTER.format(refundedCredits)} C`} />
                ) : null}
                {receipt.approvedAt ? <ReceiptRow label={t("승인 시각", "Approved at")} value={formatMarketDateTime(receipt.approvedAt)} /> : null}
                {receipt.canceledAt ? <ReceiptRow label={t("취소 시각", "Canceled at")} value={formatMarketDateTime(receipt.canceledAt)} /> : null}
                {receipt.cancelReason ? <ReceiptRow label={t("취소 사유", "Cancel reason")} value={receipt.cancelReason} /> : null}
                <ReceiptRow label={t("영수증 발행 시각", "Issued at")} value={formatMarketDateTime(receipt.issuedAt)} />
              </dl>
            ) : null}

            {externalReceiptUrl ? (
              <a
                href={externalReceiptUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 w-full justify-center gap-1.5 text-xs" })}
              >
                {t("결제사 원본 전표 열기", "Open provider receipt")}
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            ) : null}

            {cancelMode && canCancel ? (
              <div className="space-y-3 rounded-xl border border-warn/40 bg-warn/10 p-4 text-xs">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-bold text-fg">{t("미사용 주문 결제 취소 확인", "Confirm unused order cancellation")}</p>
                    <p className="leading-relaxed text-fg-2">
                      {isCreditOrder
                        ? t("아직 다운로드하거나 스튜디오에서 사용하지 않은 주문만 취소할 수 있어요. 취소하면 사용한 크레딧이 지갑으로 환불되고 소재 이용 권한이 회수돼요.", "Only unused orders can be self-canceled. Credits return to your wallet and access is revoked.")
                        : t("아직 다운로드하거나 스튜디오에서 사용하지 않은 주문만 취소할 수 있어요. 취소하면 결제가 환불되고 소재 이용 권한이 회수돼요.", "Only unused orders can be self-canceled. Payment is refunded and access is revoked.")}
                    </p>
                  </div>
                </div>
                <label htmlFor={reasonId} className="block font-semibold text-fg">{t("취소 사유 (선택)", "Cancel reason (optional)")}</label>
                <input
                  id={reasonId}
                  type="text"
                  maxLength={200}
                  value={cancelReason}
                  onChange={(event) => setCancelReason(event.target.value)}
                  placeholder={t("단순 변심 등 사유를 적을 수 있어요.", "Optional reason for cancellation")}
                  className="min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none focus:border-accent"
                />
                {cancelError ? <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 font-medium text-bad">{cancelError}</p> : null}
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" disabled={canceling} onClick={() => { setCancelMode(false); setCancelError(null); }} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                    {t("돌아가기", "Back")}
                  </button>
                  <button type="button" disabled={canceling} onClick={() => void handleConfirmCancel()} className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 gap-1.5 bg-bad text-on-accent hover:opacity-90" })}>
                    {canceling ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                    {canceling ? t("취소 처리 중…", "Canceling…") : t("취소 확정", "Confirm cancel")}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
            {!cancelMode && canCancel ? (
              <button type="button" onClick={() => { setCancelMode(true); setCancelError(null); }} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 border-bad/40 text-bad hover:bg-bad/10" })}>
                {t("결제 취소", "Cancel order")}
              </button>
            ) : null}
            <Dialog.Close asChild>
              <button type="button" disabled={canceling} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                {t("닫기", "Close")}
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
