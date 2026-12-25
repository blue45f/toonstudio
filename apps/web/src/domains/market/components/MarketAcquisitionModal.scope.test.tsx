// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketAcquisitionModal } from "./MarketAcquisitionModal";
import { MarketInstallJourney } from "./MarketInstallJourney";
import { marketStudioHandoff } from "../models/market-studio-handoff";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

const mocks = vi.hoisted(() => ({
  owner: "account-a" as string | null,
  walletOwner: "account-a" as string | null,
  revision: 1,
  getQuote: vi.fn(),
  resolve: vi.fn(),
  acquire: vi.fn(),
  navigate: vi.fn(),
  spend: vi.fn(),
  refund: vi.fn(),
  outcome: vi.fn(),
  verify: vi.fn(),
  getMembershipOverview: vi.fn(),
  payWithCredits: vi.fn(),
  owned: new Set<string>(),
}));

vi.mock("@/platform/membership-wallet-client", () => ({
  getMembershipOverview: mocks.getMembershipOverview,
  payMarketplaceWithCredits: mocks.payWithCredits,
}));

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSessionRevision: () => mocks.revision,
  getAuthUserId: () => mocks.owner,
  listeners: new Set(),
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  getAuthUserId: () => mocks.owner,
  useSession: () => mocks.owner
    ? { ready: true, status: "authenticated", data: { user: { id: mocks.owner } } }
    : { ready: true, status: "unauthenticated", data: null },
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: { getState: () => ({ userId: mocks.walletOwner }) },
}));
vi.mock("@/domains/account/public/asset-points", () => ({
  pointPriceForKrw: (amount: number) => amount,
  useCurrentOwnerAssetPointEvents: () => [],
  ownedResourceIds: () => mocks.owned,
  useAssetPointsStore: { getState: () => ({ spendForResourceWithRefund: mocks.spend }) },
}));
vi.mock("./MarketPointPurchaseOption", () => ({
  MarketPointPurchaseOption: ({
    agreed,
    submitting,
    serverCreditCharged,
    onPurchase,
    onVerifyAcquisition,
  }: {
    agreed: boolean;
    submitting: boolean;
    serverCreditCharged?: boolean;
    onPurchase: () => void;
    onVerifyAcquisition: () => void;
  }) => serverCreditCharged
    ? <button type="button" disabled={submitting} onClick={onVerifyAcquisition}>내 소재 보관 확인</button>
    : <button type="button" disabled={!agreed || submitting} onClick={onPurchase}>크레딧 구매</button>,
}));
vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({ acquireResource: mocks.acquire, acquireResourceWithOutcome: mocks.outcome, verifyResourceAcquisition: mocks.verify }),
}));
vi.mock("../commerce-api", () => ({
  getMarketplaceCommerceQuote: mocks.getQuote,
  getCommerceConfig: vi.fn(() => new Promise(() => undefined)),
}));
vi.mock("../models/market-acquisition-target", () => ({ resolveCurrentMarketAcquisitionRecord: mocks.resolve }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...await importOriginal<typeof import("react-router-dom")>(),
  useNavigate: () => mocks.navigate,
}));

const record: CreatorMarketplaceResourceRecord = {
  schemaVersion: 1,
  id: "123e4567-e89b-42d3-a456-426614174101",
  packageId: "studio/brush/ink",
  name: "잉크 브러시",
  description: "선화용 브러시",
  kind: "brush",
  resourceVersion: "1.0.0",
  minimumStudioVersion: "0.1.0",
  tags: ["잉크"],
  license: "cc0-1.0",
  attributionText: "",
  containsAi: false,
  provenance: { origin: "original", authoredByPublisher: true },
  compatibility: { engines: ["canvas2d"] },
  entries: [],
  manifestHash: "a".repeat(64),
  manifestByteSize: 200,
  publisher: { id: "publisher", name: "제작자", avatar: null },
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  isOwner: false,
  access: "free",
};

