// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TeamSubscriptionPanel } from "./TeamSubscriptionPanel";

const {
  getTeamSubscriptionStatus,
  listTeamSubscriptionCharges,
  listTeamSubscriptionTiers,
  assignTeamSubscriptionTier,
  recordTeamSubscriptionLedgerCharge,
  setTeamSubscriptionStatus,
  cancelTeamSubscription,
} = vi.hoisted(() => ({
  getTeamSubscriptionStatus: vi.fn(),
  listTeamSubscriptionCharges: vi.fn(),
  listTeamSubscriptionTiers: vi.fn(),
  assignTeamSubscriptionTier: vi.fn(),
  recordTeamSubscriptionLedgerCharge: vi.fn(),
  setTeamSubscriptionStatus: vi.fn(),
  cancelTeamSubscription: vi.fn(),
}));

vi.mock("@/domains/monetization/membership/membership-api", async (importOriginal) => {
  const original = await importOriginal<
    typeof import("@/domains/monetization/membership/membership-api")
  >();
  return {
    ...original,
    getTeamSubscriptionStatus,
    listTeamSubscriptionCharges,
    listTeamSubscriptionTiers,
    assignTeamSubscriptionTier,
    recordTeamSubscriptionLedgerCharge,
    setTeamSubscriptionStatus,
    cancelTeamSubscription,
  };
});

const TIERS = [
  { id: "personal", name: "개인 구독", monthlyPriceKrw: 9_900, storageGb: 20, seatCap: 1 },
  { id: "team5", name: "팀 5석", monthlyPriceKrw: 29_000, storageGb: 80, seatCap: 5 },
  { id: "team15", name: "팀 15석", monthlyPriceKrw: 79_000, storageGb: 250, seatCap: 15 },
  { id: "studio", name: "제작사", monthlyPriceKrw: 990_000, storageGb: null, seatCap: null },
];

const STATUS = {
  organizationId: "org-1",
  status: "active",
  tierId: "team5",
  tierName: "팀 5석",
  seatCount: 5,
  monthlyAmountKrw: 29_000,
  storageGb: 80,
  seatCap: 5,
  billingMode: "paid",
  failedAttempts: 0,
  nextBillingAt: "2027-01-15T00:00:00.000Z",
  nextRetryAt: null,
  lastChargeAt: "2026-12-15T00:00:00.000Z",
  cancelledAt: null,
  recurringSupported: true,
  disabledReason: null,
};

const CHARGES = [
  {
    orderId: "TS_TEAM_LEDGER_abc",
    orderName: "ToonStudio 팀 요금제 월 이용료(장부)",
    amount: 29_000,
    currency: "KRW",
    status: "DONE",
    paymentKey: null,
    method: "ledger",
    receiptUrl: "",
    failureCode: "",
    approvedAt: "2026-12-15T00:00:00.000Z",
    refundedAt: null,
    createdAt: "2026-12-15T00:00:00.000Z",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  getTeamSubscriptionStatus.mockResolvedValue(STATUS);
  listTeamSubscriptionCharges.mockResolvedValue({ charges: CHARGES });
  listTeamSubscriptionTiers.mockResolvedValue({ tiers: TIERS });
  assignTeamSubscriptionTier.mockImplementation(async (_org: string, input: { tierId: string }) => ({
    ...STATUS,
    tierId: input.tierId,
    tierName: input.tierId === "team15" ? "팀 15석" : STATUS.tierName,
    monthlyAmountKrw: input.tierId === "team15" ? 79_000 : STATUS.monthlyAmountKrw,
  }));
  recordTeamSubscriptionLedgerCharge.mockResolvedValue({ subscription: STATUS, charge: CHARGES[0] });
  setTeamSubscriptionStatus.mockResolvedValue({ ...STATUS, status: "past_due", failedAttempts: 1 });
  cancelTeamSubscription.mockResolvedValue({ ...STATUS, status: "cancelled", cancelledAt: "2026-12-20T00:00:00.000Z" });
});
afterEach(() => { cleanup(); });

