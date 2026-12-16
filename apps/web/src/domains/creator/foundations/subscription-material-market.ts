/**
 * 구독 소재 마켓 기반 모델 (골격).
 *
 * 과금 결정 전이라 가격과 결제 연결은 없다. 요금 정본(사업계획서 티어)과
 * 소재 이용 권한, 라이선스 범위, 다운로드 한도 판정만 다룬다.
 * priceKrw가 null인 동안 화면은 가격을 표시하지 않는다.
 */

/** 사업계획서 요금 정본. 부가세 별도, 과금 시작은 2027년 6월부터. */
export const SUBSCRIPTION_PLAN_TIERS = [
  { id: "personal", label: "개인", monthlyKrw: 9900, storageGb: 20, seats: 1 },
  { id: "team-5", label: "팀 5석", monthlyKrw: 29000, storageGb: 80, seats: 5 },
  { id: "team-15", label: "팀 15석", monthlyKrw: 79000, storageGb: 250, seats: 15 },
  { id: "studio", label: "제작사", monthlyKrw: 990000, storageGb: null, seats: null },
] as const;
export type SubscriptionPlanTierId = (typeof SUBSCRIPTION_PLAN_TIERS)[number]["id"];

export type MaterialLicenseScope = "personal" | "commercial" | "commercial-redistribution";

export interface SubscriptionMaterial {
  readonly id: string;
  readonly licenseScope: MaterialLicenseScope;
  /** 구독 포함 소재인지, 별도 구매 소재인지. */
  readonly includedInSubscription: boolean;
  /** 과금 결정 전에는 null. 임의 가격을 만들지 않는다. */
  readonly priceKrw: number | null;
  readonly rightsHolder: string;
}

export interface MaterialEntitlement {
  readonly planTierId: SubscriptionPlanTierId | null;
  /** 무료 모드(사업자등록 전)에서는 구독 포함 소재를 열지 않는다. */
  readonly billingMode: "free" | "paid";
  readonly ownedMaterialIds: readonly string[];
  readonly downloadsThisMonth: number;
}

export const SUBSCRIPTION_MONTHLY_DOWNLOAD_LIMIT: Readonly<Record<SubscriptionPlanTierId, number | null>> = {
  personal: 100,
  "team-5": 500,
  "team-15": 2000,
  studio: null,
};

export type MaterialAccessDecision =
  | { readonly allowed: true; readonly via: "owned" | "subscription" }
  | {
      readonly allowed: false;
      readonly reason: "billing-not-open" | "subscription-required" | "download-limit-reached" | "purchase-required";
    };

export function decideMaterialAccess(
  material: SubscriptionMaterial,
  entitlement: MaterialEntitlement,
): MaterialAccessDecision {
  if (entitlement.ownedMaterialIds.includes(material.id)) {
    return { allowed: true, via: "owned" };
  }
  if (!material.includedInSubscription) {
    return { allowed: false, reason: "purchase-required" };
  }
  if (entitlement.billingMode === "free") {
    return { allowed: false, reason: "billing-not-open" };
  }
  if (!entitlement.planTierId) {
    return { allowed: false, reason: "subscription-required" };
  }
  const limit = SUBSCRIPTION_MONTHLY_DOWNLOAD_LIMIT[entitlement.planTierId];
  if (limit !== null && entitlement.downloadsThisMonth >= limit) {
    return { allowed: false, reason: "download-limit-reached" };
  }
  return { allowed: true, via: "subscription" };
}

/** 라이선스 범위가 사용 목적을 덮는지. 재배포는 가장 넓은 범위만 허용한다. */
export function licenseCoversUse(
  scope: MaterialLicenseScope,
  use: "personal-work" | "commercial-work" | "redistribute",
): boolean {
  if (use === "personal-work") return true;
  if (use === "commercial-work") return scope !== "personal";
  return scope === "commercial-redistribution";
}