function quote(paid = false): MarketplaceCommerceQuote {
  return {
    resourceId: record.id, productId: record.id, productType: "market-resource",
    productName: record.name, operationMode: paid ? "paid" : "free",
    checkoutRequired: paid, alreadyEntitled: false, amount: paid ? 30 : 0,
    currency: "KRW", provider: "mock", providerMode: null, checkoutEnabled: paid,
    disabledReason: null, paymentMethods: [], policyNotice: "현재 가격 확인됨",
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("응답 대기가 준비되지 않았어요."); };
  let reject: (reason?: unknown) => void = () => { throw new Error("응답 대기가 준비되지 않았어요."); };
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function setup() {
  const onClose = vi.fn();
  const onAcquiredSuccess = vi.fn();
  const props = { open: true, onClose, onAcquiredSuccess, record, studioHandoff: marketStudioHandoff(record) };
  return { ...render(<MarketAcquisitionModal {...props} />), props, onClose, onAcquiredSuccess };
}

async function submit(points = false) {
  await screen.findByText("현재 가격 확인됨");
  fireEvent.click(screen.getByRole("checkbox"));
  const button = screen.getByRole("button", { name: points ? "크레딧 구매" : /^(내 소재에 추가|결제하고 내 소재에 추가)$/ });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button);
  await waitFor(() => expect(mocks.getQuote).toHaveBeenCalledTimes(2));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.owner = "account-a";
  mocks.walletOwner = "account-a";
  mocks.revision = 1;
  mocks.owned.clear();
  mocks.outcome.mockImplementation(async (...args: unknown[]) => await mocks.acquire(...args)
    ? { state: "confirmed", current: true } : { state: "rejected" });
  mocks.verify.mockResolvedValue({ state: "unknown" });
  mocks.getQuote.mockResolvedValue(quote());
  mocks.acquire.mockResolvedValue(true);
  mocks.refund.mockReturnValue(true);
  mocks.spend.mockReturnValue({ ok: true, eventId: "spend-a", refund: mocks.refund });
  mocks.getMembershipOverview.mockResolvedValue({});
  mocks.payWithCredits.mockResolvedValue({
    buyerPaymentId: "pay-scope-1",
    buyerId: "account-a",
    sellerId: "publisher",
    releaseId: record.id,
    priceCredits: 1,
    sellerCredits: 1,
    platformFeeCredits: 0,
    entitled: true,
    productId: record.id,
    krwAmount: 30,
  });
  mocks.resolve.mockImplementation(async (current: CreatorMarketplaceResourceRecord) => ({
    record: current, requestedReleaseId: current.id, targetReleaseId: current.id,
    redirectedToCurrentHead: false, target: { logicalPackId: "community:pack-a" },
  }));
});
afterEach(cleanup);

