import {
  CREDIT_COST_POLICIES,
  MEMBERSHIP_ECONOMY_POLICY,
  MEMBERSHIP_PLAN_IDS,
  MEMBERSHIP_PLAN_POLICIES,
  estimateCreditCost,
  type CreditFeatureKey,
  type MembershipPlanId,
} from "@toonstudio/contracts/membership-wallet";

/*
 * 등급에는 아직 가격이 없다(MONETIZATION.md — 결제 꺼짐, 예전 가정 월 요금과 그 단가 비교는 삭제).
 * 그래서 이 계산기는 원화를 계산하지 않고, 한 달 작업량이 각 등급의 한 달 크레딧 안에 드는지만 센다.
 */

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
    labelKo: "가볍게 연습",
    labelEn: "Light practice",
    summaryKo: "한 달에 짧은 만화 1~2편",
    summaryEn: "1–2 short comics a month",
    input: { storyboardsPerMonth: 10, imagesPerMonth: 25, threeDAssetsPerMonth: 4 },
  }),
  Object.freeze({
    id: "serial",
    labelKo: "주간 연재",
    labelEn: "Weekly series",
    summaryKo: "한 주에 한 화, 콘티·채색 도움",
    summaryEn: "One episode a week with layout and coloring help",
    input: { storyboardsPerMonth: 40, imagesPerMonth: 120, threeDAssetsPerMonth: 20 },
  }),
  Object.freeze({
    id: "pro",
    labelKo: "여러 화 함께 제작",
    labelEn: "Several episodes at once",
    summaryKo: "고해상도 원고에 3D 소품까지",
    summaryEn: "High-res pages plus 3D props",
    input: { storyboardsPerMonth: 100, imagesPerMonth: 300, threeDAssetsPerMonth: 70 },
  }),
  Object.freeze({
    id: "studio",
    labelKo: "팀 제작",
    labelEn: "Team production",
    summaryKo: "어시스턴트 여럿이 함께 작업",
    summaryEn: "Several assistants working together",
    input: { storyboardsPerMonth: 240, imagesPerMonth: 800, threeDAssetsPerMonth: 250 },
  }),
]);

export interface PlanSynergyRow {
  readonly planId: MembershipPlanId;
  readonly label: string;
  readonly monthlyIncludedCredits: number;
  readonly dailyCreditLimit: number;
  /** 한 달 크레딧으로 모자라는 양. 0이면 한 달 크레딧 안에 들어간다. */
  readonly shortfallCredits: number;
  /** 한 달 크레딧을 다 쓰고도 남는 양. */
  readonly remainingCredits: number;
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
  /** 한 달 크레딧 안에 작업량이 들어가는 가장 낮은 등급. 어느 등급도 모자라면 크레딧이 가장 많은 등급. */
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

  const plans: PlanSynergyRow[] = MEMBERSHIP_PLAN_IDS.map((planId) => {
    const policy = MEMBERSHIP_PLAN_POLICIES[planId];
    const monthlyIncludedCredits = Number(policy.entitlements["credit.monthlyIncluded"]);
    const dailyCreditLimit = Number(policy.entitlements["credit.dailyLimit"]);
    const shortfallCredits = Math.max(0, totalMonthlyCredits - monthlyIncludedCredits);
    return {
      planId,
      label: policy.label,
      monthlyIncludedCredits,
      dailyCreditLimit,
      shortfallCredits,
      remainingCredits: Math.max(0, monthlyIncludedCredits - totalMonthlyCredits),
      fitsWithoutTopUp: shortfallCredits === 0,
    };
  });

