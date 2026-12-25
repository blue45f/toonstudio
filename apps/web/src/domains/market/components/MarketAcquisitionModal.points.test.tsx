/**
 * 마켓 구매 모달의 서버 스튜디오 크레딧 결제 사가 테스트 —
 * 10원=1C 환산, 서버 크레딧 결제(로컬 활동 포인트 이중 차감 0건),
 * PAID_OPERATIONS_DISABLED/잔액 부족/일일 한도 처리, 보관 미확정 복구를 검증한다.
 */

// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketAcquisitionModal } from "./MarketAcquisitionModal";
import type { useMarketLibrary } from "../hooks/use-market-library";
import {
  marketStudioHandoff,
  marketStudioResourceHref,
} from "../models/market-studio-handoff";

import {
  computeBalance,
  ownedResourceIds,
  useAssetPointsStore,
} from "@/domains/account/public/asset-points";
import { emitSession, SessionContext } from "@/domains/auth/public/session/auth-session-store";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useApp } from "@/shared/lib/store";

const mocks = vi.hoisted(() => ({
  acquireResourceWithOutcome: vi.fn<ReturnType<typeof useMarketLibrary>["acquireResourceWithOutcome"]>(),
  verifyResourceAcquisition: vi.fn<ReturnType<typeof useMarketLibrary>["verifyResourceAcquisition"]>(),
  getMembershipOverview: vi.fn(),
  getMembershipBillingMode: vi.fn(),
  payMarketplaceWithCredits: vi.fn(),
  getQuote: vi.fn(),
  navigate: vi.fn(),
  resolveCurrent: vi.fn(),
}));

vi.mock("@/platform/membership-wallet-client", () => ({
  getMembershipOverview: mocks.getMembershipOverview,
  getMembershipBillingMode: mocks.getMembershipBillingMode,
  payMarketplaceWithCredits: mocks.payMarketplaceWithCredits,
}));

vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({
    acquireResourceWithOutcome: mocks.acquireResourceWithOutcome,
    verifyResourceAcquisition: mocks.verifyResourceAcquisition,
  }),
}));

vi.mock("../models/market-acquisition-target", () => ({
  resolveCurrentMarketAcquisitionRecord: mocks.resolveCurrent,
}));

vi.mock("../commerce-api", () => ({
  getMarketplaceCommerceQuote: mocks.getQuote,
  getCommerceConfig: vi.fn(() => new Promise(() => undefined)),
}));

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => mocks.navigate };
});

const UUID_PREFIX = ["123e4567", "e89b", "42d3", "a456", "4266141742"].join("-");
const RESOURCE_ID = `${UUID_PREFIX}01`;
const REDIRECTED_ID = `${UUID_PREFIX}02`;
const PUBLISHER_ID = `${UUID_PREFIX}03`;
const LOGICAL_PACK_ID = `community:${"b".repeat(64)}`;
const session = { user: { id: "user-1" }, token: null };

const paidRecord: CreatorMarketplaceResourceRecord = {
  schemaVersion: 1,
  id: RESOURCE_ID,
  packageId: "test/brush/ink-paid",
  name: "유료 잉크 브러시",
  description: "웹툰 선화용 잉크 브러시",
  kind: "brush",
  resourceVersion: "1.0.0",
  minimumStudioVersion: "0.1.0",
  tags: ["브러시"],
  license: "toonspectrum-standard",
  attributionText: "출처 표기",
  containsAi: false,
  provenance: { origin: "original", authoredByPublisher: true },
  compatibility: { engines: ["canvas2d"] },
  entries: [],
  manifestHash: "3".repeat(64),
  manifestByteSize: 200,
  publisher: { id: PUBLISHER_ID, name: "브러시 제작자", avatar: null },
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
  isOwner: false,
  access: "free",
};

const target = {
  state: "available" as const,
  requestReleaseId: RESOURCE_ID,
  publisherId: PUBLISHER_ID,
  packageId: paidRecord.packageId,
  kind: paidRecord.kind,
  logicalPackId: LOGICAL_PACK_ID,
  currentHead: { id: RESOURCE_ID, resourceVersion: "1.0.0" },
};

