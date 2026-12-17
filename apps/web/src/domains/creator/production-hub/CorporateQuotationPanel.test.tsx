// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CorporateQuotationPanel } from "./CorporateQuotationPanel";

const {
  fetchCorporateQuotations,
  createCorporateQuotation,
  issueCorporateQuotation,
  acceptCorporateQuotation,
} = vi.hoisted(() => ({
  fetchCorporateQuotations: vi.fn(),
  createCorporateQuotation: vi.fn(),
  updateCorporateQuotation: vi.fn(),
  issueCorporateQuotation: vi.fn(),
  acceptCorporateQuotation: vi.fn(),
  cancelCorporateQuotation: vi.fn(),
  convertCorporateQuotation: vi.fn(),
}));

vi.mock("@/platform/corporate-quotation-client", () => ({
  fetchCorporateQuotations,
  createCorporateQuotation,
  updateCorporateQuotation: vi.fn(),
  issueCorporateQuotation,
  acceptCorporateQuotation,
  cancelCorporateQuotation: vi.fn(),
  convertCorporateQuotation: vi.fn(),
  formatCorporateQuotationKrw: (amount: number) => `${amount.toLocaleString("ko-KR")}원`,
  corporateQuotationStatusTone: () => "",
}));

const DRAFT_QUOTATION = {
  id: "quotation-1",
  organizationId: "org-1",
  documentNumber: "TS-QUO-202612-abcdef01",
  status: "draft",
  effectiveStatus: "draft",
  statusLabel: "초안",
  isExpired: false,
  totalAmountKrw: 348_000,
  supplyAmountKrw: 316_363,
  vatAmountKrw: 31_637,
  currency: "KRW",
  companyName: "테스트 스튜디오",
  businessNumberMasked: "123-45-*****",
  representativeName: "홍길동",
  address: "서울특별시 테스트구 테스트로 1",
  businessType: "",
  businessCategory: "",
  memo: "",
  validUntil: "2027-01-01T00:00:00.000Z",
  issuedBy: null,
  issuedAt: null,
  acceptedBy: null,
  acceptedAt: null,
  convertedToType: null,
  convertedToTypeLabel: null,
  convertedToId: null,
  convertedBy: null,
  convertedAt: null,
  cancelledAt: null,
  cancelReason: "",
  reviewedBy: null,
  items: [
    {
      id: "item-1",
      kind: "team_subscription",
      kindLabel: "팀 요금제",
      description: "팀 5석 12개월",
      quantity: 12,
      unitPriceKrw: 29_000,
      amountKrw: 348_000,
      sortOrder: 0,
    },
  ],
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

const ISSUED_QUOTATION = {
  ...DRAFT_QUOTATION,
  id: "quotation-2",
  documentNumber: "TS-QUO-202612-abcdef02",
  status: "issued",
  effectiveStatus: "issued",
  statusLabel: "발행됨",
  issuedBy: "owner-1",
  issuedAt: "2026-12-02T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchCorporateQuotations.mockResolvedValue({ items: [DRAFT_QUOTATION] });
  createCorporateQuotation.mockResolvedValue({ quotation: DRAFT_QUOTATION });
  issueCorporateQuotation.mockResolvedValue({ quotation: ISSUED_QUOTATION });
  acceptCorporateQuotation.mockResolvedValue({
    quotation: { ...ISSUED_QUOTATION, status: "accepted", effectiveStatus: "accepted", statusLabel: "수락됨" },
  });
});

afterEach(() => {
  cleanup();
});