describe("마켓 획득 요청의 계정과 화면 수명", () => {
  it.each(["account", "session", "close", "resource", "target"] as const)(
    "%s 변경 뒤 늦은 가격 응답으로 취득하거나 이동하지 않는다",
    async (change) => {
      const pending = deferred<MarketplaceCommerceQuote>();
      mocks.getQuote.mockResolvedValueOnce(quote()).mockReturnValueOnce(pending.promise);
      const view = setup();
      await submit();
      if (change === "account") { mocks.owner = "account-b"; mocks.walletOwner = "account-b"; mocks.revision += 1; }
      if (change === "session") mocks.revision += 1;
      if (change === "close") fireEvent.click(screen.getByRole("button", { name: "닫기" }));
      if (change === "resource") {
        const next = { ...record, id: "123e4567-e89b-42d3-a456-426614174102" };
        view.rerender(<MarketAcquisitionModal {...view.props} record={next} studioHandoff={marketStudioHandoff(next)} />);
      }
      if (change === "target") {
        view.rerender(<MarketAcquisitionModal {...view.props} studioHandoff={marketStudioHandoff(record, "no-verified-receipt", "/studio/p/next/d/next")} />);
      }
      await act(async () => { pending.resolve(quote(true)); await pending.promise; });
      expect(mocks.acquire).not.toHaveBeenCalled();
      expect(mocks.spend).not.toHaveBeenCalled();
      expect(mocks.navigate).not.toHaveBeenCalled();
      expect(view.onAcquiredSuccess).not.toHaveBeenCalled();
    },
  );

  it("계정 변경 렌더에서 동의와 이전 계정의 견적을 초기화한다", async () => {
    const nextQuote = deferred<MarketplaceCommerceQuote>();
    mocks.getQuote.mockResolvedValueOnce(quote()).mockReturnValueOnce(nextQuote.promise);
    const view = setup();
    await screen.findByText("현재 가격 확인됨");
    fireEvent.click(screen.getByRole("checkbox"));
    mocks.owner = "account-b"; mocks.walletOwner = "account-b"; mocks.revision += 1;
    view.rerender(<MarketAcquisitionModal {...view.props} />);
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByText("현재 가격 확인됨")).toBeNull();
    expect((screen.getByRole("button", { name: "내 소재에 추가" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { nextQuote.resolve(quote()); await nextQuote.promise; });
  });

  it("닫았다 다시 연 모달에 이전 취득 응답을 붙이지 않는다", async () => {
    const acquired = deferred<boolean>();
    mocks.acquire.mockReturnValueOnce(acquired.promise);
    const view = setup();
    await submit();
    await waitFor(() => expect(mocks.acquire).toHaveBeenCalledTimes(1));
    view.rerender(<MarketAcquisitionModal {...view.props} open={false} />);
    view.rerender(<MarketAcquisitionModal {...view.props} />);
    await act(async () => { acquired.resolve(true); await acquired.promise; });
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(view.onAcquiredSuccess).not.toHaveBeenCalled();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  });

  it("이전 계정의 최초 가격 조회 실패를 새 계정에 표시하지 않는다", async () => {
    const initial = deferred<MarketplaceCommerceQuote>();
    mocks.getQuote.mockReturnValueOnce(initial.promise).mockResolvedValue(quote());
    const view = setup();
    mocks.owner = "account-b"; mocks.revision += 1;
    view.rerender(<MarketAcquisitionModal {...view.props} />);
    await screen.findByText("현재 가격 확인됨");
    await act(async () => { initial.reject(new Error("이전 계정 오류")); await initial.promise.catch(() => undefined); });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("가격을 기다리는 중 계정이 바뀌면 서버 크레딧을 결제하지 않는다", async () => {
    const pending = deferred<MarketplaceCommerceQuote>();
    mocks.getQuote.mockResolvedValueOnce(quote(true)).mockReturnValueOnce(pending.promise);
    setup(); await submit(true);
    mocks.owner = "account-b"; mocks.walletOwner = "account-b"; mocks.revision += 1;
    await act(async () => { pending.resolve(quote(true)); await pending.promise; });
    expect(mocks.payWithCredits).not.toHaveBeenCalled();
    expect(mocks.spend).not.toHaveBeenCalled();
    expect(mocks.acquire).not.toHaveBeenCalled();
  });

  it("로그인 계정과 지갑 계정이 다르면 크레딧 결제를 시작하지 않는다", async () => {
    mocks.getQuote.mockResolvedValue(quote(true));
    setup(); await screen.findByText("현재 가격 확인됨");
    fireEvent.click(screen.getByRole("checkbox"));
    mocks.walletOwner = "account-b";
    fireEvent.click(screen.getByRole("button", { name: "크레딧 구매" }));
    expect(mocks.resolve).not.toHaveBeenCalled();
    expect(mocks.payWithCredits).not.toHaveBeenCalled();
    expect(mocks.spend).not.toHaveBeenCalled();
  });

  it("계정 교체 뒤 이전 계정의 보관 실패가 새 계정의 화면을 오염시키지 않으며 로컬 포인트를 이중 차감하지 않는다", async () => {
    const acquired = deferred<boolean>();
    mocks.getQuote.mockResolvedValue(quote(true));
    mocks.acquire.mockReturnValueOnce(acquired.promise);
    const view = setup(); await submit(true);
    await waitFor(() => expect(mocks.payWithCredits).toHaveBeenCalledTimes(1));
    expect(mocks.spend).not.toHaveBeenCalled();
    mocks.owner = "account-b"; mocks.walletOwner = "account-b"; mocks.revision += 1;
    view.rerender(<MarketAcquisitionModal {...view.props} />);
    await act(async () => { acquired.resolve(false); await acquired.promise; });
    expect(mocks.spend).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(view.onAcquiredSuccess).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  });

  it("닫힌 모달의 성공한 보관은 새 화면으로 이동하지 않고 로컬 포인트를 건드리지 않는다", async () => {
    const acquired = deferred<boolean>();
    mocks.getQuote.mockResolvedValue(quote(true));
    mocks.acquire.mockReturnValueOnce(acquired.promise);
    const view = setup(); await submit(true);
    await waitFor(() => expect(mocks.payWithCredits).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    await act(async () => { acquired.resolve(true); await acquired.promise; });
    expect(mocks.spend).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(view.onAcquiredSuccess).not.toHaveBeenCalled();
  });

  it("서버 크레딧 결제 후 보관이 거절되면 환불됐다고 안내하지 않고 동기화 확인을 안내한다", async () => {
    mocks.getQuote.mockResolvedValue(quote(true));
    mocks.acquire.mockResolvedValue(false);
    setup(); await submit(true);
    await screen.findByText(/크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요/);
    expect(screen.queryByText(/차감한 포인트를 되돌렸어요/)).toBeNull();
    expect(mocks.spend).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("접수 결과 미확인은 재결제·재접수 없이 보관 조회로 복구한다", async () => {
    mocks.getQuote.mockResolvedValue(quote(true));
    mocks.outcome.mockResolvedValue({ state: "unknown" });
    const view = setup();
    await submit(true);
    await screen.findByText(/크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요/);
    expect((screen.getByRole("button", { name: "결제하고 내 소재에 추가" }) as HTMLButtonElement).disabled).toBe(true);
    mocks.verify.mockResolvedValue({ state: "confirmed", current: true });
    fireEvent.click(screen.getByRole("button", { name: "내 소재 보관 확인" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith(view.props.studioHandoff.href));
    expect(mocks.payWithCredits).toHaveBeenCalledTimes(1);
    expect(mocks.spend).not.toHaveBeenCalled();
    expect(mocks.outcome).toHaveBeenCalledTimes(1);
    expect(mocks.verify).toHaveBeenCalledWith(record);
  });

  it("접수 호출 자체가 예외를 던져도 동기화 확인 안내를 유지한다", async () => {
    mocks.getQuote.mockResolvedValue(quote(true));
    mocks.outcome.mockRejectedValue(new Error("network disconnected"));
    setup();
    await submit(true);
    await screen.findByText(/크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요/);
    expect(mocks.spend).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("서버 성공이지만 폐기된 요청은 현재 화면을 이동시키지 않는다", async () => {
    mocks.getQuote.mockResolvedValue(quote(true));
    mocks.outcome.mockResolvedValue({ state: "confirmed", current: false });
    setup();
    await submit(true);
    await waitFor(() => expect(mocks.outcome).toHaveBeenCalledTimes(1));
    expect(mocks.spend).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("완료 콜백에서 세션이 바뀌어도 이전 작업으로 이동하지 않는다", async () => {
    const view = setup();
    view.onAcquiredSuccess.mockImplementation(() => { mocks.owner = "account-b"; mocks.revision += 1; });
    await submit();
    await waitFor(() => expect(view.onAcquiredSuccess).toHaveBeenCalledTimes(1));
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});

describe("소재 종류별 실제 완료 안내", () => {
  it.each(["template", "3d-preset", "3d-asset"] as const)("%s의 사용자 선택과 완료 증거를 안내한다", (kind) => {
    const current = { ...record, kind };
    const handoff = marketStudioHandoff(current);
    const modal = render(<MarketAcquisitionModal open onClose={vi.fn()} record={current} studioHandoff={handoff} />);
    expect(screen.getByText(handoff.summary)).toBeTruthy();
    expect(screen.queryByText(/별도의 설치 단계는 없어요/)).toBeNull();
    expect(screen.getByText(handoff.completionEvidence)).toBeTruthy();
    modal.unmount();
    render(<MarketInstallJourney acquired handoff={handoff} record={current} snapshot={{
      trackable: false, logicalPackId: "community:pack-a", receipt: null, state: "no-verified-receipt",
    }} />);
    expect(screen.getByText(handoff.completionEvidence)).toBeTruthy();
    expect(document.querySelector('[data-market-install-step="activate"]')?.getAttribute("data-market-install-step-state")).toBe("pending");
  });
});