function mockOverview(available = 500, remainingToday = 1000, dailyLimit = 1000) {
  return {
    wallet: {
      points: { available: 0, reserved: 0, lifetimeGranted: 0, lifetimeSpent: 0, bySource: {} },
      studioCredits: { available, reserved: 0, lifetimeGranted: available, lifetimeSpent: 0, bySource: {} },
    },
    creditCycle: {
      monthlyIncluded: 1000,
      dailyLimit,
      spentToday: Math.max(0, dailyLimit - remainingToday),
      remainingToday,
      monthlyResetsAt: "2026-12-01T00:00:00.000Z",
      dailyResetsAt: "2026-11-02T00:00:00.000Z",
    },
  };
}

function renderModal() {
  const onAcquiredSuccess = vi.fn();
  render(
    <MemoryRouter>
      <SessionContext.Provider value={{ data: session, ready: true, status: "authenticated", update: async () => session }}>
        <MarketAcquisitionModal
          open
          onClose={vi.fn()}
          onAcquiredSuccess={onAcquiredSuccess}
          record={paidRecord}
          studioHandoff={marketStudioHandoff(paidRecord)}
        />
      </SessionContext.Provider>
    </MemoryRouter>,
  );
  return onAcquiredSuccess;
}

async function agreeAndBuyWithCredits() {
  await screen.findByText("유료 운영 테스트 정책");
  const creditButton = await screen.findByRole("button", { name: /스튜디오 크레딧 50 C로 구매/ });
  expect(creditButton).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("checkbox"));
  await waitFor(() => expect(creditButton).toHaveProperty("disabled", false));
  fireEvent.click(creditButton);
}

