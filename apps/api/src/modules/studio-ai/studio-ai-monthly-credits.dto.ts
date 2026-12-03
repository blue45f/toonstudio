import { createZodDto } from "nestjs-zod";
import { z } from "zod";

import {
  GPU_POOL_MONTHLY_CAP_CREDITS,
  STUDIO_AI_ACTIVITY_REWARD_ACTIONS,
  type ActivityRewardRule,
  type StudioAiActivityRewardAction,
  type ZeroCostGpuFallbackLane,
} from "./studio-ai-monthly-credits.policy";

import type { MembershipPlanId } from "../../../../../packages/core/src/membership-wallet";
import type { BillingMode } from "../../server/app-config";

export const StudioAiActivityRewardActionSchema = z.enum(STUDIO_AI_ACTIVITY_REWARD_ACTIONS);

export const StudioAiActivityRewardSchema = z
  .object({
    action: StudioAiActivityRewardActionSchema,
    referenceId: z
      .string()
      .trim()
      .min(1, "활동 참조 식별자(referenceId)를 입력해 주세요.")
      .max(128, "활동 참조 식별자(referenceId)는 128자 이하여야 해요.")
      .regex(
        /^[A-Za-z0-9_.:/-]{1,128}$/u,
        "활동 참조 식별자(referenceId)에는 영문, 숫자, _, ., :, /, -만 사용할 수 있어요.",
      ),
  })
  .strict();

export class StudioAiActivityRewardDto extends createZodDto(StudioAiActivityRewardSchema) {}

export type StudioAiActivityRewardInput = z.infer<typeof StudioAiActivityRewardSchema>;

export const StudioAiGpuWorkloadSchema = z.enum([
  "blender-cycles-batch",
  "lora-finetune",
  "depth-relight-batch",
  "image-generation",
  "general-gpu-ai",
]);

export type StudioAiGpuWorkload = z.infer<typeof StudioAiGpuWorkloadSchema>;

export const StudioAiCheckGpuBudgetSchema = z
  .object({
    requestedUnits: z
      .number()
      .int("요청 GPU 크레딧 단위는 정수여야 해요.")
      .min(1, "요청 GPU 크레딧 단위는 1 이상이어야 해요.")
      .max(
        GPU_POOL_MONTHLY_CAP_CREDITS,
        `요청 GPU 크레딧 단위는 월 공용 풀 상한(${GPU_POOL_MONTHLY_CAP_CREDITS})을 넘길 수 없어요.`,
      ),
    workload: StudioAiGpuWorkloadSchema.optional(),
    consume: z.boolean().optional(),
  })
  .strict();

export class StudioAiCheckGpuBudgetDto extends createZodDto(StudioAiCheckGpuBudgetSchema) {}

export type StudioAiCheckGpuBudgetInput = z.infer<typeof StudioAiCheckGpuBudgetSchema>;

export type MonthlyCreditsLedgerSource = "postgres" | "memory-fallback";

export interface StudioAiMonthlyCreditsStatusResponse {
  readonly authenticated: boolean;
  readonly source: MonthlyCreditsLedgerSource;
  readonly billingMode: BillingMode;
  readonly paidBillingBlocked: boolean;
  readonly overageChargeKrw: 0;
  readonly overageChargeUsd: "$0.00";
  readonly planId: MembershipPlanId;
  readonly utcMonth: string;
  readonly utcDay: string;
  readonly nextMonthlyResetUtcIso: string;
  readonly baseMonthlyCredits: number;
  readonly activityEarnedCredits: number;
  readonly dailyActivityEarnedCredits: number;
  readonly dailyActivityCreditCap: number;
  readonly monthlyActivityCreditCap: number;
  readonly usedCredits: number;
  readonly remainingCredits: number;
  readonly gpuPoolMonthlyCapCredits: number;
  readonly gpuPoolMonthlyCapKrw: number;
  readonly gpuPoolTotalUsedCredits: number;
  readonly singleUserMaxSharePct: number;
  readonly singleUserMaxGpuCredits: number;
  readonly singleUserMaxGpuKrw: number;
  readonly singleUserUsedGpuCredits: number;
  readonly singleUserUsedSharePct: number;
  readonly monopolyGuardTriggered: boolean;
  readonly fallbackLanes: readonly ZeroCostGpuFallbackLane[];
  readonly activityRewardPolicy: Readonly<Record<StudioAiActivityRewardAction, ActivityRewardRule>>;
  readonly noticeKo: string;
}

export type ActivityRewardReasonCode =
  | "REWARD_GRANTED"
  | "IDEMPOTENT_REPLAY"
  | "ACTION_DAILY_LIMIT_REACHED"
  | "DAILY_ACTIVITY_CREDIT_CAP_REACHED"
  | "MONTHLY_ACTIVITY_CREDIT_CAP_REACHED";

export interface StudioAiActivityRewardResponse {
  readonly granted: boolean;
  readonly idempotentReplay: boolean;
  readonly reasonCode: ActivityRewardReasonCode;
  readonly action: StudioAiActivityRewardAction;
  readonly referenceId: string;
  readonly idempotencyKey: string;
  readonly creditsAwarded: number;
  readonly originalCreditsAwarded: number;
  readonly dailyActivityEarnedCredits: number;
  readonly dailyActivityCreditCap: number;
  readonly remainingDailyActivityCredits: number;
  readonly status: StudioAiMonthlyCreditsStatusResponse;
  readonly messageKo: string;
}

export type GpuBudgetDecisionReasonCode =
  | "ALLOWED"
  | "GUEST_GPU_POOL_BLOCKED"
  | "SINGLE_USER_GPU_MONOPOLY_CAP_REACHED"
  | "SHARED_GPU_POOL_EXHAUSTED"
  | "MONTHLY_CREDITS_EXHAUSTED";

export interface StudioAiCheckGpuBudgetResponse {
  readonly allowed: boolean;
  readonly consumed: boolean;
  readonly reasonCode: GpuBudgetDecisionReasonCode;
  readonly workload: StudioAiGpuWorkload;
  readonly requestedUnits: number;
  readonly billingMode: BillingMode;
  readonly paidBillingBlocked: boolean;
  readonly overageChargeKrw: 0;
  readonly overageChargeUsd: "$0.00";
  readonly monopolyGuardTriggered: boolean;
  readonly singleUserMaxSharePct: number;
  readonly singleUserUsedSharePct: number;
  readonly projectedSingleUserSharePct: number;
  readonly remainingCreditsBefore: number;
  readonly remainingCreditsAfter: number;
  readonly fallbackLane: ZeroCostGpuFallbackLane | null;
  readonly fallbackLanes: readonly ZeroCostGpuFallbackLane[];
  readonly status: StudioAiMonthlyCreditsStatusResponse;
  readonly messageKo: string;
}
