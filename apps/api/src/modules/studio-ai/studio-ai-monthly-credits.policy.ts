import {
  ACTIVITY_POINT_POLICIES,
  MEMBERSHIP_PLAN_POLICIES,
  type MembershipPlanId,
} from "../../../../../packages/core/src/membership-wallet";

/** 단일 사용자가 월간 공용 GPU 풀에서 소비할 수 있는 최대 점유 비율(5% 독점 방지). */
export const MAX_SINGLE_USER_GPU_POOL_SHARE = 0.05;
export const SINGLE_USER_MAX_GPU_SHARE_PCT = 5;

/** 월간 공용 Onpod GPU 풀 상한(₩150,000, 1크레딧 = ₩10 환산 기준 15,000크레딧). */
export const GPU_POOL_MONTHLY_CAP_KRW = 150_000;
export const KRW_PER_STUDIO_CREDIT = 10;
export const GPU_POOL_MONTHLY_CAP_CREDITS = Math.floor(
  GPU_POOL_MONTHLY_CAP_KRW / KRW_PER_STUDIO_CREDIT,
);

/** 1인 월간 공용 GPU 풀 최대 사용 상한(5% = 750크레딧 = ₩7,500). */
export const SINGLE_USER_MAX_MONTHLY_GPU_CREDITS = Math.floor(
  GPU_POOL_MONTHLY_CAP_CREDITS * MAX_SINGLE_USER_GPU_POOL_SHARE,
);
export const SINGLE_USER_MAX_MONTHLY_GPU_KRW = Math.floor(
  GPU_POOL_MONTHLY_CAP_KRW * MAX_SINGLE_USER_GPU_POOL_SHARE,
);

/** 플랜별 월 기본 크레딧(매 UTC 월 자동 리셋). */
export const PLAN_MONTHLY_BASE_CREDITS: Readonly<Record<MembershipPlanId, number>> =
  Object.freeze({
    free: Number(MEMBERSHIP_PLAN_POLICIES.free.entitlements["credit.monthlyIncluded"]),
    creator: Number(MEMBERSHIP_PLAN_POLICIES.creator.entitlements["credit.monthlyIncluded"]),
    pro: Number(MEMBERSHIP_PLAN_POLICIES.pro.entitlements["credit.monthlyIncluded"]),
    team: Number(MEMBERSHIP_PLAN_POLICIES.team.entitlements["credit.monthlyIncluded"]),
  });

export const DEFAULT_MONTHLY_PLAN_ID: MembershipPlanId = "free";
export const DEFAULT_BASE_MONTHLY_CREDITS = PLAN_MONTHLY_BASE_CREDITS.free;

/** 커뮤니티 활동 적립 어뷰징 방지 일/월 상한(크레딧). */
export const DAILY_ACTIVITY_CREDIT_CAP = 100;
export const MONTHLY_ACTIVITY_CREDIT_CAP = 600;

export const STUDIO_AI_ACTIVITY_REWARD_ACTIONS = [
  "post",
  "comment",
  "review",
  "helpful-feedback",
] as const;

export type StudioAiActivityRewardAction =
  (typeof STUDIO_AI_ACTIVITY_REWARD_ACTIONS)[number];

export interface ActivityRewardRule {
  readonly action: StudioAiActivityRewardAction;
  readonly labelKo: string;
  readonly credits: number;
  readonly dailyGrantLimit: number;
}

export const ACTIVITY_REWARD_RULES: Readonly<
  Record<StudioAiActivityRewardAction, ActivityRewardRule>
> = Object.freeze({
  post: Object.freeze({
    action: "post",
    labelKo: "커뮤니티 게시글 작성",
    credits: ACTIVITY_POINT_POLICIES["community.post.created"].points,
    dailyGrantLimit: ACTIVITY_POINT_POLICIES["community.post.created"].dailyGrantLimit,
  }),
  comment: Object.freeze({
    action: "comment",
    labelKo: "커뮤니티 댓글 작성",
    credits: ACTIVITY_POINT_POLICIES["community.comment.created"].points,
    dailyGrantLimit: ACTIVITY_POINT_POLICIES["community.comment.created"].dailyGrantLimit,
  }),
  review: Object.freeze({
    action: "review",
    labelKo: "작품 리뷰 작성",
    credits: 10,
    dailyGrantLimit: 3,
  }),
  "helpful-feedback": Object.freeze({
    action: "helpful-feedback",
    labelKo: "도움이 된 피드백 채택",
    credits: 20,
    dailyGrantLimit: 2,
  }),
});

export const ZERO_COST_GPU_FALLBACK_LANES = Object.freeze([
  "local-ollama",
  "browser-webgpu",
] as const);

export type ZeroCostGpuFallbackLane = (typeof ZERO_COST_GPU_FALLBACK_LANES)[number];

export function resolveUtcMonthKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 7);
}

export function resolveUtcDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function resolveNextUtcMonthResetIso(nowMs: number): string {
  const current = new Date(nowMs);
  return new Date(
    Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  ).toISOString();
}

export function computeGpuPoolSharePct(
  usedCredits: number,
  poolCapCredits = GPU_POOL_MONTHLY_CAP_CREDITS,
): number {
  if (!Number.isFinite(usedCredits) || usedCredits <= 0 || poolCapCredits <= 0) {
    return 0;
  }
  return Number(((usedCredits / poolCapCredits) * 100).toFixed(2));
}

export function createZeroDailyActionCounts(): Record<StudioAiActivityRewardAction, number> {
  return {
    post: 0,
    comment: 0,
    review: 0,
    "helpful-feedback": 0,
  };
}
