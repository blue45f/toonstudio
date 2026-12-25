import { useEffect, useRef, useState, type MutableRefObject } from "react";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import type { MarketAcquisitionOutcome } from "./use-market-library";
import { executeMarketplaceCreditPayment } from "../models/market-credit-payment";
import { isNativePurchaseUnavailable, nativePurchaseUnavailableMessage } from "../models/market-quote";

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

interface PendingCreditAcquisitionTarget {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly logicalPackId?: string;
}

/**
 * 체크아웃 페이지(/market/checkout/:id)의 서버 스튜디오 크레딧 결제 사가.
 * 로컬 활동 포인트 지갑을 이중 차감하지 않고 서버 `studio_credits`만 결제하며,
 * 결제 후 보관 동기화가 미확정이면 대상 릴리스 ID 기준으로 추가 결제 없이 복구한다.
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
  const [activeTarget, setActiveTarget] = useState<PendingCreditAcquisitionTarget | null>(null);
  const [serverChargedTarget, setServerChargedTarget] = useState<PendingCreditAcquisitionTarget | null>(null);
  const activeTargetRef = useRef<PendingCreditAcquisitionTarget | null>(null);
  const serverChargedTargetRef = useRef<PendingCreditAcquisitionTarget | null>(null);

  useEffect(() => {
    activeTargetRef.current = null;
    serverChargedTargetRef.current = null;
    setActiveTarget(null);
    setServerChargedTarget(null);
  }, [id, ownerId]);

  const serverChargedTargetId = serverChargedTarget?.record.id ?? null;
  const activeTargetId = serverChargedTargetId ?? activeTarget?.record.id ?? record?.id ?? null;
  const canVerifyAcquisition = serverChargedTargetId !== null;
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
    if (isNativePurchaseUnavailable(quote)) {
      setError(nativePurchaseUnavailableMessage(t));
      return;
    }
    const generation = quoteGeneration.current;
    const current = () => active() && generation === quoteGeneration.current && walletCurrent();
    setWorking(true);
    setError(null);
    let serverCreditCharged = false;
    const honestServerCreditSyncMessage = () => t(
      "크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요. 아래 ‘내 소재 보관 확인’을 눌러 이용권을 동기화해 주세요.",
      "Credit payment completed, but adding the asset to your library is not confirmed yet. Click 'Verify asset storage' below to sync your entitlement.",
    );
    const clearServerChargedTarget = () => {
      serverChargedTargetRef.current = null;
      setServerChargedTarget(null);
    };
    try {
      const resolved = acquireResourceWithOutcome ? await resolveTargetAndRecord() : null;
      if (acquireResourceWithOutcome && (!resolved || !current())) return;
      const targetRecord = resolved?.targetRecord ?? record;
      const pendingTarget: PendingCreditAcquisitionTarget = {
        record: targetRecord,
        logicalPackId: resolved?.logicalPackId,
      };
      activeTargetRef.current = pendingTarget;
      setActiveTarget(pendingTarget);

      if (quote.amount > 0 && !quote.alreadyEntitled) {
        const payment = await executeMarketplaceCreditPayment(targetRecord.id);
        if (!current()) return;
        if (!payment.ok) {
          setError(payment.message);
          return;
        }
        serverCreditCharged = true;
        serverChargedTargetRef.current = pendingTarget;
        setServerChargedTarget(pendingTarget);
      } else if (quote.alreadyEntitled) {
        serverCreditCharged = true;
        serverChargedTargetRef.current = pendingTarget;
        setServerChargedTarget(pendingTarget);
      }

      if (!current()) return;
      if (!acquireResourceWithOutcome) {
        await completeAcquisition();
        clearServerChargedTarget();
        return;
      }
      if (!resolved) return;
      const outcome = await acquireResourceWithOutcome(resolved.targetRecord, resolved.logicalPackId);
      if (!active()) return;
      if (outcome.state === "rejected" || outcome.state === "unknown") {
        setError(honestServerCreditSyncMessage());
        return;
      }
      if (outcome.current) {
        clearServerChargedTarget();
        markAcquisitionCompleted(resolved.targetRecord);
      }
    } catch (caught) {
      if (serverCreditCharged) {
        if (active()) setError(honestServerCreditSyncMessage());
        return;
      }
      await reportError(
        caught,
        t("스튜디오 크레딧 결제를 마치지 못했어요.", "Could not complete the Studio Credit purchase."),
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
      "이 계정의 소재 보관을 아직 확인하지 못했어요. 추가 결제 없이 보관 상태만 확인해요. 잠시 후 다시 확인해 주세요.",
      "Could not confirm asset storage on this account yet. No extra charge is made; please check again shortly.",
    );
    try {
      if (!verifyResourceAcquisition) {
        await completeAcquisition();
        serverChargedTargetRef.current = null;
        setServerChargedTarget(null);
        return;
      }
      let outcome = await verifyResourceAcquisition(verifyTarget.record);
      if (!active()) return;
      if (outcome.state !== "confirmed" && acquireResourceWithOutcome) {
        // 서버 크레딧 결제로 이용권은 이미 발급됐지만 보관 항목 생성이 일시 실패했을 수 있어
        // 추가 차감이 없는 멱등 보관 요청을 한 번 더 시도한다.
        outcome = verifyTarget.logicalPackId !== undefined
          ? await acquireResourceWithOutcome(verifyTarget.record, verifyTarget.logicalPackId)
          : await acquireResourceWithOutcome(verifyTarget.record);
        if (!active()) return;
      }
      if (outcome.state === "confirmed" && outcome.current) {
        serverChargedTargetRef.current = null;
        setServerChargedTarget(null);
        markAcquisitionCompleted(verifyTarget.record);
      } else if (outcome.state !== "confirmed") {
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
