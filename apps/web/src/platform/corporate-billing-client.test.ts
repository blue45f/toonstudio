import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createCorporatePayment,
  fetchCorporateBillingReport,
  fetchCorporatePayments,
  fetchCorporateTaxInvoices,
  issueCorporateTaxInvoice,
} from "@/platform/corporate-billing-client";

const get = vi.fn();
const post = vi.fn();

vi.mock("@/platform/api", () => ({
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
  },
}));

// 서버 컨트롤러(corporate-billing.controller.ts) 라우트와 클라이언트 경로가
// 어긋나면 화면이 전부 404가 된다. 경로 계약을 여기서 고정한다.
describe("corporate-billing-client 경로 계약", () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue({});
    post.mockReset().mockResolvedValue({});
  });

  it("리포트는 corporate-billing/report 경로를 쓴다", async () => {
    await fetchCorporateBillingReport("org 1", "2027-01");
    expect(get).toHaveBeenCalledWith(
      "/organizations/org%201/corporate-billing/report?period=2027-01",
    );
  });

  it("세금계산서는 조직 바로 아래 tax-invoices 경로를 쓴다", async () => {
    await fetchCorporateTaxInvoices("org-1", { status: "issued" });
    expect(get).toHaveBeenCalledWith(
      "/organizations/org-1/tax-invoices?status=issued",
    );
    await issueCorporateTaxInvoice("org-1", {
      sourceType: "corporate_payment",
      sourceId: "pay-1",
      businessNumber: "123-45-67890",
      companyName: "테스트",
      representativeName: "대표",
      address: "서울",
    });
    expect(post).toHaveBeenCalledWith(
      "/organizations/org-1/tax-invoices",
      { sourceType: "corporate_payment", sourceId: "pay-1", businessNumber: "123-45-67890", companyName: "테스트", representativeName: "대표", address: "서울" },
    );
  });

  it("법인 결제는 조직 바로 아래 corporate-payments 경로를 쓴다", async () => {
    await fetchCorporatePayments("org-1", { period: "2027-01" });
    expect(get).toHaveBeenCalledWith(
      "/organizations/org-1/corporate-payments?period=2027-01",
    );
    await createCorporatePayment("org-1", {
      method: "bank_transfer",
      amountKrw: 29000,
      period: "2027-01",
    });
    expect(post).toHaveBeenCalledWith(
      "/organizations/org-1/corporate-payments",
      expect.objectContaining({ amountKrw: 29000 }),
    );
  });
});
