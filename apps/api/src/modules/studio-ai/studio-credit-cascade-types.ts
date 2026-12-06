import { BadRequestException } from "@nestjs/common";
import { createZodDto } from "nestjs-zod";
import { z } from "zod";

import type { EnvLike } from "./openai-assist/studio-openai-guardrails";
import type { StudioAiDataUsage, StudioAiProviderDataTerms } from "./studio-ai-privacy-guard";

export const CREDIT_CASCADE_TASK_KINDS = [
  "chat",
  "vision",
  "embedding",
  "transcription",
  "image-generation",
  "creative-assist",
  "comic-director",
] as const;
export type CreditCascadeTaskKind = (typeof CREDIT_CASCADE_TASK_KINDS)[number];

export const CREDIT_CASCADE_TIERS = [
  "tier1-user-byok",
  "tier2-cloud-pool",
  "tier3-local-gpu",
] as const;
export type CreditCascadeTier = (typeof CREDIT_CASCADE_TIERS)[number];

export const USER_BYOK_PROVIDER_IDS = [
  "gemini",
  "anthropic",
  "openai",
  "openrouter",
] as const;
export type UserByokProviderId = (typeof USER_BYOK_PROVIDER_IDS)[number];

/**
 * Tier 2 무료·크레딧 상한 클라우드 풀 기본 품질 우선순위.
 * 앞 순위가 402/429·크레딧 소진·90% 안전선으로 차단되면 유료 초과 과금 없이 다음 풀로 자동 전환한다.
 */
export const CREDIT_CASCADE_CLOUD_POOL_ORDER = [
  "gemini",
  "anthropic",
  "openai",
  "cloudflare",
  "groq",
  "qwen",
  "sambanova",
  "zai",
  "mistral",
  "openrouter",
  "siliconflow",
] as const;
export type CreditCascadeCloudPoolId = (typeof CREDIT_CASCADE_CLOUD_POOL_ORDER)[number];

export const CREDIT_CASCADE_EXHAUSTION_REASONS = [
  "http_402",
  "http_429",
  "insufficient_quota",
  "billing_hard_limit",
  "safety_cutoff",
] as const;
export type CreditCascadeExhaustionReason = (typeof CREDIT_CASCADE_EXHAUSTION_REASONS)[number];

export const LOCAL_GPU_FALLBACK_ORDER = [
  "webgpu-browser",
  "ollama-local-gpu",
  "comfyui-local-gpu",
  "deterministic-local-coach",
] as const;
export type LocalGpuTargetId = (typeof LOCAL_GPU_FALLBACK_ORDER)[number];

export const LOCAL_GPU_LANES = [
  "webgpu",
  "local-llm-gpu",
  "local-media-gpu",
  "local-deterministic",
] as const;
export type LocalGpuLane = (typeof LOCAL_GPU_LANES)[number];

export const DEFAULT_BYOK_SAFETY_CUTOFF_PCT = 90;
export const DEFAULT_BYOK_RATE_LIMIT_RPM = 30;

export type CloudPoolQualityTier =
  | "flagship-free"
  | "flagship-credit-capped"
  | "high-free-share"
  | "edge-free"
  | "fast-free"
  | "regional-free"
  | "standard-free"
  | "router-free"
  | "reserve-free";

export type LocalGpuVramTier =
  | "24gb-plus"
  | "16gb"
  | "12gb"
  | "8gb"
  | "4gb"
  | "cpu-or-zero-vram";

export type CreditCascadeStepStatus =
  | "selected"
  | "standby"
  | "exhausted"
  | "blocked"
  | "skipped";

export type CreditCascadeExecutionSide =
  | "client-byok"
  | "server-cloud-pool"
  | "client-direct";

export type LocalGpuHandoffReasonCode =
  | "all_cloud_pools_exhausted"
  | "all_cloud_pools_unconfigured"
  | "cloud_pools_blocked_by_policy"
  | "cloud_pools_task_unsupported"
  | "standby_safety_net";

export interface UserByokDescriptorInput {
  readonly provider: UserByokProviderId;
  readonly configured: boolean;
  readonly exhausted?: boolean;
  readonly dailyBudgetUsedPct?: number;
  readonly safetyCutoffPct?: number;
  readonly rateLimitRpm?: number;
}

export interface LocalGpuCapabilitiesInput {
  readonly webGpuAvailable?: boolean;
  readonly vramGb?: number;
  readonly unifiedMemoryGb?: number;
  readonly ollamaReachableFromClient?: boolean;
  readonly comfyUiReachableFromClient?: boolean;
}

