// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  creditPriceForKrw,
  executeMarketplaceCreditPayment,
  formatMarketplaceCreditPaymentError,
  isMarketplaceAlreadyEntitledError,
  subscribeMembershipWalletSync,
  syncMembershipWalletOverview,
} from "./market-credit-payment";

const walletMocks = vi.hoisted(() => ({
  getMembershipOverview: vi.fn(),
  payMarketplaceWithCredits: vi.fn(),
}));

vi.mock("@/platform/membership-wallet-client", () => ({
  getMembershipOverview: walletMocks.getMembershipOverview,
  payMarketplaceWithCredits: walletMocks.payMarketplaceWithCredits,
}));

describe("market-credit-payment", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("원화 금액을 서버 10원=1C 규칙(올림)으로 환산한다", () => {
    expect(creditPriceForKrw(0)).toBe(0);
    expect(creditPriceForKrw(-500)).toBe(0);
    expect(creditPriceForKrw(Number.NaN)).toBe(0);
    expect(creditPriceForKrw(500)).toBe(50);
    expect(creditPriceForKrw(4900)).toBe(490);
    expect(creditPriceForKrw(15)).toBe(2);
    expect(creditPriceForKrw(4900, 100)).toBe(49);
    expect(creditPriceForKrw(4900, 0)).toBe(490);
  });

  it("대문자 PAID_OPERATIONS_DISABLED(403) 오류를 로그인 안내가 아닌 유료 결제 비활성화 안내로 매핑한다", () => {
    const error = Object.assign(new Error("Forbidden"), {
      status: 403,
      code: "PAID_OPERATIONS_DISABLED",
    });
    expect(formatMarketplaceCreditPaymentError(error)).toBe(
      "현재 유료 크레딧 결제가 비활성화되어 있어요.",
    );
    expect(formatMarketplaceCreditPaymentError({ status: 403, data: { code: "PAID_OPERATIONS_DISABLED" } })).toBe(
      "현재 유료 크레딧 결제가 비활성화되어 있어요.",
    );
    expect(isMarketplaceAlreadyEntitledError({ code: "MARKETPLACE_ALREADY_ENTITLED" })).toBe(true);
  });

  it("executeMarketplaceCreditPayment 성공 시 syncMembershipWalletOverview 구독자에게 갱신 요약을 전달한다", async () => {
    const overview = {
      wallet: { studioCredits: { available: 310 } },
      creditCycle: { remainingToday: 750, dailyLimit: 1000 },
    };
    walletMocks.payMarketplaceWithCredits.mockResolvedValueOnce({
      buyerPaymentId: "pay-1",
      buyerId: "user-1",
      sellerId: "seller-1",
      releaseId: "rel-1",
      priceCredits: 50,
      sellerCredits: 40,
      platformFeeCredits: 10,
      entitled: true,
      productId: "seller-1/pack-1",
      krwAmount: 500,
    });
    walletMocks.getMembershipOverview.mockResolvedValueOnce(overview);

    const activeListener = vi.fn();
    const unsubscribedListener = vi.fn();
    const unsubscribeActive = subscribeMembershipWalletSync(activeListener);
    const unsubscribeRemoved = subscribeMembershipWalletSync(unsubscribedListener);
    unsubscribeRemoved();

    const attempt = await executeMarketplaceCreditPayment("rel-1");
    expect(attempt.ok).toBe(true);

    await vi.waitFor(() => {
      expect(activeListener).toHaveBeenCalledExactlyOnceWith(overview);
    });
    expect(unsubscribedListener).not.toHaveBeenCalled();
    unsubscribeActive();
  });

  it("syncMembershipWalletOverview가 실패해도 구독자에게 재조회 알림을 보낸다", async () => {
    walletMocks.getMembershipOverview.mockRejectedValueOnce(new Error("network"));
    const listener = vi.fn();
    const unsubscribe = subscribeMembershipWalletSync(listener);

    syncMembershipWalletOverview();
    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledExactlyOnceWith(undefined);
    });
    unsubscribe();
  });
});