  const bestFit = plans.find((plan) => plan.fitsWithoutTopUp)
    ?? plans.reduce((largest, current) =>
      current.monthlyIncludedCredits > largest.monthlyIncludedCredits ? current : largest,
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

const MONTHLY_CREDIT_AMOUNTS = MEMBERSHIP_PLAN_IDS.map((planId) =>
  Number(MEMBERSHIP_PLAN_POLICIES[planId].entitlements["credit.monthlyIncluded"]),
);
const MONTHLY_CREDIT_MIN = Math.min(...MONTHLY_CREDIT_AMOUNTS);
const MONTHLY_CREDIT_MAX = Math.max(...MONTHLY_CREDIT_AMOUNTS);
const CREDIT_COUNT_FORMATTER = new Intl.NumberFormat("ko-KR");
const ACTIVITY_CREDIT_DAYS = MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays > 90 ? 90 : MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays;

export const WALLET_DEDUCTION_AND_EXPIRY_RULES: readonly WalletRolloverRuleSpec[] = Object.freeze([
  Object.freeze({
    id: "local-byok-zero",
    stepOrder: 1,
    bucketKo: "내 기기 작업 · 내 API 키로 돌리는 AI",
    bucketEn: "Work on your device & AI on your own API key",
    cadenceKo: "늘 0 크레딧",
    cadenceEn: "Always 0 credits",
    rolloverKo: "그리기·3D·기기 저장은 크레딧을 쓰지 않아요.",
    rolloverEn: "Drawing, 3D, and saving on your device never use credits.",
  }),
  Object.freeze({
    id: "monthly-included-grant",
    stepOrder: 2,
    bucketKo: "등급별 한 달 크레딧",
    bucketEn: "Monthly tier credits",
    cadenceKo: `매달 ${CREDIT_COUNT_FORMATTER.format(MONTHLY_CREDIT_MIN)}~${CREDIT_COUNT_FORMATTER.format(MONTHLY_CREDIT_MAX)} 크레딧`,
    cadenceEn: `${CREDIT_COUNT_FORMATTER.format(MONTHLY_CREDIT_MIN)}–${CREDIT_COUNT_FORMATTER.format(MONTHLY_CREDIT_MAX)} credits each month`,
    rolloverKo: "베타 월 포함분은 그달이 끝나면 사라지고 이월되지 않아요. 정식 구독 포함분은 90일 이월 후 만료돼요. 달 중간에 등급이 오르면 차이만큼 바로 더해져요.",
    rolloverEn: "Beta monthly grants expire at month end without rollover. Paid-plan grants roll over for 90 days. Moving up mid-month adds the difference right away.",
  }),
  Object.freeze({
    id: "activity-reward-bonus",
    stepOrder: 3,
    bucketKo: "활동·초대로 받은 크레딧",
    bucketEn: "Credits from activity & invites",
    cadenceKo: `받은 날부터 ${ACTIVITY_CREDIT_DAYS}일 (포인트는 ${MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays}일)`,
    cadenceEn: `${ACTIVITY_CREDIT_DAYS} days from the day you get them (points: ${MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays} days)`,
    rolloverKo: "곧 사라질 크레딧부터 먼저 써요.",
    rolloverEn: "Credits that expire soonest are used first.",
  }),
  Object.freeze({
    id: "purchased-topup-pack",
    stepOrder: 4,
    bucketKo: "따로 산 크레딧 (판매를 시작한 뒤)",
    bucketEn: "Purchased credits (once sales open)",
    cadenceKo: MEMBERSHIP_ECONOMY_POLICY.purchasedCreditExpiryDays === null
      ? "기한 없이 계속 남아요"
      : `${MEMBERSHIP_ECONOMY_POLICY.purchasedCreditExpiryDays}일 유효`,
    cadenceEn: MEMBERSHIP_ECONOMY_POLICY.purchasedCreditExpiryDays === null
      ? "Never expire"
      : `Valid ${MEMBERSHIP_ECONOMY_POLICY.purchasedCreditExpiryDays} days`,
    rolloverKo: "한 달 크레딧과 활동 크레딧을 다 쓴 뒤에 마지막으로 써요.",
    rolloverEn: "Used last, after monthly and activity credits run out.",
  }),
]);

export interface TransparentActionCreditCost {
  readonly key: CreditFeatureKey;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly baseCredits: number;
  readonly minimumCredits: number;
  readonly maximumCredits: number;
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
    labelKo: "서버에서 여러 장 한꺼번에 렌더",
    labelEn: "Batch render on our servers",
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
        minimumCredits: policy.minimumCredits,
        maximumCredits: policy.maximumCredits,
        unitHintKo: meta.unitHintKo,
        unitHintEn: meta.unitHintEn,
      });
    },
  ),
);