export type ExhaustedProviderToken =
  | CreditCascadeCloudPoolId
  | `byok:${UserByokProviderId}`;

export interface CreditCascadePlanInput {
  readonly taskKind?: CreditCascadeTaskKind;
  readonly userByokProviders?: readonly UserByokProviderId[];
  readonly userByokDescriptors?: readonly UserByokDescriptorInput[];
  readonly preferredServiceOrder?: readonly CreditCascadeCloudPoolId[];
  readonly exhaustedProviders?: readonly ExhaustedProviderToken[];
  readonly exhaustedByokProviders?: readonly UserByokProviderId[];
  readonly allowTrainingProviders?: boolean;
  readonly localGpu?: LocalGpuCapabilitiesInput;
}

export interface CloudPoolRuntimeState {
  readonly utcDay: string;
  readonly utcMonth: string;
  usedRequests: number;
  usedTokens: number;
  usedNeurons: number;
  usedMonthlyRequests: number;
  usedMonthlyTokens: number;
  blockedUntilMs: number | null;
  exhaustionReason: CreditCascadeExhaustionReason | null;
}

export interface CreditCascadeCloudPoolSpec {
  readonly id: CreditCascadeCloudPoolId;
  readonly labelKo: string;
  readonly qualityRank: number;
  readonly qualityTier: CloudPoolQualityTier;
  readonly billingMode: "free-tier" | "operator-credit-capped" | "free-data-share";
  readonly configured: boolean;
  readonly poolEnabled: boolean;
  readonly freeBillingConfirmed: boolean;
  readonly automaticEnabled: boolean;
  readonly model: string;
  readonly taskModels: Readonly<
    Partial<Record<CreditCascadeTaskKind, { readonly model: string; readonly allowed: boolean }>>
  >;
  readonly modelAllowed: boolean;
  readonly modelBlockReason: "paid_model_blocked" | "retired_model_blocked" | null;
  readonly supportedTasks: readonly CreditCascadeTaskKind[];
  readonly manuscriptSafe: boolean;
  readonly dataTerms: StudioAiProviderDataTerms;
  readonly dailyRequestCap: number;
  readonly dailyTokenCap: number;
  readonly dailyNeuronCap: number | null;
  readonly monthlyRequestCap: number | null;
  readonly monthlyTokenCap: number | null;
}

export interface CreditCascadeCloudPoolStatus {
  readonly id: CreditCascadeCloudPoolId;
  readonly labelKo: string;
  readonly qualityRank: number;
  readonly qualityTier: CloudPoolQualityTier;
  readonly billingMode: "free-tier" | "operator-credit-capped" | "free-data-share";
  readonly configured: boolean;
  readonly active: boolean;
  readonly model: string;
  readonly modelAllowed: boolean;
  readonly modelBlockReason: "paid_model_blocked" | "retired_model_blocked" | null;
  readonly supportedTasks: readonly CreditCascadeTaskKind[];
  readonly manuscriptSafe: boolean;
  readonly dataUsage: StudioAiDataUsage;
  readonly dataTermsLabel: string;
  readonly dailyRequestCap: number;
  readonly safeRequestCutoff: number;
  readonly usedRequests: number;
  readonly remainingSafeRequests: number;
  readonly dailyTokenCap: number;
  readonly safeTokenCutoff: number;
  readonly usedTokens: number;
  readonly remainingSafeTokens: number;
  readonly dailyNeuronCap: number | null;
  readonly safeNeuronCutoff: number | null;
  readonly usedNeurons: number;
  readonly monthlyRequestCap: number | null;
  readonly safeMonthlyRequestCutoff: number | null;
  readonly usedMonthlyRequests: number;
  readonly monthlyTokenCap: number | null;
  readonly safeMonthlyTokenCutoff: number | null;
  readonly usedMonthlyTokens: number;
  readonly utilizationPct: number;
  readonly exhausted: boolean;
  readonly exhaustionReason: CreditCascadeExhaustionReason | null;
  readonly blocked: boolean;
  readonly blockReason: string | null;
  readonly blockedUntilUtc: string | null;
  readonly zeroOverageGuaranteed: true;
}

export interface LocalGpuQuantizationRecommendation {
  readonly vramTier: LocalGpuVramTier;
  readonly effectiveVramGb: number;
  readonly quantization: string;
  readonly modelClassKo: string;
}

export interface LocalGpuHandoffTarget {
  readonly id: LocalGpuTargetId;
  readonly lane: LocalGpuLane;
  readonly labelKo: string;
  readonly executionSide: "client-direct";
  readonly serverLocalhostProhibited: true;
  readonly eligible: boolean;
  readonly status: CreditCascadeStepStatus;
  readonly minVramGb: number;
  readonly recommendedQuantization: string;
  readonly recommendedModelKo: string;
  readonly reasonCode: string;
  readonly reasonKo: string;
}

