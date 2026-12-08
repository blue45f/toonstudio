import {
  CREDIT_COST_POLICIES,
  MEMBERSHIP_ECONOMY_POLICY,
  MEMBERSHIP_PLAN_IDS,
  MEMBERSHIP_PLAN_POLICIES,
  estimateCreditCost,
  type CreditFeatureKey,
  type MembershipPlanId,
} from "@toonstudio/core/membership-wallet";

export const REFERENCE_TOPUP_KRW_PER_CREDIT = 10;

export const PLANNED_MONTHLY_PRICE_KRW: Readonly<Record<MembershipPlanId, number>> = Object.freeze({
  free: 0,
  creator: 9_900,
  pro: 19_900,
  team: 29_000,
});

export interface MonthlyWorkloadInput {
  readonly storyboardsPerMonth: number;
  readonly imagesPerMonth: number;
  readonly threeDAssetsPerMonth: number;
}

export interface WorkloadPresetSpec {
  readonly id: "starter" | "serial" | "pro" | "studio";
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly input: MonthlyWorkloadInput;
}

export const MONTHLY_WORKLOAD_PRESETS: readonly WorkloadPresetSpec[] = Object.freeze([
  Object.freeze({
    id: "starter",
    labelKo: "입문 · 단편 연습",
    labelEn: "Starter",
    summaryKo: "월 1~2편 컷툰·기본 스케치",
    summaryEn: "1–2 short comics / mo",
    input: { storyboardsPerMonth: 10, imagesPerMonth: 25, threeDAssetsPerMonth: 4 },
  }),
  Object.freeze({
    id: "serial",
    labelKo: "주간 정기 연재",
    labelEn: "Weekly Serial",
    summaryKo: "주 1화 콘티·채색 보조",
    summaryEn: "Weekly episode production",
    input: { storyboardsPerMonth: 40, imagesPerMonth: 120, threeDAssetsPerMonth: 20 },
  }),
  Object.freeze({
    id: "pro",
    labelKo: "고밀도 멀티 화차",
    labelEn: "Pro Studio",
    summaryKo: "고해상도 원고·3D 소품 병행",
    summaryEn: "High-res episodes & 3D staging",
    input: { storyboardsPerMonth: 100, imagesPerMonth: 300, threeDAssetsPerMonth: 70 },
  }),
  Object.freeze({
    id: "studio",
    labelKo: "협업 팀 생산",
    labelEn: "Team Scale",
    summaryKo: "다인 어시스턴트·동시 배정",
    summaryEn: "Multi-assistant team quota",
    input: { storyboardsPerMonth: 240, imagesPerMonth: 800, threeDAssetsPerMonth: 250 },
  }),
]);

export interface PlanSynergyRow {
  readonly planId: MembershipPlanId;
  readonly label: string;
  readonly plannedMonthlyPriceKrw: number;
  readonly monthlyIncludedCredits: number;
  readonly dailyCreditLimit: number;
  readonly storageGb: number;
  readonly standaloneTopUpValueKrw: number;
  readonly effectiveKrwPerCredit: number;
  readonly savingsPercentVsTopUp: number;
  readonly shortfallCredits: number;
  readonly extraTopUpKrw: number;
  readonly totalEstimatedOfficialKrw: number;
  readonly fitsWithoutTopUp: boolean;
}

export interface MonthlyWorkloadSynergySummary {
  readonly input: MonthlyWorkloadInput;
  readonly breakdown: {
    readonly storyboardCredits: number;
    readonly imageCredits: number;
    readonly threeDCredits: number;
  };
  readonly totalMonthlyCredits: number;
  readonly dailyAverageCredits: number;
  readonly standaloneTopUpOnlyKrw: number;
  readonly recommendedPlanId: MembershipPlanId;
  readonly plans: readonly PlanSynergyRow[];
}

function clampWorkloadCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(2_000, Math.round(value)));
}

export function sanitizeWorkloadInput(input: MonthlyWorkloadInput): MonthlyWorkloadInput {
  return {
    storyboardsPerMonth: clampWorkloadCount(input.storyboardsPerMonth),
    imagesPerMonth: clampWorkloadCount(input.imagesPerMonth),
    threeDAssetsPerMonth: clampWorkloadCount(input.threeDAssetsPerMonth),
  };
}

