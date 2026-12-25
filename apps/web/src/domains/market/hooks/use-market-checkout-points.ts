import { useEffect, useRef, useState, type MutableRefObject } from "react";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import type { MarketAcquisitionOutcome } from "./use-market-library";
import { executeMarketplaceCreditPayment } from "../models/market-credit-payment";

import {
  ownedResourceIds,
  pointPriceForKrw,
  useAssetPointsStore,
  useCurrentOwnerAssetPointEvents,
} from "@/domains/account/public/asset-points";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";

export interface UseMarketCheckoutPointsOptions {
  readonly id: string;
  readonly ownerId: string | null;
  readonly authenticated: boolean;
  readonly accepted: boolean;
  readonly working: boolean;
  readonly record: CreatorMarketplaceResourceRecord | null;
  readonly quote: MarketplaceCommerceQuote | null;
  readonly quoteGeneration: MutableRefObject<number>;
  readonly active: () => boolean;
  readonly setWorking: (working: boolean) => void;
  readonly setError: (error: string | null) => void;
  readonly reportError: (caught: unknown, fallback: string) => Promise<void>;
  readonly resolveTargetAndRecord: () => Promise<{
    readonly currentId: string;
    readonly targetRecord: CreatorMarketplaceResourceRecord;
    readonly logicalPackId: string;
  } | null>;
  readonly completeAcquisition: () => Promise<string | undefined>;
  readonly markAcquisitionCompleted: (targetRecord: CreatorMarketplaceResourceRecord) => string;
  readonly acquireResourceWithOutcome?: (
    record: CreatorMarketplaceResourceRecord,
    expectedLogicalPackId?: string,
  ) => Promise<MarketAcquisitionOutcome>;
  readonly verifyResourceAcquisition?: (
    record: CreatorMarketplaceResourceRecord,
    expectedLogicalPackId?: string,
  ) => Promise<MarketAcquisitionOutcome>;
}

interface PendingPointAcquisitionTarget {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly logicalPackId?: string;
}

/**
 * 체크아웃 페이지(/market/checkout/:id)의 활동 포인트 결제 사가.
 * 서버 크레딧 결제 후에는 되돌릴 수 없으므로 정직한 보관 동기화 안내와 대상 릴리스 ID 기준 복구를 보장한다.
 */
