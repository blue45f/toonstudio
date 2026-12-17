// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CorporateBillingPanel } from "./CorporateBillingPanel";

const {
  fetchCorporateBillingReport,
  fetchCorporateTaxInvoices,
  fetchCorporatePayments,
  issueCorporateTaxInvoice,
  createCorporatePayment,
} = vi.hoisted(() => ({
  fetchCorporateBillingReport: vi.fn(),
  fetchCorporateTaxInvoices: vi.fn(),
  fetchCorporatePayments: vi.fn(),
  issueCorporateTaxInvoice: vi.fn(),
  createCorporatePayment: vi.fn(),
}));

vi.mock("@/platform/corporate-billing-client", () => ({
  fetchCorporateBillingReport,
  fetchCorporateTaxInvoices,
  fetchCorporatePayments,
  issueCorporateTaxInvoice,
  createCorporatePayment,
  formatCorporateBillingKrw: (amount: number) => `${amount.toLocaleString("ko-KR")}원`,
  corporatePaymentStatusTone: () => "",
  corporateTaxInvoiceStatusTone: () => "",
}));

const REPORT = {
  organizationId: "org-1",
  period: "2026-11",
  currency: "KRW",
  teamCharges: {
    count: 1,
    totalAmountKrw: 29_000,
    items: [
      {
        orderId: "TS_TEAM_LEDGER_abc",
        orderName: "ToonStudio 팀 요금제 월 이용료(장부)",
        amountKrw: 29_000,
        method: "ledger",
        approvedAt: "2026-11-15T00:00:00.000Z",
      },
    ],
  },
  corporatePayments: {
    count: 2,
    confirmedAmountKrw: 110_000,
    pendingAmountKrw: 79_000,
  },
  taxInvoices: { count: 1, totalAmountKrw: 110_000 },
  postpaidOutstanding: { count: 1, amountKrw: 79_000, overdueAmountKrw: 79_000 },
  generatedAt: "2026-12-02T00:00:00.000Z",
};

