import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

export type MarketRightId = "commercial" | "credit" | "share" | "ai";

export interface MarketRight {
  readonly id: MarketRightId;
  /** 거리낌 없이 쓸 수 있으면 true, 지킬 것이 있으면 false. */
  readonly clear: boolean;
  readonly ko: string;
  readonly en: string;
}

/** 게시된 사용권 값에서 네 가지만 뽑는다. 값에 없는 보증은 하지 않는다. */
export function marketRightsSummary(record: CreatorMarketplaceResourceRecord): readonly MarketRight[] {
  const commercial = record.license !== "cc-by-nc-4.0";
  const creditNeeded = record.license === "cc-by-4.0" || record.license === "cc-by-nc-4.0"
    || (record.attributionText ?? "").trim().length > 0;
  const open = record.license === "cc0-1.0";
  const conditional = record.license === "cc-by-4.0" || record.license === "cc-by-nc-4.0";
  return [
    { id: "commercial", clear: commercial, ko: commercial ? "상업 가능" : "비상업만", en: commercial ? "Commercial" : "Non-commercial" },
    { id: "credit", clear: !creditNeeded, ko: creditNeeded ? "출처 표기" : "출처 선택", en: creditNeeded ? "Credit needed" : "Credit optional" },
    { id: "share", clear: open, ko: open ? "재배포 가능" : conditional ? "재배포 조건부" : "재배포 금지", en: open ? "Shareable" : conditional ? "Share by terms" : "No resharing" },
    { id: "ai", clear: !record.containsAi, ko: record.containsAi ? "AI 포함" : "AI 없음", en: record.containsAi ? "Contains AI" : "No AI" },
  ];
}