export interface Tier3LocalGpuHandoffPlan {
  readonly activated: boolean;
  readonly executionSide: "client-direct";
  readonly serverLocalhostProhibited: true;
  readonly reasonCode: LocalGpuHandoffReasonCode;
  readonly reasonKo: string;
  readonly ssrfPolicyNote: string;
  readonly quantization: LocalGpuQuantizationRecommendation;
  readonly selectedTargetId: LocalGpuTargetId;
  readonly selectedLane: LocalGpuLane;
  readonly targets: readonly LocalGpuHandoffTarget[];
}

export interface CreditCascadeWaterfallStep {
  readonly stepIndex: number;
  readonly tier: CreditCascadeTier;
  readonly providerId: string;
  readonly labelKo: string;
  readonly executionSide: CreditCascadeExecutionSide;
  readonly status: CreditCascadeStepStatus;
  readonly model: string;
  readonly qualityTier: string;
  readonly lane?: LocalGpuLane;
  readonly dataUsage: StudioAiDataUsage;
  readonly dataTermsLabel: string;
  readonly reasonCode: string;
  readonly reasonKo: string;
  readonly blockedUntilUtc: string | null;
  readonly budgetGuard?: {
    readonly safetyCutoffPct: number;
    readonly dailyBudgetUsedPct?: number;
    readonly rateLimitRpm?: number;
    readonly utilizationPct?: number;
  };
}

export interface CreditCascadeInvariants {
  readonly paidOverageBlocked: true;
  readonly serverLocalhostProhibited: true;
  readonly failClosed: true;
  readonly zeroOverageGuaranteed: true;
  readonly guaranteedZeroOverageKrwLabel: "₩0";
  readonly safetyCutoffRatio: number;
}

export interface CreditCascadeStatusReport {
  readonly paidOverageBlocked: true;
  readonly serverLocalhostProhibited: true;
  readonly failClosed: true;
  readonly zeroOverageGuaranteed: true;
  readonly guaranteedZeroOverageKrwLabel: "₩0";
  readonly safetyCutoffRatio: number;
  readonly utcDay: string;
  readonly nextResetUtcIso: string;
  readonly trainingProvidersAllowed: boolean;
  readonly tier1Byok: {
    readonly priority: 1;
    readonly secretKeysAcceptedOnServer: false;
    readonly defaultSafetyCutoffPct: number;
    readonly defaultRateLimitRpm: number;
    readonly supportedProviders: readonly {
      readonly id: UserByokProviderId;
      readonly labelKo: string;
      readonly supportedTasks: readonly CreditCascadeTaskKind[];
      readonly dataUsage: StudioAiDataUsage;
      readonly dataTermsLabel: string;
    }[];
  };
  readonly tier2CloudPool: {
    readonly priority: 2;
    readonly defaultOrder: readonly CreditCascadeCloudPoolId[];
    readonly configuredCount: number;
    readonly activeCount: number;
    readonly exhaustedCount: number;
    readonly blockedCount: number;
    readonly activePoolIds: readonly CreditCascadeCloudPoolId[];
    readonly pools: readonly CreditCascadeCloudPoolStatus[];
  };
  readonly tier3LocalGpu: {
    readonly priority: 3;
    readonly executionSide: "client-direct";
    readonly serverLocalhostProhibited: true;
    readonly fallbackOrder: readonly LocalGpuTargetId[];
    readonly lanes: readonly LocalGpuLane[];
    readonly defaultHandoff: Tier3LocalGpuHandoffPlan;
  };
  readonly nextRecommendedTier: CreditCascadeTier;
}

export interface CreditCascadePlanResult {
  readonly taskKind: CreditCascadeTaskKind;
  readonly activeTier: CreditCascadeTier;
  readonly selectedRoute: CreditCascadeWaterfallStep;
  readonly nextFallback: CreditCascadeWaterfallStep | null;
  readonly waterfall: readonly CreditCascadeWaterfallStep[];
  readonly localGpuHandoff: Tier3LocalGpuHandoffPlan;
  readonly trainingProvidersAllowed: boolean;
  readonly invariants: CreditCascadeInvariants;
  readonly utcDay: string;
  readonly nextResetUtcIso: string;
}

export interface CreditCascadePlanOptions {
  readonly env?: EnvLike;
  readonly nowMs?: number;
  readonly runtimeStates?: ReadonlyMap<CreditCascadeCloudPoolId, CloudPoolRuntimeState>;
}