export function useMarketCheckoutPoints({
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
}: UseMarketCheckoutPointsOptions) {
  const t = useBilingual("MarketCheckoutPage");
  const pointEvents = useCurrentOwnerAssetPointEvents();
  const [activeTarget, setActiveTarget] = useState<PendingPointAcquisitionTarget | null>(null);
  const [serverChargedTarget, setServerChargedTarget] = useState<PendingPointAcquisitionTarget | null>(null);
  const activeTargetRef = useRef<PendingPointAcquisitionTarget | null>(null);
  const serverChargedTargetRef = useRef<PendingPointAcquisitionTarget | null>(null);

  useEffect(() => {
    activeTargetRef.current = null;
    serverChargedTargetRef.current = null;
    setActiveTarget(null);
    setServerChargedTarget(null);
  }, [id, ownerId]);

  const ownedIds = ownedResourceIds(pointEvents);
  const serverChargedTargetId = serverChargedTarget?.record.id ?? null;
  const activeTargetId = serverChargedTargetId ?? activeTarget?.record.id ?? record?.id ?? null;
  const localPointSpendRecorded = Boolean(
    (activeTargetId && ownedIds.has(activeTargetId))
    || (record && ownedIds.has(record.id)),
  );
  const canVerifyAcquisition = localPointSpendRecorded || serverChargedTargetId !== null;
  const pointSpendRecorded = canVerifyAcquisition;

  const purchaseWithPoints = async () => {
    const walletCurrent = () => Boolean(ownerId) && useApp.getState().userId === ownerId;
    if (
      !id
      || !record
      || !authenticated
      || !active()
      || !walletCurrent()
      || !accepted
      || !quote?.checkoutRequired
      || canVerifyAcquisition
      || working
    ) return;
    const generation = quoteGeneration.current;
    const current = () => active() && generation === quoteGeneration.current && walletCurrent();
    setWorking(true);
    setError(null);
    let refundSpend: (() => boolean) | null = null;
    let acquisitionRequested = false;
    let serverCreditCharged = false;
    const honestServerCreditSyncMessage = () => t(
      "크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요. 아래 ‘내 소재 보관 확인’을 눌러 이용권을 동기화해 주세요.",
      "Credit payment completed, but adding the asset to your library is not confirmed yet. Click 'Verify asset storage' below to sync your entitlement.",
    );
    const refundIssuedSpend = () => {
      const refund = refundSpend;
      refundSpend = null;
      return refund?.() ?? false;
    };
    const clearServerChargedTarget = () => {
      serverChargedTargetRef.current = null;
      setServerChargedTarget(null);
    };
    try {
      const resolved = acquireResourceWithOutcome ? await resolveTargetAndRecord() : null;
      if (acquireResourceWithOutcome && (!resolved || !current())) return;
      const targetRecord = resolved?.targetRecord ?? record;
      const pendingTarget: PendingPointAcquisitionTarget = {
        record: targetRecord,
        logicalPackId: resolved?.logicalPackId,
      };
      activeTargetRef.current = pendingTarget;
      setActiveTarget(pendingTarget);

      let alreadyEntitledOnServer = Boolean(quote.alreadyEntitled);
      if (quote.amount > 0 && !alreadyEntitledOnServer) {
        const payment = await executeMarketplaceCreditPayment(targetRecord.id);
        if (!current()) return;
        if (!payment.ok) {
          setError(payment.message);
          return;
        }
        alreadyEntitledOnServer = payment.alreadyEntitled;
        serverCreditCharged = true;
        serverChargedTargetRef.current = pendingTarget;
        setServerChargedTarget(pendingTarget);
      }

      if (!alreadyEntitledOnServer) {
        const spend = useAssetPointsStore.getState().spendForResourceWithRefund({
          resourceId: targetRecord.id,
          resourceName: targetRecord.name,
          pointPrice: pointPriceForKrw(quote.amount),
        });
        if (spend.ok) {
          refundSpend = spend.refund;
        }
      }
      if (!current()) { refundIssuedSpend(); return; }
      if (!acquireResourceWithOutcome) {
        acquisitionRequested = true;
        await completeAcquisition();
        refundSpend = null;
        clearServerChargedTarget();
        return;
      }
      if (!resolved) { refundIssuedSpend(); return; }
      acquisitionRequested = true;
      const outcome = await acquireResourceWithOutcome(resolved.targetRecord, resolved.logicalPackId);
      if (outcome.state === "rejected") {
        const refunded = refundIssuedSpend();
        if (active()) {
          if (serverCreditCharged) {
            setError(honestServerCreditSyncMessage());
          } else {
            setError(refunded
              ? t("내 소재에 추가하지 못해 차감한 포인트를 되돌렸어요. 다시 시도해 주세요.", "Could not add to your assets, so your points were refunded. Please try again.")
              : t("소재 보관과 포인트 복원을 확인하지 못했어요. 포인트 내역과 내 소재를 확인해 주세요.", "Could not confirm asset storage or point refund. Check your points history and assets."));
          }
        }
        return;
      }
      refundSpend = null;
      if (!active()) return;
      if (outcome.state === "unknown") {
        setError(
          serverCreditCharged
            ? honestServerCreditSyncMessage()
            : t("소재 보관 결과를 아직 확인하지 못했어요. 내 소재 보관 확인으로 이어서 확인해 주세요.", "Could not confirm asset storage yet. Use verify acquisition to recheck."),
        );
        return;
      }
      if (outcome.current) {
        clearServerChargedTarget();
        markAcquisitionCompleted(resolved.targetRecord);
      }
    } catch (caught) {
      const refunded = acquisitionRequested ? false : refundIssuedSpend();
      if (acquisitionRequested) refundSpend = null;
      if (serverCreditCharged) {
        if (active()) setError(honestServerCreditSyncMessage());
        return;
      }
      await reportError(
        caught,
        refunded
          ? t("포인트 구매를 마치지 못해 차감한 포인트를 되돌렸어요.", "Point purchase did not complete; your points were refunded.")
          : t("포인트 구매 후 보관 확인을 마치지 못했어요.", "Could not complete storage confirmation after point purchase."),
      );
    } finally {
      if (active()) setWorking(false);
    }
  };

  const verifyPointAcquisition = async () => {
    const verifyTarget =
      serverChargedTargetRef.current
      ?? serverChargedTarget
      ?? activeTargetRef.current
      ?? activeTarget
      ?? (record ? { record } : null);
    const hasPendingRecovery =
      canVerifyAcquisition || serverChargedTargetRef.current !== null;
    if (
      !verifyTarget
      || !authenticated
      || !active()
      || !hasPendingRecovery
      || working
      || !ownerId
      || useApp.getState().userId !== ownerId
    ) return;
    setWorking(true);
    setError(null);
    const pendingMessage = t(
      "이 계정의 소재 보관을 아직 확인하지 못했어요. 포인트 사용 내역을 유지하고 추가 구매는 진행하지 않아요. 잠시 후 보관 상태를 다시 확인해 주세요.",
      "Could not confirm asset storage on this account yet. Your point record is kept with no extra charge; please check again shortly.",
    );
    try {
      if (!verifyResourceAcquisition) {
        await completeAcquisition();
        serverChargedTargetRef.current = null;
        setServerChargedTarget(null);
        return;
      }
      const outcome = await verifyResourceAcquisition(verifyTarget.record);
      if (!active()) return;
      if (outcome.state === "confirmed" && outcome.current) {
        serverChargedTargetRef.current = null;
        setServerChargedTarget(null);
        markAcquisitionCompleted(verifyTarget.record);
      } else {
        setError(pendingMessage);
      }
    } catch {
      if (active()) setError(pendingMessage);
    } finally {
      if (active()) setWorking(false);
    }
  };

  return {
    activeTargetId,
    canVerifyAcquisition,
    pointSpendRecorded,
    purchaseWithPoints,
    serverChargedTargetId,
    verifyPointAcquisition,
  };
}
