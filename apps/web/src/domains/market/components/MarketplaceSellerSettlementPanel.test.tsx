// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketplaceSellerSettlementPanel } from "./MarketplaceSellerSettlementPanel";

const {
  fetchMarketplaceSettlementSummary,
  fetchMyMarketplaceSettlements,
  requestMarketplaceSettlement,
  cancelMarketplaceSettlementRequest,
} = vi.hoisted(() => ({
  fetchMarketplaceSettlementSummary: vi.fn(),
  fetchMyMarketplaceSettlements: vi.fn(),
  requestMarketplaceSettlement: vi.fn(),
  cancelMarketplaceSettlementRequest: vi.fn(),
}));

vi.mock("@/platform/marketplace-settlement-client", () => ({
  fetchMarketplaceSettlementSummary,
  fetchMyMarketplaceSettlements,
  fetchMyMarketplaceSettlementSales: vi.fn(),
  requestMarketplaceSettlement,
  cancelMarketplaceSettlementRequest,
  formatSettlementKrw: (amount: number) => `${amount.toLocaleString("ko-KR")}원`,
  settlementStatusTone: () => "",
}));

const SUMMARY = {
  sellerId: "seller-1",
  currency: "KRW",
  totalsByStatus: [
    { status: "pending", statusLabel: "대기", count: 1, netAmountKrw: 11_920 },
    { status: "requested", statusLabel: "정산 요청됨", count: 0, netAmountKrw: 0 },
    { status: "approved", statusLabel: "승인됨", count: 0, netAmountKrw: 0 },
    { status: "paid", statusLabel: "지급 완료", count: 1, netAmountKrw: 4_000 },
    { status: "on_hold", statusLabel: "보류", count: 0, netAmountKrw: 0 },
  ],
  awaitingSettlement: [
    {
      period: "2026-09",
      orderCount: 1,
      grossAmountKrw: 8_000,
      platformFeeKrw: 1_600,
      netAmountKrw: 6_400,
    },
  ],
  currentMonth: {
    period: "2026-12",
    orderCount: 1,
    grossAmountKrw: 3_000,
    platformFeeKrw: 600,
    netAmountKrw: 2_400,
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
};

const SETTLEMENTS = [
  {
    id: "settlement-1",
    sellerId: "seller-1",
    period: "2026-11",
    status: "pending",
    statusLabel: "대기",
    inProgress: false,
    grossAmountKrw: 14_900,
    platformFeeKrw: 2_980,
    netAmountKrw: 11_920,
    orderCount: 2,
    feeRateNumerator: 20,
    feeRateDenominator: 100,
    currency: "KRW",
    requestedAt: null,
    approvedAt: null,
    paidAt: null,
    heldAt: null,
    holdReason: "",
    payoutReference: "",
    adminNote: "",
    reviewedBy: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "settlement-2",
    sellerId: "seller-1",
    period: "2026-10",
    status: "paid",
    statusLabel: "지급 완료",
    inProgress: false,
    grossAmountKrw: 5_000,
    platformFeeKrw: 1_000,
    netAmountKrw: 4_000,
    orderCount: 1,
    feeRateNumerator: 20,
    feeRateDenominator: 100,
    currency: "KRW",
    requestedAt: "2026-11-05T00:00:00.000Z",
    approvedAt: "2026-11-06T00:00:00.000Z",
    paidAt: "2026-11-10T00:00:00.000Z",
    heldAt: null,
    holdReason: "",
    payoutReference: "bank-2026-11-001",
    adminNote: "",
    reviewedBy: "admin-1",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-10T00:00:00.000Z",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  fetchMarketplaceSettlementSummary.mockResolvedValue(SUMMARY);
  fetchMyMarketplaceSettlements.mockResolvedValue({ items: SETTLEMENTS });
  requestMarketplaceSettlement.mockResolvedValue({
    settlement: { ...SETTLEMENTS[0], status: "requested", statusLabel: "정산 요청됨" },
  });
  cancelMarketplaceSettlementRequest.mockResolvedValue({
    settlement: { ...SETTLEMENTS[0], status: "pending", statusLabel: "대기" },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MarketplaceSellerSettlementPanel", () => {
  it("정산 요약과 월별 내역을 보여준다", async () => {
    render(<MarketplaceSellerSettlementPanel />);

    await waitFor(() => {
      expect(screen.getByText("11,920원")).toBeTruthy();
    });
    expect(screen.getAllByText("지급 완료")).toHaveLength(2);
    expect(screen.getByText("2026-09 · 6,400원")).toBeTruthy();
    expect(screen.getByText("2026-11 · 11,920원")).toBeTruthy();
    expect(screen.getByText("지급 참조: bank-2026-11-001")).toBeTruthy();
    expect(
      screen.getByText(/사업자 등록 전이라 실제 송금은 하지 않고 장부로만 정산/),
    ).toBeTruthy();
  });

  it("대기 중인 정산은 요청 버튼을 보여주고 요청하면 서버에 요청한다", async () => {
    render(<MarketplaceSellerSettlementPanel />);

    await waitFor(() => {
      expect(screen.getByText("2026-11 · 11,920원")).toBeTruthy();
    });
    const buttons = screen.getAllByRole("button", { name: "정산 요청" });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.className).toContain("min-h-11");
    expect(screen.getByRole("button", { name: "새로고침" }).className).toContain("min-h-11");

    fireEvent.click(buttons[0]!);
    await waitFor(() => {
      expect(requestMarketplaceSettlement).toHaveBeenCalledWith("settlement-1");
    });
    await waitFor(() => {
      expect(screen.getByText(/정산을 요청했어요/)).toBeTruthy();
    });
  });

  it("정산 요청 상태의 요청 취소 버튼도 44px 터치 영역(min-h-11)을 충족한다", async () => {
    fetchMyMarketplaceSettlements.mockResolvedValue({
      items: [{ ...SETTLEMENTS[0], status: "requested", statusLabel: "정산 요청됨" }],
    });
    render(<MarketplaceSellerSettlementPanel />);

    const cancelButton = await screen.findByRole("button", { name: "요청 취소" });
    expect(cancelButton.className).toContain("min-h-11");
  });

  it("정산 내역이 없으면 빈 상태를 보여준다", async () => {
    fetchMyMarketplaceSettlements.mockResolvedValue({ items: [] });
    fetchMarketplaceSettlementSummary.mockResolvedValue({
      ...SUMMARY,
      totalsByStatus: SUMMARY.totalsByStatus.map((row) => ({
        ...row,
        count: 0,
        netAmountKrw: 0,
      })),
      awaitingSettlement: [],
      currentMonth: {
        period: "2026-12",
        orderCount: 0,
        grossAmountKrw: 0,
        platformFeeKrw: 0,
        netAmountKrw: 0,
      },
    });

    render(<MarketplaceSellerSettlementPanel />);

    await waitFor(() => {
      expect(screen.getByText(/아직 생성된 월 정산이 없어요/)).toBeTruthy();
    });
  });

  it("enabled가 false면 아무것도 불러오지 않고 그리지 않는다", async () => {
    const { container } = render(<MarketplaceSellerSettlementPanel enabled={false} />);

    expect(container.firstChild).toBeNull();
    expect(fetchMarketplaceSettlementSummary).not.toHaveBeenCalled();
    expect(fetchMyMarketplaceSettlements).not.toHaveBeenCalled();
  });
});