export function calculateMonthlyCreditSynergy(
  rawInput: MonthlyWorkloadInput,
): MonthlyWorkloadSynergySummary {
  const input = sanitizeWorkloadInput(rawInput);
  const storyboardCredits = input.storyboardsPerMonth * CREDIT_COST_POLICIES["ai.storyboard.generate"].baseCredits;
  const imageCredits = input.imagesPerMonth * CREDIT_COST_POLICIES["ai.image.generate"].baseCredits;
  const threeDCredits = input.threeDAssetsPerMonth * CREDIT_COST_POLICIES["ai.3d.generate"].baseCredits;
  const totalMonthlyCredits = storyboardCredits + imageCredits + threeDCredits;
  const dailyAverageCredits = Math.ceil(totalMonthlyCredits / 30);
  const standaloneTopUpOnlyKrw = totalMonthlyCredits * REFERENCE_TOPUP_KRW_PER_CREDIT;

  const plans: PlanSynergyRow[] = MEMBERSHIP_PLAN_IDS.map((planId) => {
    const policy = MEMBERSHIP_PLAN_POLICIES[planId];
    const monthlyIncludedCredits = Number(policy.entitlements["credit.monthlyIncluded"]);
    const dailyCreditLimit = Number(policy.entitlements["credit.dailyLimit"]);
    const storageGb = Math.round(Number(policy.entitlements["storage.bytes"]) / 1_000_000_000);
    const plannedMonthlyPriceKrw = PLANNED_MONTHLY_PRICE_KRW[planId];
    const standaloneTopUpValueKrw = monthlyIncludedCredits * REFERENCE_TOPUP_KRW_PER_CREDIT;
    const effectiveKrwPerCredit = monthlyIncludedCredits > 0
      ? Number((plannedMonthlyPriceKrw / monthlyIncludedCredits).toFixed(2))
      : 0;
    const savingsPercentVsTopUp = plannedMonthlyPriceKrw > 0 && standaloneTopUpValueKrw > 0
      ? Math.round((1 - plannedMonthlyPriceKrw / standaloneTopUpValueKrw) * 100)
      : 0;
    const shortfallCredits = Math.max(0, totalMonthlyCredits - monthlyIncludedCredits);
    const extraTopUpKrw = shortfallCredits * REFERENCE_TOPUP_KRW_PER_CREDIT;
    const totalEstimatedOfficialKrw = plannedMonthlyPriceKrw + extraTopUpKrw;

    return {
      planId,
      label: policy.label,
      plannedMonthlyPriceKrw,
      monthlyIncludedCredits,
      dailyCreditLimit,
      storageGb,
      standaloneTopUpValueKrw,
      effectiveKrwPerCredit,
      savingsPercentVsTopUp,
      shortfallCredits,
      extraTopUpKrw,
      totalEstimatedOfficialKrw,
      fitsWithoutTopUp: shortfallCredits === 0,
    };
  });

  const bestFit = plans.find((plan) => plan.fitsWithoutTopUp)
    ?? plans.reduce((cheapest, current) =>
      current.totalEstimatedOfficialKrw < cheapest.totalEstimatedOfficialKrw ? current : cheapest,
    );

  return {
    input,
    breakdown: {
      storyboardCredits,
      imageCredits,
      threeDCredits,
    },
    totalMonthlyCredits,
    dailyAverageCredits,
    standaloneTopUpOnlyKrw,
    recommendedPlanId: bestFit.planId,
    plans,
  };
}

export interface WalletRolloverRuleSpec {
  readonly id: string;
  readonly stepOrder: number;
  readonly bucketKo: string;
  readonly bucketEn: string;
  readonly cadenceKo: string;
  readonly cadenceEn: string;
  readonly rolloverKo: string;
  readonly rolloverEn: string;
}

export const WALLET_DEDUCTION_AND_EXPIRY_RULES: readonly WalletRolloverRuleSpec[] = Object.freeze([
  Object.freeze({
    id: "local-byok-zero",
    stepOrder: 1,
    bucketKo: "기기 내 작업 · 내 API 키(BYOK)",
    bucketEn: "Local tools & Personal BYOK",
    cadenceKo: "항상 0 C (차감 없음)",
    cadenceEn: "Always 0 C",
    rolloverKo: "드로잉·3D·로컬 저장은 서버 크레딧을 쓰지 않아요.",
    rolloverEn: "Local canvas, 3D and BYOK runs never spend server credits.",
  }),
  Object.freeze({
    id: "monthly-included-grant",
    stepOrder: 2,
    bucketKo: "구독 월간 자동 충전 크레딧",
    bucketEn: "Monthly Plan Included Credits",
    cadenceKo: "매월 500~20,000 C 자동 충전",
    cadenceEn: "500–20,000 C auto-granted monthly",
    rolloverKo: "해당 월 말 소멸(다음 달 이월 없음) · 승급 시 차액 즉시 추가",
    rolloverEn: "Resets monthly (no rollover); mid-month upgrades add the delta.",
  }),
  Object.freeze({
    id: "activity-reward-bonus",
    stepOrder: 3,
    bucketKo: "활동 보너스 · 초대 적립 크레딧",
    bucketEn: "Activity & Referral Bonus Credits",
    cadenceKo: `지급일 기준 ${MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays > 90 ? "90" : MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays}일 유효 (포인트 ${MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays}일)`,
    cadenceEn: `Valid 90 days (points ${MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays} days)`,
    rolloverKo: "만료가 빠른 순서대로 자동 먼저 차감돼 손실이 적어요.",
    rolloverEn: "Soonest-expiring rewards are spent first automatically.",
  }),
  Object.freeze({
    id: "purchased-topup-pack",
    stepOrder: 4,
    bucketKo: "단건 추가 충전 크레딧 (정식 전환 후)",
    bucketEn: "Top-Up Credit Packs (Post-Beta)",
    cadenceKo: MEMBERSHIP_ECONOMY_POLICY.purchasedCreditExpiryDays === null
      ? "만료 기한 없음 (영구 이월)"
      : `${MEMBERSHIP_ECONOMY_POLICY.purchasedCreditExpiryDays}일 유효`,
    cadenceEn: MEMBERSHIP_ECONOMY_POLICY.purchasedCreditExpiryDays === null
      ? "Never expires (carries over)"
      : `${MEMBERSHIP_ECONOMY_POLICY.purchasedCreditExpiryDays} days`,
    rolloverKo: "월간·보너스 크레딧이 모두 소진된 뒤 마지막에만 차감돼요.",
    rolloverEn: "Held until monthly and bonus balances run out.",
  }),
]);

