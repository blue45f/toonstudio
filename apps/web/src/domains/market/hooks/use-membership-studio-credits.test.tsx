// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMembershipStudioCredits } from "./use-membership-studio-credits";
import { syncMembershipWalletOverview } from "../models/market-credit-payment";

const walletMocks = vi.hoisted(() => ({
  getMembershipOverview: vi.fn(),
  getMembershipBillingMode: vi.fn(),
}));

vi.mock("@/platform/membership-wallet-client", () => ({
  getMembershipOverview: walletMocks.getMembershipOverview,
  getMembershipBillingMode: walletMocks.getMembershipBillingMode,
}));

function makeOverview(available: number, remainingToday = 1000, dailyLimit = 1000) {
  return {
    wallet: {
      points: { available: 0, reserved: 0, lifetimeGranted: 0, lifetimeSpent: 0, bySource: {} },
      studioCredits: { available, reserved: 0, lifetimeGranted: available, lifetimeSpent: 0, bySource: {} },
    },
    creditCycle: {
      monthlyIncluded: 1000,
      dailyLimit,
      spentToday: dailyLimit - remainingToday,
      remainingToday,
      monthlyResetsAt: "2026-12-01T00:00:00.000Z",
      dailyResetsAt: "2026-11-02T00:00:00.000Z",
    },
  };
}

function makeBillingMode(paidOperationsEnabled = true, krwPerCredit = 10) {
  return {
    paidOperationsEnabled,
    mode: paidOperationsEnabled ? "paid-credit-active" : "free-activity-beta",
    subscriptionsEnabled: paidOperationsEnabled,
    creditPurchasesEnabled: paidOperationsEnabled,
    krwPerCredit,
  };
}

describe("useMembershipStudioCredits", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    walletMocks.getMembershipOverview.mockResolvedValue(makeOverview(600, 400, 1000));
    walletMocks.getMembershipBillingMode.mockResolvedValue(makeBillingMode(true, 10));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("게스트(null)에게는 API를 호출하지 않는다", () => {
    const { result } = renderHook(() => useMembershipStudioCredits(null));
    expect(result.current.loading).toBe(false);
    expect(result.current.available).toBeNull();
    expect(walletMocks.getMembershipOverview).not.toHaveBeenCalled();
    expect(walletMocks.getMembershipBillingMode).not.toHaveBeenCalled();
  });

  it("로그인 계정의 서버 스튜디오 크레딧·일일 한도·유료 모드를 읽고 sync 알림 시 즉시 갱신한다", async () => {
    const { result } = renderHook(() => useMembershipStudioCredits("user-1"));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.available).toBe(600);
    expect(result.current.remainingToday).toBe(400);
    expect(result.current.dailyLimit).toBe(1000);
    expect(result.current.paidOperationsEnabled).toBe(true);
    expect(result.current.krwPerCredit).toBe(10);

    walletMocks.getMembershipOverview.mockResolvedValueOnce(makeOverview(550, 350, 1000));
    await act(async () => {
      syncMembershipWalletOverview();
    });

    await waitFor(() => expect(result.current.available).toBe(550));
    expect(result.current.remainingToday).toBe(350);
  });

  it("네트워크 오류와 비활성 유료 운영 모드를 안전하게 처리한다", async () => {
    walletMocks.getMembershipOverview.mockRejectedValueOnce(new Error("offline"));
    walletMocks.getMembershipBillingMode.mockResolvedValueOnce(makeBillingMode(true, 10));

    const { result } = renderHook(() => useMembershipStudioCredits("user-err"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe(true);
    expect(result.current.available).toBeNull();

    walletMocks.getMembershipOverview.mockResolvedValueOnce(makeOverview(100, 100, 100));
    walletMocks.getMembershipBillingMode.mockResolvedValueOnce(makeBillingMode(false, 10));
    await act(async () => {
      result.current.refresh();
    });
    await waitFor(() => expect(result.current.paidOperationsEnabled).toBe(false));
    expect(result.current.error).toBe(false);
  });
});
