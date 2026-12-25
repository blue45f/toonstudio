/**
 * 마켓 구매 모달의 포인트 결제 사가 테스트 —
 * 차감→보관 확정 성공 시 완료 처리, 거절 시 환불과 미확정 시 재차감 없는 복구를 검증한다.
 * 지갑 스토어와 인증 스토어는 실제 모듈을 쓴다.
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
  payMarketplaceWithCredits: vi.fn(),
  getQuote: vi.fn(),
  navigate: vi.fn(),
  resolveCurrent: vi.fn(),
}));

vi.mock("@/platform/membership-wallet-client", () => ({
  getMembershipOverview: mocks.getMembershipOverview,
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

// GitHub secret scanning은 UUID 모양 문자열을 OpenVSX access token으로 오인한다.
// 경로 예외를 넓히지 않고 fixture를 세그먼트에서 조립해 탐지되지 않게 한다
// (docs/SECURITY_ADVISORY_EXCEPTIONS.md의 OpenVSX #3~#5 처리와 동일).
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
  // 계약상 레코드의 access는 free 하나뿐이다. 유료 여부는 아래 mocks.getQuote의 checkoutRequired가 정한다.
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

async function agreeAndBuyWithPoints() {
  await screen.findByText("유료 운영 테스트 정책");
  const pointButton = await screen.findByRole("button", { name: /포인트 10P로 구매/ });
  expect(pointButton).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("checkbox"));
  await waitFor(() => expect(pointButton).toHaveProperty("disabled", false));
  fireEvent.click(pointButton);
}

describe("MarketAcquisitionModal 포인트 구매", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    emitSession(session);
    useApp.setState({ userId: session.user.id });
    useAssetPointsStore.getState().resetForTests();
    // 로그인 보너스 10P 적립 — 500원 상품의 포인트 가격(10P)과 같다.
    const earned = useAssetPointsStore.getState().earn("auth.login.daily", "login:test");
    expect(earned.granted).toBe(true);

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
    mocks.getMembershipOverview.mockResolvedValue({});
    mocks.payMarketplaceWithCredits.mockResolvedValue({
      buyerPaymentId: "pay-modal-1",
      buyerId: session.user.id,
      sellerId: PUBLISHER_ID,
      releaseId: RESOURCE_ID,
      priceCredits: 10,
      sellerCredits: 8,
      platformFeeCredits: 2,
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

  it("포인트를 차감하고 보관까지 확정되면 곧바로 Studio로 이어진다", async () => {
    mocks.acquireResourceWithOutcome.mockResolvedValue({ state: "confirmed", current: true });
    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithPoints();

    // 획득→적용 원자화: 완료 화면에서 멈추지 않고 Studio 딥링크로 이동한다.
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.navigate).toHaveBeenCalledWith(
      marketStudioResourceHref(RESOURCE_ID),
    );
    expect(onAcquiredSuccess).toHaveBeenCalledTimes(1);
    expect(mocks.payMarketplaceWithCredits).toHaveBeenCalledExactlyOnceWith(
      RESOURCE_ID,
      expect.any(String),
    );
    expect(mocks.getMembershipOverview).toHaveBeenCalledTimes(1);
    expect(mocks.acquireResourceWithOutcome).toHaveBeenCalledExactlyOnceWith(paidRecord, LOGICAL_PACK_ID);
    const { events } = useAssetPointsStore.getState();
    expect(computeBalance(events, new Date())).toBe(0);
    expect(ownedResourceIds(events).has(RESOURCE_ID)).toBe(true);
  });

  it("서버 크레딧 잔액 부족(wallet_balance_insufficient)이나 402 응답이면 보관을 시도하지 않고 안내한다", async () => {
    mocks.payMarketplaceWithCredits.mockRejectedValueOnce(
      Object.assign(new Error("insufficient"), { status: 409, code: "wallet_balance_insufficient" }),
    );
    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithPoints();

    expect((await screen.findByRole("alert")).textContent).toContain("서버 크레딧 잔액이 부족해요");
    expect(mocks.getMembershipOverview).not.toHaveBeenCalled();
    expect(mocks.acquireResourceWithOutcome).not.toHaveBeenCalled();
    expect(onAcquiredSuccess).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(computeBalance(useAssetPointsStore.getState().events, new Date())).toBe(10);

    cleanup();
    mocks.payMarketplaceWithCredits.mockRejectedValueOnce(
      Object.assign(new Error("Payment Required"), { status: 402, code: "commerce_payment_required" }),
    );
    renderModal();
    await agreeAndBuyWithPoints();
    expect((await screen.findByRole("alert")).textContent).toContain("서버 크레딧 잔액이 부족해요");
    expect(mocks.getMembershipOverview).not.toHaveBeenCalled();
    expect(mocks.acquireResourceWithOutcome).not.toHaveBeenCalled();
  });

  it("서버 크레딧 결제 후 보관이 거절되면 거짓 환불 안내 대신 동기화 안내와 내 소재 보관 확인 복구를 제공한다", async () => {
    mocks.acquireResourceWithOutcome.mockResolvedValue({ state: "rejected" });
    mocks.verifyResourceAcquisition.mockResolvedValue({ state: "confirmed", current: true });
    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithPoints();

    const alertText = (await screen.findByRole("alert")).textContent ?? "";
    expect(alertText).toContain("크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요");
    expect(alertText).not.toContain("차감한 포인트를 되돌렸어요");
    expect(onAcquiredSuccess).not.toHaveBeenCalled();
    expect(mocks.getMembershipOverview).toHaveBeenCalledTimes(1);
    expect(mocks.acquireResourceWithOutcome).toHaveBeenCalledExactlyOnceWith(paidRecord, LOGICAL_PACK_ID);
    expect(mocks.navigate).not.toHaveBeenCalled();
    const { events } = useAssetPointsStore.getState();
    expect(computeBalance(events, new Date())).toBe(10);
    expect(ownedResourceIds(events).has(RESOURCE_ID)).toBe(false);
    const spend = events.find((event) => event.kind === "spend");
    expect(spend).toMatchObject({ resourceId: RESOURCE_ID, amount: 10 });
    expect(events.filter((event) => event.kind === "spend_refund")).toMatchObject([
      { spendEventId: spend?.id, amount: 10 },
    ]);

    const verifyButton = screen.getByRole("button", { name: "내 소재 보관 확인" });
    fireEvent.click(verifyButton);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(mocks.navigate).toHaveBeenCalledWith(marketStudioResourceHref(RESOURCE_ID));
    expect(onAcquiredSuccess).toHaveBeenCalledTimes(1);
  });

  it("로컬 포인트가 0이어도 서버 크레딧 결제된 리다이렉트 대상 릴리스로 보관 확인 복구가 동작한다", async () => {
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
    mocks.payMarketplaceWithCredits.mockImplementationOnce(async () => {
      // 서버 크레딧 결제 시점에 로컬 IndexedDB 잔액이 0이 되어 spend.ok === false인 상황을 재현한다.
      useAssetPointsStore.getState().resetForTests();
      return {
        buyerPaymentId: "pay-modal-redirect",
        buyerId: session.user.id,
        sellerId: PUBLISHER_ID,
        releaseId: REDIRECTED_ID,
        priceCredits: 10,
        sellerCredits: 8,
        platformFeeCredits: 2,
        entitled: true,
        productId: `${PUBLISHER_ID}/${redirectedRecord.packageId}`,
        krwAmount: 500,
      };
    });
    mocks.acquireResourceWithOutcome.mockResolvedValue({ state: "rejected" });
    mocks.verifyResourceAcquisition.mockResolvedValue({ state: "confirmed", current: true });

    const onAcquiredSuccess = renderModal();
    await agreeAndBuyWithPoints();

    const alertText = (await screen.findByRole("alert")).textContent ?? "";
    expect(alertText).toContain("크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요");
    expect(alertText).not.toContain("차감한 포인트를 되돌렸어요");
    expect(mocks.payMarketplaceWithCredits).toHaveBeenCalledExactlyOnceWith(
      REDIRECTED_ID,
      expect.any(String),
    );
    expect(mocks.getMembershipOverview).toHaveBeenCalledTimes(1);
    expect(computeBalance(useAssetPointsStore.getState().events, new Date())).toBe(0);
    expect(ownedResourceIds(useAssetPointsStore.getState().events).size).toBe(0);

    const verifyButton = await screen.findByRole("button", { name: "내 소재 보관 확인" });
    fireEvent.click(verifyButton);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(redirectedRecord);
    expect(mocks.navigate).toHaveBeenCalledWith(marketStudioResourceHref(REDIRECTED_ID));
    expect(onAcquiredSuccess).toHaveBeenCalledTimes(1);
  });

  it("보관이 미확정이면 모달을 다시 열어도 포인트 재차감 없이 조회로만 복구한다", async () => {
    mocks.acquireResourceWithOutcome.mockResolvedValue({ state: "unknown" });
    mocks.verifyResourceAcquisition
      .mockResolvedValueOnce({ state: "unknown" })
      .mockResolvedValueOnce({ state: "confirmed", current: true });
    const firstSuccess = renderModal();
    await agreeAndBuyWithPoints();

    expect((await screen.findByRole("alert")).textContent).toContain("내 소재 보관 확인");
    expect(firstSuccess).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    const spent = structuredClone(useAssetPointsStore.getState().events);
    expect(computeBalance(spent, new Date())).toBe(0);
    expect(spent.filter((event) => event.kind === "spend")).toMatchObject([
      { resourceId: RESOURCE_ID, amount: 10 },
    ]);
    expect(spent.some((event) => event.kind === "spend_refund")).toBe(false);

    cleanup();
    const onAcquiredSuccess = renderModal();
    const verify = await screen.findByRole("button", { name: "내 소재 보관 확인" });
    expect(screen.queryByRole("button", { name: /포인트 10P로 구매/ })).toBeNull();
    fireEvent.click(verify);
    expect((await screen.findByRole("alert")).textContent).toContain("추가 구매는 진행하지 않아요");
    expect(mocks.verifyResourceAcquisition).toHaveBeenCalledExactlyOnceWith(paidRecord);
    expect(useAssetPointsStore.getState().events).toEqual(spent);
    expect(onAcquiredSuccess).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "내 소재 보관 확인" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.navigate).toHaveBeenCalledWith(marketStudioResourceHref(RESOURCE_ID));
    expect(onAcquiredSuccess).toHaveBeenCalledTimes(1);
    expect(firstSuccess).not.toHaveBeenCalled();
    expect(mocks.verifyResourceAcquisition).toHaveBeenCalledTimes(2);
    expect(mocks.verifyResourceAcquisition).toHaveBeenLastCalledWith(paidRecord);
    expect(mocks.acquireResourceWithOutcome).toHaveBeenCalledExactlyOnceWith(paidRecord, LOGICAL_PACK_ID);
    expect(useAssetPointsStore.getState().events).toEqual(spent);
  });
});
