// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMarketCheckoutPoints } from "./use-market-checkout-points";

import {
  computeBalance,
  ownedResourceIds,
  useAssetPointsStore,
} from "@/domains/account/public/asset-points";
import { AppApiError } from "@/platform/api";
import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useApp } from "@/shared/lib/store";

const walletMocks = vi.hoisted(() => ({
  getMembershipOverview: vi.fn(),
  payMarketplaceWithCredits: vi.fn(),
}));

vi.mock("@/platform/membership-wallet-client", () => ({
  getMembershipOverview: walletMocks.getMembershipOverview,
  payMarketplaceWithCredits: walletMocks.payMarketplaceWithCredits,
}));

const RESOURCE_ID = ["123e4567", "e89b", "42d3", "a456", "426614174901"].join("-");
const REDIRECTED_ID = ["123e4567", "e89b", "42d3", "a456", "426614174909"].join("-");
const PUBLISHER_ID = ["123e4567", "e89b", "42d3", "a456", "426614174902"].join("-");
const LOGICAL_PACK_ID = `community:${"d".repeat(64)}`;

const paidRecord: CreatorMarketplaceResourceRecord = {
  schemaVersion: 1,
  id: RESOURCE_ID,
  packageId: "test/brush/credit-ink",
  name: "크레딧 잉크 브러시",
  description: "유료 크레딧 결제 테스트용 브러시",
  kind: "brush",
  resourceVersion: "1.0.0",
  minimumStudioVersion: "0.1.0",
  tags: ["브러시"],
  license: "toonstudio-standard",
  attributionText: "",
  containsAi: false,
  provenance: { origin: "original", authoredByPublisher: true },
  compatibility: { engines: ["canvas2d"] },
  entries: [],
  manifestHash: "4".repeat(64),
  manifestByteSize: 200,
  publisher: { id: PUBLISHER_ID, name: "제작자", avatar: null },
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
  isOwner: false,
  access: "free",
};

const paidQuote: MarketplaceCommerceQuote = {
  resourceId: RESOURCE_ID,
  productId: `${PUBLISHER_ID}/${paidRecord.packageId}`,
  productType: "market-resource",
  productName: paidRecord.name,
  operationMode: "paid",
  checkoutRequired: true,
  alreadyEntitled: false,
  amount: 500,
  currency: "KRW",
  provider: "mock",
  providerMode: null,
  checkoutEnabled: true,
  disabledReason: null,
  paymentMethods: [],
  policyNotice: "유료 크레딧 결제 테스트",
};

function setupHook(overrides: Partial<Parameters<typeof useMarketCheckoutPoints>[0]> = {}) {
  const setWorking = overrides.setWorking ?? vi.fn();
  const setError = overrides.setError ?? vi.fn();
  const reportError = overrides.reportError ?? vi.fn().mockResolvedValue(undefined);
  const completeAcquisition = overrides.completeAcquisition ?? vi.fn().mockResolvedValue(RESOURCE_ID);
  const markAcquisitionCompleted = overrides.markAcquisitionCompleted ?? vi.fn().mockReturnValue(RESOURCE_ID);
  const acquireResourceWithOutcome = overrides.acquireResourceWithOutcome ?? vi.fn().mockResolvedValue({ state: "confirmed", current: true });
  const verifyResourceAcquisition = overrides.verifyResourceAcquisition ?? vi.fn().mockResolvedValue({ state: "confirmed", current: true });
  const resolveTargetAndRecord = overrides.resolveTargetAndRecord ?? vi.fn().mockResolvedValue({
    currentId: RESOURCE_ID,
    targetRecord: paidRecord,
    logicalPackId: LOGICAL_PACK_ID,
  });

  const hook = renderHook(() =>
    useMarketCheckoutPoints({
      id: RESOURCE_ID,
      ownerId: "user-1",
      authenticated: true,
      accepted: true,
      working: false,
      record: paidRecord,
      quote: paidQuote,
      quoteGeneration: { current: 1 },
      active: () => true,
      ...overrides,
      setWorking,
      setError,
      reportError,
      resolveTargetAndRecord,
      completeAcquisition,
      markAcquisitionCompleted,
      acquireResourceWithOutcome,
      verifyResourceAcquisition,
    }),
  );

  return {
    ...hook,
    setWorking,
    setError,
    reportError,
    completeAcquisition,
    markAcquisitionCompleted,
    acquireResourceWithOutcome,
    verifyResourceAcquisition,
    resolveTargetAndRecord,
  };
}

