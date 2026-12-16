/**
 * 사업계획서 기준 정식 요금 티어. 제출 사업계획서 수치 그대로이며,
 * 베타 혜택 등급(Free/Creator/Pro/Team)과는 별도 체계다. 실결제는 연결하지 않는다.
 */
export const BUSINESS_PLAN_PRICING_TIERS = [
  { id: "personal", monthlyKrw: 9_900, seats: 1, storageGb: 20 },
  { id: "team-5", monthlyKrw: 29_000, seats: 5, storageGb: 80 },
  { id: "team-15", monthlyKrw: 79_000, seats: 15, storageGb: 250 },
  { id: "studio", monthlyKrw: 990_000, seats: null, storageGb: null },
] as const;
