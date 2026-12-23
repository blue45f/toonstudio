import type { MutableRefObject } from "react";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import type { MarketAcquisitionOutcome } from "./use-market-library";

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

/**
 * 체크아웃 페이지(/market/checkout/:id)의 활동 포인트 결제 사가.
 * 차감 → 서버 보관 확정 → 명시적 거절 시 환불, 미확정 시 재차감 없는 조회 복구를 보장한다.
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
  const pointSpendRecorded = Boolean(record && ownedResourceIds(pointEvents).has(record.id));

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
      || pointSpendRecorded
      || working
    ) return;
    const generation = quoteGeneration.current;
    const current = () => active() && generation === quoteGeneration.current && walletCurrent();
    setWorking(true);
    setError(null);
    let refundSpend: (() => boolean) | null = null;
    let acquisitionRequested = false;
    const refundIssuedSpend = () => {
      const refund = refundSpend;
      refundSpend = null;
      return refund?.() ?? false;
    };
    try {
      const spend = useAssetPointsStore.getState().spendForResourceWithRefund({
        resourceId: record.id,
        resourceName: record.name,
        pointPrice: pointPriceForKrw(quote.amount),
      });
      if (!spend.ok) {
        setError(spend.reason === "already-owned"
          ? t("이미 포인트로 구매한 소재예요. 내 소재에서 확인해 주세요.", "You already purchased this resource with points. Please check your assets.")
          : t("포인트 잔액이 부족해요. 지갑에서 적립 방법을 확인해 주세요.", "Not enough points. Check your wallet to see how to earn more."));
        return;
      }
      refundSpend = spend.refund;
      if (!current()) { refundIssuedSpend(); return; }
      if (!acquireResourceWithOutcome) {
        acquisitionRequested = true;
        await completeAcquisition();
        refundSpend = null;
        return;
      }
      const resolved = await resolveTargetAndRecord();
      if (!resolved || !current()) { refundIssuedSpend(); return; }
      acquisitionRequested = true;
      const outcome = await acquireResourceWithOutcome(resolved.targetRecord, resolved.logicalPackId);
      if (outcome.state === "rejected") {
        const refunded = refundIssuedSpend();
        if (active()) {
          setError(refunded
            ? t("내 소재에 추가하지 못해 차감한 포인트를 되돌렸어요. 다시 시도해 주세요.", "Could not add to your assets, so your points were refunded. Please try again.")
            : t("소재 보관과 포인트 복원을 확인하지 못했어요. 포인트 내역과 내 소재를 확인해 주세요.", "Could not confirm asset storage or point refund. Check your points history and assets."));
        }
        return;
      }
      refundSpend = null;
      if (!active()) return;
      if (outcome.state === "unknown") {
        setError(t("소재 보관 결과를 아직 확인하지 못했어요. 내 소재 보관 확인으로 이어서 확인해 주세요.", "Could not confirm asset storage yet. Use verify acquisition to recheck."));
        return;
      }
      if (outcome.current) markAcquisitionCompleted(resolved.targetRecord);
    } catch (caught) {
      const refunded = acquisitionRequested ? false : refundIssuedSpend();
      if (acquisitionRequested) refundSpend = null;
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
    if (
      !record
      || !authenticated
      || !active()
      || !pointSpendRecorded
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
        return;
      }
      const outcome = await verifyResourceAcquisition(record);
      if (!active()) return;
      if (outcome.state === "confirmed" && outcome.current) {
        markAcquisitionCompleted(record);
      } else {
        setError(pendingMessage);
      }
    } catch {
      if (active()) setError(pendingMessage);
    } finally {
      if (active()) setWorking(false);
    }
  };

  return { pointSpendRecorded, purchaseWithPoints, verifyPointAcquisition };
}
