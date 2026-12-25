import { describe, expect, it } from "vitest";

import {
  CommerceOrderPublicEntrySchema,
  CommerceOrderReceiptSchema,
} from "./commerce";

describe("@toonstudio/contracts/commerce", () => {
  it("parses public order entries with optional credit and cancelable fields", () => {
    const parsed = CommerceOrderPublicEntrySchema.parse({
      orderId: "res-001",
      productType: "market-resource",
      productId: "00000000-0000-4000-8000-000000000001/ink-pack",
      resourceId: "00000000-0000-4000-8000-000000000099",
      productName: "잉크 펜 팩",
      amount: 1500,
      balanceAmount: 1500,
      currency: "KRW",
      provider: "studio_credit",
      providerMode: "live",
      status: "DONE",
      method: "studio_credit",
      receiptUrl: "",
      approvedAt: "2026-12-26T00:00:00.000Z",
      canceledAt: null,
      creditAmount: 150,
      refundedCredits: 0,
      cancelable: true,
    });
    expect(parsed.creditAmount).toBe(150);
    expect(parsed.cancelable).toBe(true);
  });

  it("parses electronic order receipts for credit and external payment orders", () => {
    const receipt = CommerceOrderReceiptSchema.parse({
      orderId: "res-001",
      orderName: "잉크 펜 팩",
      productType: "market-resource",
      productId: "00000000-0000-4000-8000-000000000001/ink-pack",
      resourceId: "00000000-0000-4000-8000-000000000099",
      resourceTitle: "잉크 펜 팩",
      provider: "studio_credit",
      providerMode: "live",
      status: "CANCELED",
      method: "studio_credit",
      currency: "KRW",
      totalAmount: 1500,
      balanceAmount: 0,
      creditAmount: 150,
      refundedCredits: 150,
      approvedAt: "2026-12-26T00:00:00.000Z",
      canceledAt: "2026-12-26T00:05:00.000Z",
      cancelReason: "관리자 환불",
      issuedAt: "2026-12-26T00:06:00.000Z",
    });
    expect(receipt.status).toBe("CANCELED");
    expect(receipt.refundedCredits).toBe(150);
  });
});
