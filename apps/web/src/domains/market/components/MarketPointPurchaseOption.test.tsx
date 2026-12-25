/**
 * 마켓 스튜디오 크레딧 결제 옵션 테스트 — 게스트 로그인 유도, 서버 10원=1C 환산,
 * 유료 비활성화, 일일 한도 초과, 잔액 부족, 구매 버튼, 서버 결제 완료 복구 카드를 검증한다.
 */

// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketPointPurchaseOption } from "./MarketPointPurchaseOption";

const authState = vi.hoisted(() => ({ userId: null as string | null }));
const requestAuthModalOpen = vi.hoisted(() => vi.fn());
const walletMocks = vi.hoisted(() => ({
  getMembershipOverview: vi.fn(),
  getMembershipBillingMode: vi.fn(),
}));

vi.mock("@/shared/lib/store", () => {
  const useApp = (selector: (state: { userId: string | null }) => unknown) =>
    selector({ userId: authState.userId });
  useApp.getState = () => ({ userId: authState.userId });
  return { useApp };
});

vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen,
}));

vi.mock("@/platform/membership-wallet-client", () => ({
  getMembershipOverview: walletMocks.getMembershipOverview,
  getMembershipBillingMode: walletMocks.getMembershipBillingMode,
}));

const RESOURCE_ID = "123e4567-e89b-42d3-a456-426614174101";

function mockStudioCredits({
  available = 500,
  remainingToday = 1000,
  dailyLimit = 1000,
  paidOperationsEnabled = true,
  krwPerCredit = 10,
} = {}) {
  walletMocks.getMembershipOverview.mockResolvedValue({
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
  });
  walletMocks.getMembershipBillingMode.mockResolvedValue({
    paidOperationsEnabled,
    mode: paidOperationsEnabled ? "paid-credit-active" : "free-activity-beta",
    subscriptionsEnabled: paidOperationsEnabled,
    creditPurchasesEnabled: paidOperationsEnabled,
    krwPerCredit,
  });
}

function renderOption(overrides: Partial<{
  agreed: boolean;
  submitting: boolean;
  onPurchase: () => void;
  onVerifyAcquisition: () => void;
  krwAmount: number;
  serverCreditCharged: boolean;
  nativePurchaseUnavailable: boolean;
}> = {}) {
  return render(
    <MemoryRouter>
      <MarketPointPurchaseOption
        resourceId={RESOURCE_ID}
        resourceName="잉크 브러시"
        krwAmount={overrides.krwAmount ?? 4900}
        agreed={overrides.agreed ?? true}
        submitting={overrides.submitting ?? false}
        serverCreditCharged={overrides.serverCreditCharged ?? false}
        nativePurchaseUnavailable={overrides.nativePurchaseUnavailable ?? false}
        onPurchase={overrides.onPurchase ?? (() => {})}
        onVerifyAcquisition={overrides.onVerifyAcquisition}
      />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  authState.userId = null;
  mockStudioCredits();
});

afterEach(cleanup);

