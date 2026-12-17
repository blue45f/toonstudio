import { describe, expect, it } from "vitest";

import {
  buildAssetMarketSettlementPlan,
  evaluateAssetMarketReadiness,
  reviewAssetMarketListing,
} from "./asset-market-plan";

describe("소재 마켓 골격", () => {
  it("과금 미정·사업자등록 전에는 열 수 없다고 표시한다", () => {
    const readiness = evaluateAssetMarketReadiness({
      pricingModel: "undecided",
      listingReviewDone: false,
      businessRegistered: false,
      paymentActivated: false,
    });
    expect(readiness.status).toBe("not-ready");
    expect(readiness.blockersKo).toContain("사업자등록");
    expect(readiness.requiresApproval).toBe(true);
  });

  it("준비 항목이 갖춰져도 실행이 아니라 승인 대기 상태다", () => {
    const readiness = evaluateAssetMarketReadiness({
      pricingModel: "per-item",
      listingReviewDone: true,
      businessRegistered: true,
      paymentActivated: true,
    });
    expect(readiness.status).toBe("ready-for-approval");
    expect(readiness.summaryKo).toContain("승인 뒤");
  });

  it("배분율이 없으면 정산 금액을 지어내지 않는다", () => {
    expect(buildAssetMarketSettlementPlan({ saleAmountKrw: 10000 }).sellerAmountKrw).toBeNull();
    expect(
      buildAssetMarketSettlementPlan({ saleAmountKrw: 10000, sellerSharePercent: 70 })
        .sellerAmountKrw,
    ).toBe(7000);
  });

  it("권리 근거가 없는 등록은 검수 미완료로 남는다", () => {
    const items = reviewAssetMarketListing({
      titleKo: "배경 팩", categoryKo: "배경", licenseTermsKo: "상업 사용 가능",
      hasRightsEvidence: false, hasPreview: true,
    });
    expect(items.find((item) => item.id === "rights")?.done).toBe(false);
  });
});
