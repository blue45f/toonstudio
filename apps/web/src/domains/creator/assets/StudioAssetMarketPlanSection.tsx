import { useState } from "react";

import {
  ASSET_MARKET_PRICING_OPTIONS,
  buildAssetMarketSettlementPlan,
  evaluateAssetMarketReadiness,
  type AssetMarketPricingModel,
} from "./asset-market-plan";

/** 소재 마켓 준비 상태. 과금 확정과 사업자등록·결제 전에는 판매를 열지 않는다. */
export function StudioAssetMarketPlanSection() {
  const [pricingModel, setPricingModel] = useState<AssetMarketPricingModel>("undecided");
  const readiness = evaluateAssetMarketReadiness({
    pricingModel,
    listingReviewDone: false,
    businessRegistered: false,
    paymentActivated: false,
  });
  const settlement = buildAssetMarketSettlementPlan({ saleAmountKrw: 0 });
  const option = ASSET_MARKET_PRICING_OPTIONS.find((entry) => entry.id === pricingModel);
  return (
    <section aria-label="소재 마켓 준비" className="mt-3 rounded-xl border border-line bg-card/40 p-3">
      <h3 className="text-sm font-bold text-fg">소재 마켓 준비</h3>
      <div role="group" aria-label="과금 방식" className="mt-2 flex flex-wrap gap-1.5">
        {ASSET_MARKET_PRICING_OPTIONS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={pricingModel === entry.id}
            onClick={() => setPricingModel(entry.id)}
            className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              pricingModel === entry.id
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2"
            }`}
          >
            {entry.labelKo}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-fg-3 break-keep">
        {option?.noteKo} {readiness.summaryKo}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-fg-3 break-keep">
        {settlement.summaryKo} {settlement.payoutCycleKo}이에요.
      </p>
    </section>
  );
}