describe("useMarketCheckoutPoints", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useApp.setState({ userId: "user-1" });
    useAssetPointsStore.getState().resetForTests();
    expect(useAssetPointsStore.getState().earn("auth.login.daily", "login:hook-test").granted).toBe(true);
    walletMocks.getMembershipOverview.mockResolvedValue({
      wallet: { studioCredits: { available: 500 } },
      creditCycle: { remainingToday: 1000, dailyLimit: 1000 },
    });
    walletMocks.payMarketplaceWithCredits.mockResolvedValue({
      buyerPaymentId: "pay-1",
      buyerId: "user-1",
      sellerId: PUBLISHER_ID,
      releaseId: RESOURCE_ID,
      priceCredits: 50,
      sellerCredits: 40,
      platformFeeCredits: 10,
      entitled: true,
      productId: `${PUBLISHER_ID}/${paidRecord.packageId}`,
      krwAmount: 500,
    });
  });

  afterEach(() => {
    useAssetPointsStore.getState().resetForTests();
    useApp.setState({ userId: null });
    vi.restoreAllMocks();
  });

  it("서버 studio_credits만 결제하고 로컬 활동 포인트 지갑을 이중 차감하지 않는다", async () => {
    const ctx = setupHook();

    await act(async () => {
      await ctx.result.current.purchaseWithPoints();
    });

    expect(walletMocks.payMarketplaceWithCredits).toHaveBeenCalledTimes(1);
    expect(walletMocks.getMembershipOverview).toHaveBeenCalledTimes(1);
    const [calledReleaseId, calledRequestId] = walletMocks.payMarketplaceWithCredits.mock.calls[0] as [string, string];
    expect(calledReleaseId).toBe(RESOURCE_ID);
    expect(calledRequestId.length).toBeGreaterThan(8);

    expect(ctx.acquireResourceWithOutcome).toHaveBeenCalledExactlyOnceWith(paidRecord, LOGICAL_PACK_ID);
    expect(ctx.markAcquisitionCompleted).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(ctx.setError).toHaveBeenCalledWith(null);
    // 로컬 활동 포인트 지갑 잔액(10P)은 절대 이중 차감되지 않는다.
    const { events } = useAssetPointsStore.getState();
    expect(computeBalance(events, new Date())).toBe(10);
    expect(ownedResourceIds(events).has(RESOURCE_ID)).toBe(false);
  });

  it("서버가 대문자 PAID_OPERATIONS_DISABLED(403)를 반환하면 유료 크레딧 비활성화 문구를 표시한다", async () => {
    walletMocks.payMarketplaceWithCredits.mockRejectedValueOnce(
      new AppApiError("Forbidden", {
        kind: "forbidden",
        status: 403,
        code: "PAID_OPERATIONS_DISABLED",
      }),
    );
    const ctx = setupHook();

    await act(async () => {
      await ctx.result.current.purchaseWithPoints();
    });

    expect(ctx.acquireResourceWithOutcome).not.toHaveBeenCalled();
    expect(ctx.setError).toHaveBeenLastCalledWith("현재 유료 크레딧 결제가 비활성화되어 있어요.");
  });

  it("서버 크레딧 잔액 부족(wallet_balance_insufficient) 시 보관을 호출하지 않고 오류를 안내한다", async () => {
    walletMocks.payMarketplaceWithCredits.mockRejectedValueOnce(
      new AppApiError("다른 곳에서 내용이 변경됐어요.", {
        kind: "conflict",
        status: 409,
        code: "wallet_balance_insufficient",
      }),
    );
    const ctx = setupHook();

    await act(async () => {
      await ctx.result.current.purchaseWithPoints();
    });

    expect(ctx.acquireResourceWithOutcome).not.toHaveBeenCalled();
    expect(walletMocks.getMembershipOverview).not.toHaveBeenCalled();
    expect(ctx.markAcquisitionCompleted).not.toHaveBeenCalled();
    expect(ctx.setError).toHaveBeenLastCalledWith(
      expect.stringContaining("서버 크레딧 잔액이 부족해요"),
    );
    expect(computeBalance(useAssetPointsStore.getState().events, new Date())).toBe(10);
  });

  it("서버 크레딧 결제에서 402 Payment Required가 오면 명확한 안내를 표시한다", async () => {
    walletMocks.payMarketplaceWithCredits.mockRejectedValueOnce(
      new AppApiError("Payment Required", {
        kind: "unknown",
        status: 402,
        code: "commerce_payment_required",
      }),
    );
    const ctx = setupHook();

    await act(async () => {
      await ctx.result.current.purchaseWithPoints();
    });

    expect(ctx.acquireResourceWithOutcome).not.toHaveBeenCalled();
    expect(ctx.setError).toHaveBeenLastCalledWith(
      expect.stringContaining("서버 크레딧 잔액이 부족해요"),
    );
  });

  it("서버가 이미 이용권을 보유 중(marketplace_already_entitled)이라고 답하면 추가 차감 없이 보관으로 이어간다", async () => {
    walletMocks.payMarketplaceWithCredits.mockRejectedValueOnce(
      new AppApiError("이미 이용권을 보유한 상품이에요.", {
        kind: "conflict",
        status: 409,
        code: "marketplace_already_entitled",
      }),
    );
    const ctx = setupHook();

    await act(async () => {
      await ctx.result.current.purchaseWithPoints();
    });

    expect(ctx.acquireResourceWithOutcome).toHaveBeenCalledExactlyOnceWith(paidRecord, LOGICAL_PACK_ID);
    expect(ctx.markAcquisitionCompleted).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(computeBalance(useAssetPointsStore.getState().events, new Date())).toBe(10);
  });

  it("서버 크레딧 결제 후 보관이 거절되면 거짓 환불 문구 대신 동기화 안내를 표시하고 보관 확인으로 복구한다", async () => {
    const ctx = setupHook({
      acquireResourceWithOutcome: vi.fn().mockResolvedValue({ state: "rejected" }),
      verifyResourceAcquisition: vi.fn().mockResolvedValue({ state: "confirmed", current: true }),
    });

    await act(async () => {
      await ctx.result.current.purchaseWithPoints();
    });

    expect(walletMocks.payMarketplaceWithCredits).toHaveBeenCalledTimes(1);
    expect(walletMocks.getMembershipOverview).toHaveBeenCalledTimes(1);
    expect(ctx.markAcquisitionCompleted).not.toHaveBeenCalled();
    expect(ctx.setError).toHaveBeenLastCalledWith(
      "크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요. 아래 ‘내 소재 보관 확인’을 눌러 이용권을 동기화해 주세요.",
    );
    expect(ctx.result.current.canVerifyAcquisition).toBe(true);
    expect(ctx.result.current.serverChargedTargetId).toBe(RESOURCE_ID);

    await act(async () => {
      await ctx.result.current.verifyPointAcquisition();
    });

    expect(ctx.verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(ctx.markAcquisitionCompleted).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(ctx.result.current.serverChargedTargetId).toBeNull();
  });

  it("최신 릴리스로 리다이렉트된 결제 후 보관이 실패해도 결제된 targetRecord.id로 복구한다", async () => {
    const redirectedRecord: CreatorMarketplaceResourceRecord = {
      ...paidRecord,
      id: REDIRECTED_ID,
      resourceVersion: "1.0.1",
    };
    const ctx = setupHook({
      resolveTargetAndRecord: vi.fn().mockResolvedValue({
        currentId: REDIRECTED_ID,
        targetRecord: redirectedRecord,
        logicalPackId: LOGICAL_PACK_ID,
      }),
      acquireResourceWithOutcome: vi.fn().mockRejectedValue(new Error("network drop")),
      verifyResourceAcquisition: vi.fn().mockResolvedValue({ state: "confirmed", current: true }),
    });

    await act(async () => {
      await ctx.result.current.purchaseWithPoints();
    });

    expect(walletMocks.payMarketplaceWithCredits).toHaveBeenCalledExactlyOnceWith(
      REDIRECTED_ID,
      expect.any(String),
    );
    expect(ctx.reportError).not.toHaveBeenCalled();
    expect(ctx.result.current.canVerifyAcquisition).toBe(true);
    expect(ctx.result.current.activeTargetId).toBe(REDIRECTED_ID);
    expect(ctx.result.current.serverChargedTargetId).toBe(REDIRECTED_ID);

    await act(async () => {
      await ctx.result.current.verifyPointAcquisition();
    });

    expect(ctx.verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(redirectedRecord);
    expect(ctx.markAcquisitionCompleted).toHaveBeenCalledExactlyOnceWith(redirectedRecord);
    expect(ctx.result.current.serverChargedTargetId).toBeNull();
  });

  it("크레딧 결제 후 보관 생성이 일시 실패해 GET /library가 미확정이면 verifyPointAcquisition이 멱등 보관을 재시도해 완료한다", async () => {
    const acquireResourceWithOutcome = vi.fn()
      .mockRejectedValueOnce(new Error("transient 503"))
      .mockResolvedValueOnce({ state: "confirmed", current: true });
    const verifyResourceAcquisition = vi.fn()
      .mockResolvedValueOnce({ state: "unknown" });
    const ctx = setupHook({
      acquireResourceWithOutcome,
      verifyResourceAcquisition,
    });

    await act(async () => {
      await ctx.result.current.purchaseWithPoints();
    });

    expect(walletMocks.payMarketplaceWithCredits).toHaveBeenCalledTimes(1);
    expect(acquireResourceWithOutcome).toHaveBeenCalledTimes(1);
    expect(ctx.markAcquisitionCompleted).not.toHaveBeenCalled();
    expect(ctx.result.current.canVerifyAcquisition).toBe(true);

    await act(async () => {
      await ctx.result.current.verifyPointAcquisition();
    });

    expect(verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(acquireResourceWithOutcome).toHaveBeenCalledTimes(2);
    expect(acquireResourceWithOutcome).toHaveBeenNthCalledWith(2, paidRecord, LOGICAL_PACK_ID);
    expect(walletMocks.payMarketplaceWithCredits).toHaveBeenCalledTimes(1);
    expect(ctx.markAcquisitionCompleted).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(ctx.result.current.serverChargedTargetId).toBeNull();
  });

  it("commerce_native_purchase_unavailable 견적이면 크레딧 결제를 호출하지 않고 중단 안내를 설정한다", async () => {
    const ctx = setupHook({
      quote: {
        ...paidQuote,
        checkoutEnabled: false,
        disabledReason: "commerce_native_purchase_unavailable",
      },
    });

    await act(async () => {
      await ctx.result.current.purchaseWithPoints();
    });

    expect(walletMocks.payMarketplaceWithCredits).not.toHaveBeenCalled();
    expect(ctx.acquireResourceWithOutcome).not.toHaveBeenCalled();
    expect(ctx.setError).toHaveBeenCalledWith(
      expect.stringContaining("안전한 결제 정산 전환"),
    );
  });
});
