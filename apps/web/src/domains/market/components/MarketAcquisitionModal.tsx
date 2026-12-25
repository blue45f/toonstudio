import { marketStatusText } from "../market-status-i18n";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Compass,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useModalFocus } from "@/shared/lib/use-modal-focus";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";

import { getMarketplaceCommerceQuote } from "../commerce-api";
import { MarketPointPurchaseOption } from "./MarketPointPurchaseOption";
import { useMarketCardPrice } from "./use-market-card-price";
import { isNativePurchaseUnavailable, nativePurchaseUnavailableMessage } from "../models/market-quote";
import { executeMarketplaceCreditPayment } from "../models/market-credit-payment";
import { useMarketCart } from "../hooks/use-market-cart";
import { useMarketLibrary } from "../hooks/use-market-library";
import {
  resolveCurrentMarketAcquisitionRecord,
} from "../models/market-acquisition-target";
import type {
  ResolvedMarketAcquisitionRecord,
} from "../models/market-acquisition-target";
import { marketKindMeta, marketLicenseMeta } from "../models/market-kind";
import { marketStudioHandoff, marketStudioResourceHref } from "../models/market-studio-handoff";

import type { MarketStudioHandoff } from "../models/market-studio-handoff";
import {
  ownedResourceIds,
  pointPriceForKrw,
  useAssetPointsStore,
  useCurrentOwnerAssetPointEvents,
} from "@/domains/account/public/asset-points";
import { getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";

interface MarketAcquisitionModalProps {
  open: boolean;
  onClose: () => void;
  record: CreatorMarketplaceResourceRecord;
  studioHandoff: MarketStudioHandoff;
  onAcquiredSuccess?: () => void;
}

function isAbortError(error: unknown): boolean {
  return Boolean(
    error
    && typeof error === "object"
    && "name" in error
    && (error as { name?: unknown }).name === "AbortError"
  );
}

function isLikelyNetworkError(message: string): boolean {
  return /failed to fetch|networkerror|load failed|network request failed|fetch failed|http 5\d\d|econn/iu.test(message);
}

function formatAcquisitionFailureMessage(caught: unknown, isFreeAccess: boolean): string {
  const raw = caught instanceof Error ? caught.message.trim() : "";
  if (!raw || isLikelyNetworkError(raw)) {
    return isFreeAccess
      ? "지금은 서버에 연결할 수 없어 계정에 보관하지 못했어요. 네트워크를 확인한 뒤 다시 시도하거나 아래 버튼으로 Studio에서 먼저 열어 보세요."
      : "지금은 서버에 연결할 수 없어 계정에 보관하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.";
  }
  return raw;
}

export function MarketAcquisitionModal(props: MarketAcquisitionModalProps) {
  const session = useSession();
  const ownerId = session.ready && session.status === "authenticated"
    ? session.data.user.id ?? null
    : null;
  const sessionRevision = getAuthSessionRevision();
  // 같은 상품이라도 계정·세션·작업 대상이 바뀌면 견적과 동의를 재사용하지 않는다.
  const identity = JSON.stringify([
    props.record.id, props.record.resourceVersion, props.record.manifestHash,
    props.studioHandoff.href, session.ready, session.status, ownerId, sessionRevision,
  ]);
  return props.open ? (
    <MarketAcquisitionSessionModal
      key={identity}
      {...props}
      ownerId={ownerId}
      sessionRevision={sessionRevision}
    />
  ) : null;
}

function MarketAcquisitionSessionModal({
  onClose,
  record,
  studioHandoff,
  onAcquiredSuccess,
  ownerId,
  sessionRevision,
}: MarketAcquisitionModalProps & { readonly ownerId: string | null; readonly sessionRevision: number }) {
  const t = useT();
  const navigate = useNavigate();
  const { acquireResource, acquireResourceWithOutcome, verifyResourceAcquisition } = useMarketLibrary();
  const { removeFromCart } = useMarketCart();
  const pointEvents = useCurrentOwnerAssetPointEvents();
  const dialogRef = useRef<HTMLDivElement>(null);
  const acquisitionAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const [agreed, setAgreed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [versionNotice, setVersionNotice] = useState<string | null>(null);
  const [quote, setQuote] = useState<MarketplaceCommerceQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteRetryNonce, setQuoteRetryNonce] = useState(0);
  const [acquisition, setAcquisition] =
    useState<ResolvedMarketAcquisitionRecord | null>(null);
  const [serverChargedRecord, setServerChargedRecord] =
    useState<CreatorMarketplaceResourceRecord | null>(null);
  const serverChargedRecordRef = useRef<CreatorMarketplaceResourceRecord | null>(null);
  const sessionCurrent = useCallback(() =>
    getAuthUserId() === ownerId && getAuthSessionRevision() === sessionRevision,
  [ownerId, sessionRevision]);
  const active = useCallback((controller?: AbortController) =>
    mountedRef.current && sessionCurrent()
    && (!controller || (!controller.signal.aborted && acquisitionAbortRef.current === controller)),
  [sessionCurrent]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      acquisitionAbortRef.current?.abort();
      acquisitionAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const resourceId = acquisition?.record.id ?? record.id;
    setQuoteLoading(true);
    setQuoteError(null);
    void getMarketplaceCommerceQuote(resourceId, controller.signal)
      .then((next) => {
        if (controller.signal.aborted || !active()) return;
        setQuote(next);
        setQuoteError(null);
      })
      .catch(() => {
        if (controller.signal.aborted || !active()) return;
        setQuote(null);
        setQuoteError(t("market.acquisition.quoteLoadFailed", "가격과 결제 정책을 불러오지 못했어요. 네트워크를 확인한 뒤 다시 열어 주세요."));
      })
      .finally(() => {
        if (!controller.signal.aborted && active()) setQuoteLoading(false);
      });
    return () => controller.abort();
  }, [acquisition?.record.id, active, quoteRetryNonce, record.id, t]);

  const activeRecord = acquisition?.record ?? record;
  const verifyTargetRecord = serverChargedRecord ?? activeRecord;
  const cardPrice = useMarketCardPrice(activeRecord);
  const canOpenWithoutSaving =
    activeRecord.access === "free"
    && cardPrice.kind !== "paid"
    && cardPrice.kind !== "paid-unknown";
  const ownedIds = ownedResourceIds(pointEvents);
  const localPointSpendRecorded =
    ownedIds.has(verifyTargetRecord.id) || ownedIds.has(activeRecord.id);
  const canVerifyAcquisition = localPointSpendRecorded || serverChargedRecord !== null;
  const pointSpendRecorded = canVerifyAcquisition;
  const activeHandoff = marketStudioHandoff(activeRecord);
  const kind = marketKindMeta(activeRecord.kind);
  const license = marketLicenseMeta(activeRecord.license);
  const closeModal = () => {
    mountedRef.current = false;
    acquisitionAbortRef.current?.abort();
    acquisitionAbortRef.current = null;
    onClose();
  };
  useModalFocus(dialogRef, true, { onEscape: closeModal });

  const handleAcquire = async () => {
    if (!agreed || submitting || acquisitionAbortRef.current || !active() || pointSpendRecorded) return;

    const controller = new AbortController();
    acquisitionAbortRef.current = controller;
    setSubmitting(true);
    setError(null);

    try {
      const resolved = await resolveCurrentMarketAcquisitionRecord(activeRecord, {
        signal: controller.signal,
      });
      if (!active(controller)) return;

      const retainedResolution = acquisition?.redirectedToCurrentHead
        ? {
            ...resolved,
            requestedReleaseId: acquisition.requestedReleaseId,
            redirectedToCurrentHead: true,
          }
        : resolved;

      if (resolved.redirectedToCurrentHead) {
        setAcquisition(retainedResolution);
        setAgreed(false);
        setVersionNotice(
          `현재 공개 버전 v${resolved.record.resourceVersion}으로 설치 대상이 변경되었어요. 최신 라이선스와 출처 조건을 확인한 뒤 다시 동의해 주세요.`,
        );
        return;
      }

      const currentQuote = await getMarketplaceCommerceQuote(
        resolved.record.id,
        controller.signal,
      );
      if (!active(controller)) return;
      setQuote(currentQuote);
      setQuoteError(null);
      if (currentQuote.checkoutRequired) {
        if (!currentQuote.checkoutEnabled) {
          setError(isNativePurchaseUnavailable(currentQuote) ? nativePurchaseUnavailableMessage((ko) => ko) : "현재 유료 운영 중이지만 결제 공급자 설정이 아직 준비되지 않았어요.");
          return;
        }
        closeModal();
        if (sessionCurrent()) navigate("/market/checkout/" + encodeURIComponent(resolved.record.id));
        return;
      }

      const acquired = await acquireResource(
        resolved.record,
        resolved.target.logicalPackId,
      );
      if (!active(controller)) return;
      if (!acquired) {
        setError(
          t("market.acquisition.addFailed", "내 소재에 추가하지 못했어요. 아직 계정에 보관되지 않았어요. 네트워크와 로그인 상태를 확인한 뒤 다시 시도해 주세요."),
        );
        return;
      }

      setAcquisition(retainedResolution);
      setVersionNotice(null);
      removeFromCart(record.id);
      if (resolved.record.id !== record.id) removeFromCart(resolved.record.id);
      onAcquiredSuccess?.();
      continueToStudio(resolved.record, controller);
    } catch (caught) {
      if (
        !active(controller)
        || isAbortError(caught)
      ) return;
      setError(
        caught instanceof Error && caught.message.trim()
          ? formatAcquisitionFailureMessage(caught, canOpenWithoutSaving && !quote?.checkoutRequired)
          : marketStatusText("market.status.acquisition.addFailed", "내 소재에 추가하지 못했어요. 현재 소재는 계정에 보관되지 않았어요."),
      );
    } finally {
      if (active(controller)) {
        acquisitionAbortRef.current = null;
        setSubmitting(false);
      }
    }
  };

  /**
   * 포인트 구매 사가: 최신 릴리스·가격 재확인 → 포인트 차감 → 서버 보관 확정.
   * 명시적 서버 거절은 원래 차감을 복원하고, 응답 미확인은 읽기로만 복구한다.
   */
  const handlePointPurchase = async () => {
    const walletCurrent = () => Boolean(ownerId) && useApp.getState().userId === ownerId;
    if (!agreed || submitting || acquisitionAbortRef.current || !active() || !walletCurrent() || pointSpendRecorded) return;

    const controller = new AbortController();
    acquisitionAbortRef.current = controller;
    setSubmitting(true);
    setError(null);

    let refundSpend: (() => boolean) | null = null;
    let acquisitionRequested = false;
    let serverCreditCharged = false;
    const honestServerCreditSyncMessage = t(
      "market.acquisition.serverCreditSyncPending",
      "크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요. 아래 ‘내 소재 보관 확인’을 눌러 이용권을 동기화해 주세요.",
    );
    const refundIssuedSpend = () => {
      const refund = refundSpend;
      refundSpend = null;
      return refund?.() ?? false;
    };
    const clearServerChargedRecord = () => {
      serverChargedRecordRef.current = null;
      setServerChargedRecord(null);
    };
    try {
      const resolved = await resolveCurrentMarketAcquisitionRecord(activeRecord, {
        signal: controller.signal,
      });
      if (!active(controller) || !walletCurrent()) return;

      const retainedResolution = acquisition?.redirectedToCurrentHead
        ? {
            ...resolved,
            requestedReleaseId: acquisition.requestedReleaseId,
            redirectedToCurrentHead: true,
          }
        : resolved;

      if (resolved.redirectedToCurrentHead) {
        setAcquisition(retainedResolution);
        setAgreed(false);
        setVersionNotice(
          `현재 공개 버전 v${resolved.record.resourceVersion}으로 설치 대상이 변경되었어요. 최신 라이선스와 출처 조건을 확인한 뒤 다시 동의해 주세요.`,
        );
        return;
      }

      const currentQuote = await getMarketplaceCommerceQuote(
        resolved.record.id,
        controller.signal,
      );
      if (!active(controller) || !walletCurrent()) return;
      setQuote(currentQuote);
      setQuoteError(null);
      if (!currentQuote.checkoutRequired) {
        setError(t("market.acquisition.pointsPolicyChanged", "가격 정책이 바뀌어 포인트로 살 수 없게 됐어요. 일반 구매 버튼으로 다시 시도해 주세요."));
        return;
      }

      let alreadyEntitledOnServer = Boolean(currentQuote.alreadyEntitled);
      if (currentQuote.amount > 0 && !alreadyEntitledOnServer) {
        const payment = await executeMarketplaceCreditPayment(resolved.record.id);
        if (!active(controller) || !walletCurrent()) return;
        if (!payment.ok) {
          setError(payment.message);
          return;
        }
        alreadyEntitledOnServer = payment.alreadyEntitled;
        serverCreditCharged = true;
        serverChargedRecordRef.current = resolved.record;
        setServerChargedRecord(resolved.record);
      }

      if (!alreadyEntitledOnServer) {
        const spend = useAssetPointsStore.getState().spendForResourceWithRefund({
          resourceId: resolved.record.id,
          resourceName: resolved.record.name,
          pointPrice: pointPriceForKrw(currentQuote.amount),
        });
        if (spend.ok) {
          refundSpend = spend.refund;
        }
      }
      if (!active(controller) || !walletCurrent()) {
        refundIssuedSpend();
        return;
      }

      acquisitionRequested = true;
      const outcome = await acquireResourceWithOutcome(
        resolved.record,
        resolved.target.logicalPackId,
      );
      if (outcome.state === "rejected") {
        const refunded = refundIssuedSpend();
        if (!active(controller)) return;
        if (serverCreditCharged) {
          setError(honestServerCreditSyncMessage);
          return;
        }
        setError(
          refunded
            ? t("market.acquisition.addFailedRefunded", "내 소재에 추가하지 못해 차감한 포인트를 되돌렸어요. 네트워크와 로그인 상태를 확인한 뒤 다시 시도해 주세요.")
            : t("market.acquisition.pointRefundUnconfirmed", "소재 보관과 포인트 복원을 확인하지 못했어요. 다시 구매하기 전에 포인트 내역과 내 소재를 확인해 주세요."),
        );
        return;
      }

      refundSpend = null;
      if (!active(controller)) return;
      if (outcome.state === "unknown") {
        setError(
          serverCreditCharged
            ? honestServerCreditSyncMessage
            : t("market.acquisition.pointAcquisitionUnknown", "소재 보관 결과를 아직 확인하지 못했어요. 포인트를 다시 차감하거나 구매를 재접수하지 않아요. 내 소재 보관 확인으로 이어서 확인해 주세요."),
        );
        return;
      }
      if (!outcome.current) return;
      clearServerChargedRecord();
      setAcquisition(retainedResolution);
      setVersionNotice(null);
      removeFromCart(record.id);
      if (resolved.record.id !== record.id) removeFromCart(resolved.record.id);
      onAcquiredSuccess?.();
      continueToStudio(resolved.record, controller);
    } catch (caught) {
      const hadSpend = refundSpend !== null;
      const refunded = acquisitionRequested ? false : refundIssuedSpend();
      if (acquisitionRequested) refundSpend = null;
      if (
        !active(controller)
        || isAbortError(caught)
      ) return;
      if (serverCreditCharged) {
        setError(honestServerCreditSyncMessage);
        return;
      }
      setError(acquisitionRequested
        ? t("market.acquisition.pointAcquisitionUnknown", "소재 보관 결과를 아직 확인하지 못했어요. 포인트를 다시 차감하거나 구매를 재접수하지 않아요. 내 소재 보관 확인으로 이어서 확인해 주세요.")
        : hadSpend && !refunded
        ? t("market.acquisition.pointRefundUnconfirmed", "소재 보관과 포인트 복원을 확인하지 못했어요. 다시 구매하기 전에 포인트 내역과 내 소재를 확인해 주세요.")
        : caught instanceof Error && caught.message.trim()
          ? caught.message
          : refunded
            ? marketStatusText("market.status.acquisition.purchaseFailed", "포인트 구매를 마치지 못했어요. 차감한 포인트는 되돌렸어요.")
            : t("market.acquisition.pointPurchaseFailed", "포인트 구매를 마치지 못했어요. 네트워크와 로그인 상태를 확인해 주세요."));
    } finally {
      if (active(controller)) {
        acquisitionAbortRef.current = null;
        setSubmitting(false);
      }
    }
  };

  const handleVerifyPointAcquisition = async () => {
    const targetRecord = serverChargedRecordRef.current ?? serverChargedRecord ?? activeRecord;
    const hasPendingRecovery =
      canVerifyAcquisition || serverChargedRecordRef.current !== null;
    if (!hasPendingRecovery || submitting || acquisitionAbortRef.current || !active()
      || !ownerId || useApp.getState().userId !== ownerId) return;
    const controller = new AbortController();
    acquisitionAbortRef.current = controller;
    setSubmitting(true);
    setError(null);
    try {
      const outcome = await verifyResourceAcquisition(targetRecord);
      if (!active(controller)) return;
      if (outcome.state === "confirmed" && outcome.current) {
        serverChargedRecordRef.current = null;
        setServerChargedRecord(null);
        removeFromCart(record.id);
        if (targetRecord.id !== record.id) removeFromCart(targetRecord.id);
        onAcquiredSuccess?.();
        continueToStudio(targetRecord, controller);
      } else {
        setError(t("market.acquisition.pointAcquisitionPending", "이 계정의 소재 보관을 아직 확인하지 못했어요. 포인트 사용 내역을 유지하고 추가 구매는 진행하지 않아요. 잠시 후 보관 상태를 다시 확인해 주세요."));
      }
    } catch {
      if (active(controller)) setError(t("market.acquisition.pointAcquisitionPending", "이 계정의 소재 보관을 아직 확인하지 못했어요. 포인트 사용 내역을 유지하고 추가 구매는 진행하지 않아요. 잠시 후 보관 상태를 다시 확인해 주세요."));
    } finally {
      if (active(controller)) {
        acquisitionAbortRef.current = null;
        setSubmitting(false);
      }
    }
  };

  /**
   * 보관 성공 뒤 정확한 릴리스의 Studio 인계로 이어진다.
   * 소재 종류에 따라 도구 설치·캔버스 삽입·카탈로그 열기로 나뉘며,
   * 카탈로그 열기는 사용자가 항목을 선택하고 적용한 상태와 구분한다.
   * 핸드오프가 만들어진 레코드와 획득한 레코드가 같으면 캠퍼스 문서 대상이 담긴
   * studioHandoff.href를 그대로 써서 작업 중이던 프로젝트에서 이어가고,
   * 현재 공개 버전으로 바뀐 경우에만 그 릴리스 기준으로 href를 다시 만든다.
   */
  const continueToStudio = (
    acquiredRecord: CreatorMarketplaceResourceRecord,
    controller: AbortController,
  ) => {
    if (!active(controller)) return;
    closeModal();
    if (!sessionCurrent()) return;
    navigate(
      acquiredRecord.id === record.id
        ? studioHandoff.href
        : marketStudioResourceHref(acquiredRecord.id),
    );
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="market-acquire-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/65 p-4"
    >
      <div className="relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-line bg-card shadow-2xl animate-hud-in duration-200 motion-reduce:animate-none [word-break:keep-all]">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="market-acquire-title" className="flex items-center gap-2 text-base font-bold text-fg">
            <Compass className="size-4 text-accent" aria-hidden="true" />
            <span>내 소재에 추가</span>
          </h2>
          <button
            type="button"
            onClick={closeModal}
            aria-label="닫기"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex items-center gap-3 rounded-xl border border-line bg-panel p-3">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-raised font-bold text-accent">
              <kind.icon className="size-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-flex rounded bg-accent/20 px-1.5 py-0.5 text-xs font-bold text-accent">
                {kind.label}
              </span>
              <h3 className="truncate text-sm font-bold leading-snug text-fg">{activeRecord.name}</h3>
              <p className="text-xs text-fg-3">
                제작자: {activeRecord.publisher.name} · 설치 대상 v{activeRecord.resourceVersion}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 rounded-xl border border-line bg-panel/60 p-3 text-xs leading-relaxed text-fg-2">
            <span className="flex size-5 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent">1</span>
            <span>서버에서 같은 패키지의 현재 공개 릴리스와 제작자·종류·안정 식별자를 확인해요.</span>
            <span className="flex size-5 items-center justify-center rounded-full bg-raised text-xs font-bold text-fg">2</span>
            <span>현재 릴리스를 내 계정에 보관한 뒤 Studio로 이동해요. <span className="mt-1 block">{activeHandoff.summary}</span></span>
          </div>

          <p className="text-xs leading-relaxed text-fg-2">{activeHandoff.completionEvidence}</p>

          <div className="space-y-2 rounded-xl border border-good/40 bg-good/10 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-fg">이용 비용</span>
              <span className={quoteError && !quote && !quoteLoading ? "text-sm font-extrabold text-bad" : "text-sm font-extrabold text-good"}>
                {quoteLoading
                  ? marketStatusText("market.status.acquisition.checking", "확인 중…")
                  : quote?.checkoutRequired
                    ? new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW", maximumFractionDigits: 0 }).format(quote.amount)
                    : quoteError
                      ? marketStatusText("market.status.acquisition.checkUnavailable", "확인 불가")
                      : "무료"}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-fg-3">
              {quote?.policyNotice ?? "운영 정책과 사용권 조건을 함께 확인해 주세요. 상업 이용·수정·출처 표기 범위는 리소스별 라이선스를 따라요."}
            </p>
            <div className="border-t border-good/20 pt-2 text-xs text-fg-2">
              <p className="flex items-center gap-1.5 font-semibold text-good">
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                <span>{license.label}</span>
              </p>
              <p className="mt-1 text-xs leading-relaxed text-fg-3">{license.summary}</p>
              {activeRecord.attributionText ? (
                <p className="mt-1 text-xs leading-relaxed text-fg-3">
                  출처 표기: {activeRecord.attributionText}
                </p>
              ) : null}
            </div>
          </div>

          {quote?.checkoutRequired && isNativePurchaseUnavailable(quote) && !quoteLoading ? (
            <p role="status" className="rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs leading-relaxed text-fg">
              {nativePurchaseUnavailableMessage((ko) => ko)}
            </p>
          ) : null}

          {serverChargedRecord && !localPointSpendRecorded ? (
            <div className="space-y-2 rounded-xl border border-accent/40 bg-accent/10 p-3.5">
              <p className="text-xs font-semibold text-fg">
                크레딧 결제 완료 · 내 소재 보관 확인 필요
              </p>
              <p className="text-xs leading-relaxed text-fg-2">
                {serverChargedRecord.name} · 추가 결제 없이 보관 상태만 다시 확인해요.
              </p>
              <button
                type="button"
                onClick={() => void handleVerifyPointAcquisition()}
                disabled={submitting}
                aria-busy={submitting || undefined}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
              >
                내 소재 보관 확인
              </button>
            </div>
          ) : (quote?.checkoutRequired || pointSpendRecorded) && !quoteLoading ? (
            <MarketPointPurchaseOption
              resourceId={verifyTargetRecord.id}
              resourceName={verifyTargetRecord.name}
              krwAmount={quote?.amount ?? 0}
              agreed={agreed}
              submitting={submitting}
              onPurchase={() => void handlePointPurchase()}
              onVerifyAcquisition={() => void handleVerifyPointAcquisition()}
            />
          ) : null}

          {quoteError && !quoteLoading ? (
            <div role="alert" className="flex flex-col gap-2 rounded-xl border border-bad/40 bg-bad/10 p-3 text-xs leading-relaxed text-fg">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
                <span>{quoteError}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => setQuoteRetryNonce((count) => count + 1)}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 text-xs" })}
                >
                  다시 확인
                </button>
                {canOpenWithoutSaving ? (
                  <a
                    href={activeHandoff.href}
                    onClick={closeModal}
                    className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 text-xs underline" })}
                  >
                    보관 없이 Studio에서 열어 보기
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}

          {versionNotice ? (
            <div role="status" className="flex items-start gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-xs leading-relaxed text-fg">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
              <span>{versionNotice}</span>
            </div>
          ) : null}

          <label className="flex cursor-pointer select-none items-start gap-2 rounded-xl border border-line/70 bg-panel/45 p-3 text-xs text-fg-2 transition-colors hover:border-line-strong">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(event) => setAgreed(event.target.checked)}
              className="mt-0.5 rounded border-line text-accent focus:ring-accent"
            />
            <span className="text-xs leading-relaxed">
              표시된 라이선스와 출처 조건을 확인했어요. 내 소재에 보관한 뒤 Studio에서 안내된 다음 단계를 진행하겠어요.
            </span>
          </label>

          {error ? (
            <div role="alert" className="flex flex-col gap-2 rounded-xl border border-bad/40 bg-bad/10 p-3 text-xs leading-relaxed text-fg">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
                <span>{error}</span>
              </div>
              {canOpenWithoutSaving && !quote?.checkoutRequired ? (
                <div className="pl-6">
                  <a
                    href={activeHandoff.href}
                    onClick={closeModal}
                    className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 text-xs underline" })}
                  >
                    보관 없이 Studio에서 열어 보기
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={closeModal}
              className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
            >
              취소
            </button>
            <button
              type="button"
              onClick={() => void handleAcquire()}
              disabled={
                !agreed
                || submitting
                || quoteLoading
                || pointSpendRecorded
                || Boolean(quote?.checkoutRequired && !quote.checkoutEnabled)
              }
              aria-busy={submitting || undefined}
              title={!agreed ? "라이선스와 출처 조건을 확인하면 추가할 수 있어요." : undefined}
              className={buttonClass({
                variant: "solid",
                size: "md",
                className: "min-h-11 min-w-36 gap-2 disabled:opacity-40",
              })}
            >
              <Download className="size-4" aria-hidden="true" />
              <span>{submitting
                ? marketStatusText("market.status.acquisition.versionChecking", "현재 버전 확인 중…")
                : versionNotice
                  ? `현재 v${activeRecord.resourceVersion} 조건 확인 후 추가`
                  : quote?.checkoutRequired
                    ? "결제하고 내 소재에 추가"
                    : quoteError && !quote
                      ? "가격 확인하고 추가"
                      : "내 소재에 추가"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