describe("MarketPointPurchaseOption", () => {
  it("게스트에게는 로그인 유도를 보여주고, 누르면 로그인 모달을 요청한다", () => {
    renderOption();
    expect(screen.getByText(/490 C/)).toBeTruthy();
    expect(screen.getByText(/스튜디오 크레딧은 로그인 후 이용할 수 있어요/)).toBeTruthy();
    const loginButton = screen.getByRole("button", { name: "로그인하고 크레딧 쓰기" });
    expect(loginButton.className).toContain("min-h-11");
    fireEvent.click(loginButton);
    expect(requestAuthModalOpen).toHaveBeenCalledWith(
      expect.objectContaining({ source: "market-point-purchase", mode: "login" }),
    );
    expect(walletMocks.getMembershipOverview).not.toHaveBeenCalled();
  });

  it("잔액이 부족하면 정확한 부족분(10원=1C)과 멤버십 지갑 링크(min-h-11)를 안내한다", async () => {
    authState.userId = "user-1";
    mockStudioCredits({ available: 120, remainingToday: 1000 });
    renderOption({ krwAmount: 4900 });

    // ₩4,900 -> 490 C, 보유 120 C -> 370 C 부족
    expect(await screen.findByText(/내 스튜디오 크레딧 120 C/)).toBeTruthy();
    expect(screen.getByText(/스튜디오 크레딧이 370 C 부족해요/)).toBeTruthy();
    const link = screen.getByRole("link", { name: "크레딧·멤버십 확인" });
    expect(link.getAttribute("href")).toBe("/account/membership");
    expect(link.className).toContain("min-h-11");
    expect(screen.queryByRole("button", { name: /스튜디오 크레딧 .*C로 구매/ })).toBeNull();
  });

  it("잔액은 충분하지만 일일 한도가 부족하면 일일 한도 초과 문구를 표시한다", async () => {
    authState.userId = "user-1";
    mockStudioCredits({ available: 800, remainingToday: 200, dailyLimit: 1000 });
    renderOption({ krwAmount: 4900 });

    expect(await screen.findByText(/오늘 사용할 수 있는 크레딧 한도\(200 C\)를 넘어요/)).toBeTruthy();
    expect(screen.queryByText(/부족해요/)).toBeNull();
    expect(screen.queryByRole("button", { name: /스튜디오 크레딧 .*C로 구매/ })).toBeNull();
  });

  it("유료 운영이 비활성화되어 있으면 비활성화 안내만 표시하고 구매를 막는다", async () => {
    authState.userId = "user-1";
    mockStudioCredits({ available: 900, remainingToday: 900, paidOperationsEnabled: false });
    renderOption({ krwAmount: 4900 });

    expect(await screen.findByText("현재 크레딧 유료 결제가 비활성화되어 있어요.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /스튜디오 크레딧 .*C로 구매/ })).toBeNull();
  });

  it("잔액과 일일 한도가 충분하면 서버 환산가(490 C)로 구매 버튼을 보여주고 동의 전 비활성화한다", async () => {
    authState.userId = "user-1";
    mockStudioCredits({ available: 600, remainingToday: 500 });
    const onPurchase = vi.fn();
    const { rerender } = renderOption({ agreed: false, onPurchase, krwAmount: 4900 });

    const button = await screen.findByRole("button", { name: /스튜디오 크레딧 490 C로 구매/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.className).toContain("min-h-11");

    rerender(
      <MemoryRouter>
        <MarketPointPurchaseOption
          resourceId={RESOURCE_ID}
          resourceName="잉크 브러시"
          krwAmount={4900}
          agreed
          submitting={false}
          onPurchase={onPurchase}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /스튜디오 크레딧 490 C로 구매/ }));
    expect(onPurchase).toHaveBeenCalledTimes(1);
  });

  it("serverCreditCharged 상태이면 추가 결제 버튼 대신 내 소재 보관 확인(min-h-11) 복구 카드를 표시한다", async () => {
    authState.userId = "user-1";
    mockStudioCredits({ available: 110, remainingToday: 110 });
    const onPurchase = vi.fn();
    const onVerifyAcquisition = vi.fn();
    renderOption({
      onPurchase,
      onVerifyAcquisition,
      krwAmount: 0,
      agreed: false,
      serverCreditCharged: true,
    });

    const verifyButton = await screen.findByRole("button", { name: "내 소재 보관 확인" });
    expect(verifyButton.className).toContain("min-h-11");
    fireEvent.click(verifyButton);
    expect(onVerifyAcquisition).toHaveBeenCalledTimes(1);
    expect(onPurchase).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /스튜디오 크레딧 .*C로 구매/ })).toBeNull();
  });

  it("nativePurchaseUnavailable=true이면 결제 버튼 대신 정산 전환 준비 안내를 보여 주고, 이미 결제된 복구 버튼은 유지한다", async () => {
    authState.userId = "user-1";
    mockStudioCredits({ available: 600, remainingToday: 600 });
    const onVerifyAcquisition = vi.fn();
    renderOption({ krwAmount: 4900, nativePurchaseUnavailable: true });

    expect(
      await screen.findByText("현재 결제 정산 전환 준비 중이라 유료 크레딧 결제를 잠시 닫아 두었어요."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /스튜디오 크레딧 .*C로 구매/ })).toBeNull();

    cleanup();
    renderOption({
      krwAmount: 4900,
      nativePurchaseUnavailable: true,
      serverCreditCharged: true,
      onVerifyAcquisition,
    });
    const verifyButton = await screen.findByRole("button", { name: "내 소재 보관 확인" });
    fireEvent.click(verifyButton);
    expect(onVerifyAcquisition).toHaveBeenCalledTimes(1);
  });
});