export interface TransparentActionCreditCost {
  readonly key: CreditFeatureKey;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly baseCredits: number;
  readonly rangeLabel: string;
  readonly unitHintKo: string;
  readonly unitHintEn: string;
}

const ACTION_COST_METADATA: Readonly<
  Record<
    Exclude<CreditFeatureKey, "market.purchase">,
    { labelKo: string; labelEn: string; unitHintKo: string; unitHintEn: string }
  >
> = {
  "ai.text.generate": {
    labelKo: "대본·대사 초안 생성",
    labelEn: "Script & dialogue draft",
    unitHintKo: "1회 실행 기준",
    unitHintEn: "Per run",
  },
  "ai.translation": {
    labelKo: "다국어 회차 번역",
    labelEn: "Episode translation",
    unitHintKo: "장면 묶음 1회",
    unitHintEn: "Per scene batch",
  },
  "ai.image.analyze": {
    labelKo: "컷 구도·오류 분석",
    labelEn: "Panel QA analysis",
    unitHintKo: "이미지 1장",
    unitHintEn: "Per image",
  },
  "ai.image.removeBackground": {
    labelKo: "인물·소품 배경 분리",
    labelEn: "Background removal",
    unitHintKo: "이미지 1장",
    unitHintEn: "Per image",
  },
  "ai.image.upscale": {
    labelKo: "고해상도 업스케일",
    labelEn: "Image upscale",
    unitHintKo: "이미지 1장",
    unitHintEn: "Per image",
  },
  "ai.image.generate": {
    labelKo: "AI 보조 이미지 생성",
    labelEn: "AI image generation",
    unitHintKo: "시안 1장",
    unitHintEn: "Per generation",
  },
  "ai.storyboard.generate": {
    labelKo: "스토리보드 콘티 시안",
    labelEn: "Storyboard panel flow",
    unitHintKo: "시퀀스 1회",
    unitHintEn: "Per sequence",
  },
  "ai.voice.generate": {
    labelKo: "대사·예고편 음성 합성",
    labelEn: "Voice synthesis",
    unitHintKo: "트랙 1회",
    unitHintEn: "Per voice clip",
  },
  "ai.3d.generate": {
    labelKo: "3D 소품·배경 생성",
    labelEn: "3D prop / scene build",
    unitHintKo: "메시 1건",
    unitHintEn: "Per mesh",
  },
  "ai.video.generate": {
    labelKo: "예고편 모션 클립 생성",
    labelEn: "Promo video clip",
    unitHintKo: "숏폼 1클립",
    unitHintEn: "Per video clip",
  },
  "render.server": {
    labelKo: "서버 고부하 배치 렌더",
    labelEn: "Server batch render",
    unitHintKo: "작업 1회",
    unitHintEn: "Per job",
  },
};

export const TRANSPARENT_CREDIT_ACTION_COSTS: readonly TransparentActionCreditCost[] = Object.freeze(
  (Object.keys(ACTION_COST_METADATA) as Array<Exclude<CreditFeatureKey, "market.purchase">>).map(
    (key) => {
      const policy = CREDIT_COST_POLICIES[key];
      const meta = ACTION_COST_METADATA[key];
      const baseCredits = estimateCreditCost(key, 1);
      return Object.freeze({
        key,
        labelKo: meta.labelKo,
        labelEn: meta.labelEn,
        baseCredits,
        rangeLabel:
          policy.minimumCredits === policy.maximumCredits
            ? `${policy.baseCredits} C`
            : `${policy.baseCredits} C (${policy.minimumCredits}~${policy.maximumCredits})`,
        unitHintKo: meta.unitHintKo,
        unitHintEn: meta.unitHintEn,
      });
    },
  ),
);