describe("TeamSubscriptionPanel", () => {
  it("현재 구독·요금제·청구 장부를 보여준다", async () => {
    render(<TeamSubscriptionPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => expect(screen.getByText("팀 5석 · 월 29,000원 · 저장용량 80GB · 좌석 5개")).toBeTruthy());
    expect(screen.getByText("활성")).toBeTruthy();
    expect(screen.getByText("ToonStudio 팀 요금제 월 이용료(장부)")).toBeTruthy();
    expect(screen.getByText("TS_TEAM_LEDGER_abc")).toBeTruthy();
    expect(getTeamSubscriptionStatus).toHaveBeenCalledWith("org-1");
    expect(listTeamSubscriptionTiers).toHaveBeenCalled();
  });

  it("요금제를 바꾸면 assignTier를 부른다", async () => {
    render(<TeamSubscriptionPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => expect(screen.getByRole("radio", { name: /팀 15석/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("radio", { name: /팀 15석/ }));
    fireEvent.click(screen.getByRole("button", { name: "요금제 적용" }));

    await waitFor(() => expect(assignTeamSubscriptionTier).toHaveBeenCalledWith("org-1", { tierId: "team15" }));
    await waitFor(() => expect(screen.getByText("요금제를 바꿨어요.")).toBeTruthy());
  });

  it("월 이용료 장부 기록 버튼을 누르면 recordLedgerCharge를 부른다", async () => {
    render(<TeamSubscriptionPanel organizationId="org-1" myRole="admin" />);

    await waitFor(() => expect(screen.getByRole("button", { name: "월 이용료 장부 기록" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "월 이용료 장부 기록" }));

    await waitFor(() => expect(recordTeamSubscriptionLedgerCharge).toHaveBeenCalledWith("org-1"));
    await waitFor(() => expect(screen.getByText("월 이용료 장부 기록을 남겼어요.")).toBeTruthy());
  });

  it("무료 모드에서는 장부 기록 버튼이 비활성화된다", async () => {
    getTeamSubscriptionStatus.mockResolvedValue({ ...STATUS, billingMode: "free", recurringSupported: false });
    render(<TeamSubscriptionPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => expect(screen.getByRole("button", { name: "월 이용료 장부 기록" })).toBeTruthy());
    expect(screen.getByRole("button", { name: "월 이용료 장부 기록" })).toHaveProperty("disabled", true);
    expect(screen.getByText(/무료 모드라 월 이용료 장부 기록을 만들 수 없어요/)).toBeTruthy();
  });

  it("해지는 두 번 눌러야 하고 두 번째에 cancel을 부른다", async () => {
    render(<TeamSubscriptionPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => expect(screen.getByRole("button", { name: "구독 해지" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "구독 해지" }));
    expect(cancelTeamSubscription).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /정말 해지할까요/ }));
    await waitFor(() => expect(cancelTeamSubscription).toHaveBeenCalledWith("org-1"));
  });

  it("일반 구성원에게는 요금제 선택·장부 관리 폼이 보이지 않는다", async () => {
    render(<TeamSubscriptionPanel organizationId="org-1" myRole="member" />);

    await waitFor(() => expect(screen.getByText("팀 5석 · 월 29,000원 · 저장용량 80GB · 좌석 5개")).toBeTruthy());
    expect(screen.queryByText("요금제 선택")).toBeNull();
    expect(screen.queryByText("장부 관리")).toBeNull();
    expect(screen.queryByRole("button", { name: "요금제 적용" })).toBeNull();
  });

  it("불러오기에 실패하면 오류 안내가 보인다", async () => {
    getTeamSubscriptionStatus.mockRejectedValue(new Error("서버 오류"));
    render(<TeamSubscriptionPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain("서버 오류");
  });
});