describe("MarketAcquisitionModal 스튜디오 크레딧 구매", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    emitSession(session);
    useApp.setState({ userId: session.user.id });
    useAssetPointsStore.getState().resetForTests();
    expect(useAssetPointsStore.getState().earn("auth.login.daily", "login:test").granted).toBe(true);

    mocks.getQuote.mockImplementation(async (resourceId: string) => ({
      resourceId,
      productId: resourceId,
      productType: "market-resource",
      productName: "유료 잉크 브러시",
      operationMode: "paid",
      checkoutRequired: true,
      alreadyEntitled: false,
      amount: 500,
      currency: "KRW",
      provider: "mock",
      providerMode: null,
      checkoutEnabled: false,
      disabledReason: "provider-not-configured",
      paymentMethods: [],
      policyNotice: "유료 운영 테스트 정책",
    }));
    mocks.resolveCurrent.mockResolvedValue({
      requestedReleaseId: RESOURCE_ID,
      targetReleaseId: RESOURCE_ID,
      redirectedToCurrentHead: false,
      target,
      record: paidRecord,
    });
    mocks.getMembershipOverview.mockResolvedValue(mockOverview(500, 1000));
    mocks.getMembershipBillingMode.mockResolvedValue({
      paidOperationsEnabled: true,
      mode: "paid-credit-active",
      subscriptionsEnabled: true,
      creditPurchasesEnabled: true,
      krwPerCredit: 10,
    });
    mocks.payMarketplaceWithCredits.mockResolvedValue({
      buyerPaymentId: "pay-modal-1",
      buyerId: session.user.id,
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
    cleanup();
    useAssetPointsStore.getState().resetForTests();
    emitSession(null);
    useApp.setState({ userId: null });
    vi.restoreAllMocks();
  });

  it("서버 studio_credits로 결제하고 로컬 포인트 이중 차감 없이 곧바로 Studio로 이어진다", async () => {
    mocks.acquireResourceWithOutcome.mockResolvedValue({ state: "confirmed", current: true });
    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithCredits();

    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.navigate).toHaveBeenCalledWith(marketStudioResourceHref(RESOURCE_ID));
    expect(onAcquiredSuccess).toHaveBeenCalledTimes(1);
    expect(mocks.payMarketplaceWithCredits).toHaveBeenCalledExactlyOnceWith(
      RESOURCE_ID,
      expect.any(String),
    );
    expect(mocks.acquireResourceWithOutcome).toHaveBeenCalledExactlyOnceWith(paidRecord, LOGICAL_PACK_ID);
    // 로컬 활동 포인트 지갑은 이중 차감하지 않는다.
    const { events } = useAssetPointsStore.getState();
    expect(computeBalance(events, new Date())).toBe(10);
    expect(ownedResourceIds(events).has(RESOURCE_ID)).toBe(false);
  });

  it("서버가 대문자 PAID_OPERATIONS_DISABLED(403)를 반환하면 유료 크레딧 비활성화 안내를 표시한다", async () => {
    mocks.payMarketplaceWithCredits.mockRejectedValueOnce(
      Object.assign(new Error("Forbidden"), { status: 403, code: "PAID_OPERATIONS_DISABLED" }),
    );
    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithCredits();

    expect((await screen.findByRole("alert")).textContent).toContain("현재 유료 크레딧 결제가 비활성화되어 있어요.");
    expect(mocks.acquireResourceWithOutcome).not.toHaveBeenCalled();
    expect(onAcquiredSuccess).not.toHaveBeenCalled();
  });

  it("서버 크레딧 잔액 부족(wallet_balance_insufficient)이나 402 응답이면 보관을 시도하지 않고 안내한다", async () => {
    mocks.payMarketplaceWithCredits.mockRejectedValueOnce(
      Object.assign(new Error("insufficient"), { status: 409, code: "wallet_balance_insufficient" }),
    );
    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithCredits();

    expect((await screen.findByRole("alert")).textContent).toContain("서버 크레딧 잔액이 부족해요");
    expect(mocks.acquireResourceWithOutcome).not.toHaveBeenCalled();
    expect(onAcquiredSuccess).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();

    cleanup();
    mocks.payMarketplaceWithCredits.mockRejectedValueOnce(
      Object.assign(new Error("Payment Required"), { status: 402, code: "commerce_payment_required" }),
    );
    renderModal();
    await agreeAndBuyWithCredits();
    expect((await screen.findByRole("alert")).textContent).toContain("서버 크레딧 잔액이 부족해요");
    expect(mocks.acquireResourceWithOutcome).not.toHaveBeenCalled();
  });

  it("서버 크레딧 결제 후 보관이 거절되면 동기화 안내와 내 소재 보관 확인 복구를 제공한다", async () => {
    mocks.acquireResourceWithOutcome.mockResolvedValue({ state: "rejected" });
    mocks.verifyResourceAcquisition.mockResolvedValue({ state: "confirmed", current: true });
    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithCredits();

    const alertText = (await screen.findByRole("alert")).textContent ?? "";
    expect(alertText).toContain("크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요");
    expect(alertText).not.toContain("차감한 포인트를 되돌렸어요");
    expect(onAcquiredSuccess).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(computeBalance(useAssetPointsStore.getState().events, new Date())).toBe(10);

    const verifyButton = screen.getByRole("button", { name: "내 소재 보관 확인" });
    fireEvent.click(verifyButton);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(mocks.navigate).toHaveBeenCalledWith(marketStudioResourceHref(RESOURCE_ID));
    expect(onAcquiredSuccess).toHaveBeenCalledTimes(1);
  });

  it("리다이렉트된 최신 릴리스 결제 후 보관이 실패해도 결제된 targetRecord.id로 보관 확인 복구가 동작한다", async () => {
    const redirectedRecord: CreatorMarketplaceResourceRecord = {
      ...paidRecord,
      id: REDIRECTED_ID,
      resourceVersion: "1.0.1",
      name: "유료 잉크 브러시 v1.0.1",
    };
    mocks.resolveCurrent.mockResolvedValue({
      requestedReleaseId: RESOURCE_ID,
      targetReleaseId: REDIRECTED_ID,
      redirectedToCurrentHead: false,
      target: {
        ...target,
        currentHead: { id: REDIRECTED_ID, resourceVersion: "1.0.1" },
      },
      record: redirectedRecord,
    });
    mocks.payMarketplaceWithCredits.mockResolvedValueOnce({
      buyerPaymentId: "pay-modal-redirect",
      buyerId: session.user.id,
      sellerId: PUBLISHER_ID,
      releaseId: REDIRECTED_ID,
      priceCredits: 50,
      sellerCredits: 40,
      platformFeeCredits: 10,
      entitled: true,
      productId: `${PUBLISHER_ID}/${redirectedRecord.packageId}`,
      krwAmount: 500,
    });
    mocks.acquireResourceWithOutcome.mockResolvedValue({ state: "rejected" });
    mocks.verifyResourceAcquisition.mockResolvedValue({ state: "confirmed", current: true });

    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithCredits();

    expect((await screen.findByRole("alert")).textContent).toContain("크레딧 결제는 완료됐지만");
    expect(mocks.payMarketplaceWithCredits).toHaveBeenCalledExactlyOnceWith(
      REDIRECTED_ID,
      expect.any(String),
    );

    const verifyButton = await screen.findByRole("button", { name: "내 소재 보관 확인" });
    fireEvent.click(verifyButton);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(redirectedRecord);
    expect(mocks.navigate).toHaveBeenCalledWith(marketStudioResourceHref(REDIRECTED_ID));
    expect(onAcquiredSuccess).toHaveBeenCalledTimes(1);
  });

  it("보관이 미확정이면 재결제 없이 내 소재 보관 확인으로 조회 복구한다", async () => {
    mocks.acquireResourceWithOutcome.mockResolvedValue({ state: "unknown" });
    mocks.verifyResourceAcquisition
      .mockResolvedValueOnce({ state: "unknown" })
      .mockResolvedValueOnce({ state: "confirmed", current: true });
    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithCredits();

    expect((await screen.findByRole("alert")).textContent).toContain("내 소재 보관 확인");
    expect(onAcquiredSuccess).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /스튜디오 크레딧 .*C로 구매/ })).toBeNull();

    const verify = screen.getByRole("button", { name: "내 소재 보관 확인" });
    fireEvent.click(verify);
    expect((await screen.findByRole("alert")).textContent).toContain("추가 결제 없이");
    expect(mocks.verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(paidRecord);

    fireEvent.click(screen.getByRole("button", { name: "내 소재 보관 확인" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.navigate).toHaveBeenCalledWith(marketStudioResourceHref(RESOURCE_ID));
    expect(onAcquiredSuccess).toHaveBeenCalledTimes(1);
    expect(mocks.payMarketplaceWithCredits).toHaveBeenCalledTimes(1);
    expect(mocks.verifyResourceAcquisition).toHaveBeenCalledTimes(2);
  });

  it("크레딧 결제 후 보관 요청이 일시 실패해 GET /library가 미보유여도 내 소재 보관 확인이 멱등 보관을 재시도해 완료한다", async () => {
    mocks.acquireResourceWithOutcome
      .mockRejectedValueOnce(new Error("transient 502"))
      .mockResolvedValueOnce({ state: "confirmed", current: true });
    mocks.verifyResourceAcquisition.mockResolvedValueOnce({ state: "unknown" });
    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithCredits();

    expect((await screen.findByRole("alert")).textContent).toContain("크레딧 결제는 완료됐지만");
    expect(mocks.payMarketplaceWithCredits).toHaveBeenCalledTimes(1);
    expect(mocks.acquireResourceWithOutcome).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "내 소재 보관 확인" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(mocks.acquireResourceWithOutcome).toHaveBeenCalledTimes(2);
    expect(mocks.acquireResourceWithOutcome).toHaveBeenNthCalledWith(2, paidRecord, LOGICAL_PACK_ID);
    expect(mocks.payMarketplaceWithCredits).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).toHaveBeenCalledWith(marketStudioResourceHref(RESOURCE_ID));
    expect(onAcquiredSuccess).toHaveBeenCalledTimes(1);
  });

  it("commerce_native_purchase_unavailable 견적이면 크레딧 결제 버튼을 미리 닫고 안내를 표시한다", async () => {
    mocks.getQuote.mockResolvedValue({
      resourceId: RESOURCE_ID,
      productId: RESOURCE_ID,
      productType: "market-resource",
      productName: "유료 잉크 브러시",
      operationMode: "paid",
      checkoutRequired: true,
      alreadyEntitled: false,
      amount: 500,
      currency: "KRW",
      provider: "mock",
      providerMode: null,
      checkoutEnabled: false,
      disabledReason: "commerce_native_purchase_unavailable",
      paymentMethods: [],
      policyNotice: "유료 운영 테스트 정책",
    });
    renderModal();

    expect(
      await screen.findByText(/결제 정산 전환 준비 중이라 유료 크레딧 결제를 잠시 닫아 두었어요/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /스튜디오 크레딧 .*C로 구매/ })).toBeNull();
    expect(mocks.payMarketplaceWithCredits).not.toHaveBeenCalled();
  });
});