describe("CorporateQuotationPanel", () => {
  it("견적서 목록과 품목·금액을 보여준다", async () => {
    render(<CorporateQuotationPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => {
      expect(screen.getByText("TS-QUO-202612-abcdef01")).not.toBeNull();
    });
    expect(screen.getByText(/테스트 스튜디오 · 123-45-\*\*\*\*\*/)).not.toBeNull();
    expect(screen.getByText("팀 5석 12개월")).not.toBeNull();
    expect(screen.getAllByText(/348,000원/).length).toBeGreaterThan(0);
    expect(fetchCorporateQuotations).toHaveBeenCalledWith("org-1", undefined);
  });

  it("소유자는 견적서 초안을 만들 수 있다", async () => {
    render(<CorporateQuotationPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => {
      expect(screen.getByText("TS-QUO-202612-abcdef01")).not.toBeNull();
    });

    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs.find((input) => input.closest("label")?.textContent?.includes("상호"))!, {
      target: { value: "테스트 스튜디오" },
    });
    fireEvent.change(screen.getByPlaceholderText("123-45-67891"), {
      target: { value: "123-45-67891" },
    });
    fireEvent.change(inputs.find((input) => input.closest("label")?.textContent?.includes("대표자명"))!, {
      target: { value: "홍길동" },
    });
    fireEvent.change(inputs.find((input) => input.closest("label")?.textContent?.includes("주소"))!, {
      target: { value: "서울특별시 테스트구 테스트로 1" },
    });
    fireEvent.change(screen.getByPlaceholderText("팀 5석 12개월"), {
      target: { value: "팀 5석 12개월" },
    });
    const numbers = screen.getAllByRole("spinbutton");
    fireEvent.change(numbers.find((input) => input.closest("label")?.textContent?.includes("수량"))!, {
      target: { value: "12" },
    });
    fireEvent.change(numbers.find((input) => input.closest("label")?.textContent?.includes("단가"))!, {
      target: { value: "29000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "견적서 초안 만들기" }));

    await waitFor(() => {
      expect(createCorporateQuotation).toHaveBeenCalledWith("org-1", expect.objectContaining({
        companyName: "테스트 스튜디오",
        businessNumber: "123-45-67891",
        items: expect.arrayContaining([
          expect.objectContaining({
            kind: "team_subscription",
            description: "팀 5석 12개월",
            quantity: 12,
            unitPriceKrw: 29_000,
          }),
        ]),
      }));
    });
  });

  it("안전 정수 범위를 넘는 단가는 견적서로 저장하지 않는다", async () => {
    render(<CorporateQuotationPanel organizationId="org-1" myRole="owner" />);
    await waitFor(() => {
      expect(screen.getByText("TS-QUO-202612-abcdef01")).not.toBeNull();
    });
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs.find((input) => input.closest("label")?.textContent?.includes("상호"))!, {
      target: { value: "테스트 스튜디오" },
    });
    fireEvent.change(screen.getByPlaceholderText("123-45-67891"), {
      target: { value: "123-45-67891" },
    });
    fireEvent.change(inputs.find((input) => input.closest("label")?.textContent?.includes("대표자명"))!, {
      target: { value: "홍길동" },
    });
    fireEvent.change(inputs.find((input) => input.closest("label")?.textContent?.includes("주소"))!, {
      target: { value: "서울특별시 테스트구 테스트로 1" },
    });
    fireEvent.change(screen.getByPlaceholderText("팀 5석 12개월"), {
      target: { value: "팀 5석 12개월" },
    });
    const numbers = screen.getAllByRole("spinbutton");
    fireEvent.change(numbers.find((input) => input.closest("label")?.textContent?.includes("단가"))!, {
      target: { value: "99999999999999999999" },
    });
    fireEvent.click(screen.getByRole("button", { name: "견적서 초안 만들기" }));
    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(createCorporateQuotation).not.toHaveBeenCalled();
  });

  it("일반 구성원에게는 초안 폼과 발행·수락 버튼을 보여주지 않는다", async () => {
    render(<CorporateQuotationPanel organizationId="org-1" myRole="member" />);

    await waitFor(() => {
      expect(screen.getByText("TS-QUO-202612-abcdef01")).not.toBeNull();
    });
    expect(screen.queryByRole("button", { name: "견적서 초안 만들기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "발행" })).toBeNull();
  });

  it("발행된 견적서는 수락할 수 있다", async () => {
    fetchCorporateQuotations.mockResolvedValue({ items: [ISSUED_QUOTATION] });
    render(<CorporateQuotationPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => {
      expect(screen.getByText("TS-QUO-202612-abcdef02")).not.toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "수락" }));

    await waitFor(() => {
      expect(acceptCorporateQuotation).toHaveBeenCalledWith("org-1", "quotation-2");
    });
  });

  it("불러오기에 실패하면 오류를 보여준다", async () => {
    fetchCorporateQuotations.mockRejectedValue(new Error("서버 오류"));
    render(<CorporateQuotationPanel organizationId="org-1" myRole="owner" />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).not.toBeNull();
    });
  });
});