const INVOICES = [
  {
    id: "invoice-1",
    organizationId: "org-1",
    documentNumber: "TS-TAX-202611-abcdef01",
    status: "issued",
    statusLabel: "발행됨",
    sourceType: "corporate_payment",
    sourceId: "payment-1",
    period: "2026-11",
    supplyAmountKrw: 100_000,
    vatAmountKrw: 10_000,
    totalAmountKrw: 110_000,
    currency: "KRW",
    companyName: "테스트 스튜디오",
    businessNumberMasked: "123-45-*****",
    representativeName: "홍길동",
    address: "서울특별시 테스트구 테스트로 1",
    businessType: "",
    businessCategory: "",
    memo: "",
    issuedBy: "owner-1",
    issuedAt: "2026-12-01T00:00:00.000Z",
    cancelledAt: null,
    cancelReason: "",
    reviewedBy: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
];

const PAYMENTS = [
  {
    id: "payment-1",
    organizationId: "org-1",
    method: "bank_transfer",
    methodLabel: "계좌이체",
    status: "confirmed",
    statusLabel: "확인됨",
    isOverdue: false,
    amountKrw: 110_000,
    currency: "KRW",
    period: "2026-11",
    dueAt: null,
    reference: "홍길동",
    bankName: "테스트은행",
    accountHolder: "테스트 스튜디오",
    accountLast4: "1234",
    adminNote: "",
    createdBy: "owner-1",
    reviewedBy: "sysadmin-1",
    confirmedAt: "2026-11-20T00:00:00.000Z",
    createdAt: "2026-11-20T00:00:00.000Z",
    updatedAt: "2026-11-20T00:00:00.000Z",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  fetchCorporateBillingReport.mockResolvedValue(REPORT);
  fetchCorporateTaxInvoices.mockResolvedValue({ items: INVOICES });
  fetchCorporatePayments.mockResolvedValue({ items: PAYMENTS });
  issueCorporateTaxInvoice.mockResolvedValue({ invoice: INVOICES[0] });
  createCorporatePayment.mockResolvedValue({ payment: PAYMENTS[0] });
});

afterEach(() => {
  cleanup();
});

describe("CorporateBillingPanel", () => {
  it("월별 보고서와 세금계산서·법인 결제 목록을 보여준다", async () => {
    render(<CorporateBillingPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => {
      expect(screen.getByText("TS-TAX-202611-abcdef01")).not.toBeNull();
    });
    expect(screen.getAllByText(/29,000원/).length).toBeGreaterThan(0);
    expect(screen.getByText(/테스트 스튜디오 · 123-45-\*\*\*\*\*/)).not.toBeNull();
    expect(fetchCorporateBillingReport).toHaveBeenCalledWith("org-1", expect.any(String));
    expect(fetchCorporatePayments).toHaveBeenCalledWith("org-1", { period: expect.any(String) });
  });

  it("소유자는 세금계산서를 발행할 수 있다", async () => {
    render(<CorporateBillingPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => {
      expect(screen.getByText("TS-TAX-202611-abcdef01")).not.toBeNull();
    });

    fireEvent.change(screen.getByPlaceholderText("TS_TEAM_LEDGER_…"), {
      target: { value: "TS_TEAM_LEDGER_abc" },
    });
    fireEvent.change(screen.getByPlaceholderText("123-45-67891"), {
      target: { value: "123-45-67891" },
    });
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs.find((input) => input.closest("label")?.textContent?.includes("상호"))!, {
      target: { value: "테스트 스튜디오" },
    });
    fireEvent.change(inputs.find((input) => input.closest("label")?.textContent?.includes("대표자명"))!, {
      target: { value: "홍길동" },
    });
    fireEvent.change(inputs.find((input) => input.closest("label")?.textContent?.includes("주소"))!, {
      target: { value: "서울특별시 테스트구 테스트로 1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "세금계산서 발행" }));

    await waitFor(() => {
      expect(issueCorporateTaxInvoice).toHaveBeenCalledWith("org-1", expect.objectContaining({
        sourceType: "team_subscription_charge",
        sourceId: "TS_TEAM_LEDGER_abc",
        companyName: "테스트 스튜디오",
        businessNumber: "123-45-67891",
      }));
    });
  });

  it("일반 구성원에게는 발행·기록 폼을 보여주지 않는다", async () => {
    render(<CorporateBillingPanel organizationId="org-1" myRole="member" />);

    await waitFor(() => {
      expect(screen.getByText("TS-TAX-202611-abcdef01")).not.toBeNull();
    });
    expect(screen.queryByRole("button", { name: "세금계산서 발행" })).toBeNull();
    expect(screen.queryByRole("button", { name: "법인 결제 기록" })).toBeNull();
  });

  it("계좌이체 기록 폼은 은행 정보를 함께 받는다", async () => {
    render(<CorporateBillingPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => {
      expect(screen.getByText("TS-TAX-202611-abcdef01")).not.toBeNull();
    });

    const amountInput = screen.getByLabelText(/금액 \(원\)/);
    fireEvent.change(amountInput, { target: { value: "29000" } });
    const paymentInputs = screen.getAllByRole("textbox");
    fireEvent.change(paymentInputs.find((input) => input.closest("label")?.textContent?.includes("은행명"))!, {
      target: { value: "테스트은행" },
    });
    fireEvent.change(paymentInputs.find((input) => input.closest("label")?.textContent?.includes("예금주"))!, {
      target: { value: "테스트 스튜디오" },
    });
    fireEvent.change(paymentInputs.find((input) => input.closest("label")?.textContent?.includes("계좌 뒤 4자리"))!, {
      target: { value: "1234" },
    });
    fireEvent.click(screen.getByRole("button", { name: "법인 결제 기록" }));

    await waitFor(() => {
      expect(createCorporatePayment).toHaveBeenCalledWith("org-1", expect.objectContaining({
        method: "bank_transfer",
        amountKrw: 29_000,
      }));
    });
  });

  it("안전 정수 범위를 넘는 결제 금액은 기록하지 않는다", async () => {
    render(<CorporateBillingPanel organizationId="org-1" myRole="owner" />);
    await waitFor(() => {
      expect(screen.getByText("TS-TAX-202611-abcdef01")).not.toBeNull();
    });
    fireEvent.change(screen.getByLabelText(/금액 \(원\)/), {
      target: { value: "99999999999999999999" },
    });
    const paymentInputs = screen.getAllByRole("textbox");
    for (const [label, value] of [["은행명", "테스트은행"], ["예금주", "테스트 스튜디오"], ["계좌 뒤 4자리", "1234"]] as const) {
      fireEvent.change(paymentInputs.find((input) => input.closest("label")?.textContent?.includes(label))!, {
        target: { value },
      });
    }
    fireEvent.click(screen.getByRole("button", { name: "법인 결제 기록" }));
    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(createCorporatePayment).not.toHaveBeenCalled();
  });

  it("불러오기에 실패하면 오류를 보여준다", async () => {
    fetchCorporateBillingReport.mockRejectedValue(new Error("서버 오류"));
    render(<CorporateBillingPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).not.toBeNull();
    });
  });
});