export const EXHAUSTED_TOKEN_VALUES = [
  ...CREDIT_CASCADE_CLOUD_POOL_ORDER,
  ...USER_BYOK_PROVIDER_IDS.map((id) => `byok:${id}` as const),
] as const;

export const UserByokDescriptorSchema = z
  .object({
    provider: z.enum(USER_BYOK_PROVIDER_IDS),
    configured: z.boolean(),
    exhausted: z.boolean().optional(),
    dailyBudgetUsedPct: z.number().min(0).max(100).optional(),
    safetyCutoffPct: z.number().min(50).max(95).optional(),
    rateLimitRpm: z.number().int().min(1).max(10_000).optional(),
  })
  .strict();

export const LocalGpuCapabilitiesSchema = z
  .object({
    webGpuAvailable: z.boolean().optional(),
    vramGb: z.number().min(0).max(512).optional(),
    unifiedMemoryGb: z.number().min(0).max(1_024).optional(),
    ollamaReachableFromClient: z.boolean().optional(),
    comfyUiReachableFromClient: z.boolean().optional(),
  })
  .strict();

export const StudioCreditCascadePlanSchema = z
  .object({
    taskKind: z.enum(CREDIT_CASCADE_TASK_KINDS).default("chat"),
    userByokProviders: z.array(z.enum(USER_BYOK_PROVIDER_IDS)).max(USER_BYOK_PROVIDER_IDS.length).optional(),
    userByokDescriptors: z.array(UserByokDescriptorSchema).max(USER_BYOK_PROVIDER_IDS.length).optional(),
    preferredServiceOrder: z
      .array(z.enum(CREDIT_CASCADE_CLOUD_POOL_ORDER))
      .max(CREDIT_CASCADE_CLOUD_POOL_ORDER.length)
      .optional(),
    exhaustedProviders: z
      .array(z.enum(EXHAUSTED_TOKEN_VALUES))
      .max(EXHAUSTED_TOKEN_VALUES.length)
      .optional(),
    exhaustedByokProviders: z
      .array(z.enum(USER_BYOK_PROVIDER_IDS))
      .max(USER_BYOK_PROVIDER_IDS.length)
      .optional(),
    allowTrainingProviders: z.boolean().optional(),
    localGpu: LocalGpuCapabilitiesSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.userByokProviders && new Set(value.userByokProviders).size !== value.userByokProviders.length) {
      ctx.addIssue({
        code: "custom",
        path: ["userByokProviders"],
        message: "개인 API 키 공급자 목록에 중복 항목이 있어요.",
      });
    }
    if (value.userByokDescriptors) {
      const seen = new Set<string>();
      for (const item of value.userByokDescriptors) {
        if (seen.has(item.provider)) {
          ctx.addIssue({
            code: "custom",
            path: ["userByokDescriptors"],
            message: "개인 API 키 상태 목록에 중복 공급자가 있어요.",
          });
          break;
        }
        seen.add(item.provider);
      }
    }
    if (
      value.preferredServiceOrder
      && new Set(value.preferredServiceOrder).size !== value.preferredServiceOrder.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["preferredServiceOrder"],
        message: "선호 서비스 우선순위에 중복 항목이 있어요.",
      });
    }
  });

export class StudioCreditCascadePlanDto extends createZodDto(StudioCreditCascadePlanSchema) {}

const SECRET_LIKE_FIELD_PATTERN = /(?:api[_-]?key|secret|token|password|authorization|credential)/iu;

/** 컨트롤러 경계 입력 검증. API 키·토큰 등 민감 필드가 들어오면 즉시 차단한다. */
export function validateCreditCascadePlanInput(raw: unknown): CreditCascadePlanInput {
  const parsed = StudioCreditCascadePlanSchema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;

  const hasSecretField = parsed.error.issues.some(
    (issue) =>
      issue.code === "unrecognized_keys"
      && issue.keys.some((key) => SECRET_LIKE_FIELD_PATTERN.test(key)),
  );
  if (hasSecretField) {
    throw new BadRequestException({
      code: "CREDIT_CASCADE_SECRET_REJECTED",
      message: "API 키나 비밀 토큰은 캐스케이드 플래너에 보낼 수 없어요. 공급자 식별자만 전달해 주세요.",
    });
  }

  const firstIssue = parsed.error.issues[0];
  throw new BadRequestException({
    code: "CREDIT_CASCADE_INVALID_INPUT",
    message: firstIssue?.message ?? "크레딧 캐스케이드 요청 형식을 확인해 주세요.",
  });
}
