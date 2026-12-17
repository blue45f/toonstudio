/**
 * 소재 마켓 골격. 구독과 건별 중 과금 방식이 아직 정해지지 않았고,
 * 사업자등록과 결제가 열리기 전에는 판매·정산을 실행할 수 없다.
 * 여기서는 등록 검수와 정산의 자리만 세우고, 확정되지 않은 비율이나
 * 주기는 숫자로 지어내지 않는다.
 */

export type AssetMarketPricingModel = "undecided" | "subscription" | "per-item";

export const ASSET_MARKET_PRICING_OPTIONS: readonly {
  readonly id: AssetMarketPricingModel;
  readonly labelKo: string;
  readonly noteKo: string;
}[] = [
  {
    id: "undecided", labelKo: "아직 미정",
    noteKo: "구독과 건별 중 하나로 확정하기 전에는 판매를 열지 않아요.",
  },
  {
    id: "subscription", labelKo: "구독 포함",
    noteKo: "구독 범위 안에서 쓰는 방식이에요. 판매자 배분 기준이 따로 필요해요.",
  },
  {
    id: "per-item", labelKo: "건별 구매",
    noteKo: "소재마다 가격을 매기는 방식이에요. 환불 기준이 따로 필요해요.",
  },
];

export interface AssetMarketListingDraft {
  readonly titleKo: string;
  readonly categoryKo: string;
  /** 상업 사용·재배포 범위를 적은 라이선스 문구. 비어 있으면 검수 불가. */
  readonly licenseTermsKo: string;
  /** 권리 근거(원작자 확인, 라이선스 문서 등)가 붙어 있는지. */
  readonly hasRightsEvidence: boolean;
  readonly hasPreview: boolean;
}

export interface AssetMarketReviewItem {
  readonly id: string;
  readonly labelKo: string;
  readonly done: boolean;
}

export function reviewAssetMarketListing(
  draft: AssetMarketListingDraft,
): readonly AssetMarketReviewItem[] {
  return [
    { id: "title", labelKo: "소재 이름", done: draft.titleKo.trim().length > 0 },
    { id: "category", labelKo: "분류", done: draft.categoryKo.trim().length > 0 },
    { id: "license", labelKo: "라이선스 범위 문구", done: draft.licenseTermsKo.trim().length > 0 },
    { id: "rights", labelKo: "권리 근거 첨부", done: draft.hasRightsEvidence },
    { id: "preview", labelKo: "미리보기 이미지", done: draft.hasPreview },
  ];
}

export interface AssetMarketSettlementPlan {
  /** 판매자 배분율이 확정됐을 때만 계산한다. 없으면 null. */
  readonly sellerAmountKrw: number | null;
  readonly payoutCycleKo: string;
  readonly summaryKo: string;
}

export function buildAssetMarketSettlementPlan(input: {
  readonly saleAmountKrw: number;
  readonly sellerSharePercent?: number | null;
}): AssetMarketSettlementPlan {
  const share = input.sellerSharePercent != null
    && Number.isFinite(input.sellerSharePercent)
    && input.sellerSharePercent > 0
    && input.sellerSharePercent <= 100
    ? input.sellerSharePercent
    : null;
  const amount = Number.isFinite(input.saleAmountKrw) && input.saleAmountKrw > 0
    ? Math.floor(input.saleAmountKrw)
    : 0;
  return {
    sellerAmountKrw: share === null ? null : Math.floor((amount * share) / 100),
    payoutCycleKo: "정산 주기 미확정",
    summaryKo: share === null
      ? "판매자 배분율이 정해지지 않아 정산 금액을 보여주지 않아요."
      : "배분율 기준 예상 금액이에요. 실제 지급은 결제·정산이 열린 뒤에 해요.",
  };
}

export interface AssetMarketReadiness {
  readonly status: "not-ready" | "ready-for-approval";
  readonly blockersKo: readonly string[];
  /** 골격 단계라 어떤 경우에도 실행은 승인 뒤 단계다. */
  readonly requiresApproval: true;
  readonly summaryKo: string;
}

export function evaluateAssetMarketReadiness(input: {
  readonly pricingModel: AssetMarketPricingModel;
  readonly listingReviewDone: boolean;
  readonly businessRegistered: boolean;
  readonly paymentActivated: boolean;
}): AssetMarketReadiness {
  const blockersKo: string[] = [];
  if (input.pricingModel === "undecided") blockersKo.push("과금 방식(구독/건별) 확정");
  if (!input.listingReviewDone) blockersKo.push("등록 소재 권리 검수");
  if (!input.businessRegistered) blockersKo.push("사업자등록");
  if (!input.paymentActivated) blockersKo.push("결제·정산 개통");
  return {
    status: blockersKo.length === 0 ? "ready-for-approval" : "not-ready",
    blockersKo,
    requiresApproval: true,
    summaryKo: blockersKo.length === 0
      ? "준비 항목이 갖춰졌어요. 판매 개시는 승인 뒤 단계예요."
      : `아직 열 수 없어요. 남은 것: ${blockersKo.join(", ")}`,
  };
}
