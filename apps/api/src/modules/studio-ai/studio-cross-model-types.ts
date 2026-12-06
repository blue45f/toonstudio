import { BadRequestException } from "@nestjs/common";
import { createZodDto } from "nestjs-zod";
import { z } from "zod";

import type { EnvLike } from "./openai-assist/studio-openai-guardrails";
import type { StudioCreditCascadeRouter } from "./studio-credit-cascade-router";
import {
  CREDIT_CASCADE_CLOUD_POOL_ORDER,
  EXHAUSTED_TOKEN_VALUES,
  LocalGpuCapabilitiesSchema,
  USER_BYOK_PROVIDER_IDS,
  UserByokDescriptorSchema,
  type CloudPoolRuntimeState,
  type CreditCascadeCloudPoolId,
  type CreditCascadeExecutionSide,
  type CreditCascadeTaskKind,
  type CreditCascadeTier,
  type CreditCascadeWaterfallStep,
  type ExhaustedProviderToken,
  type LocalGpuCapabilitiesInput,
  type Tier3LocalGpuHandoffPlan,
  type UserByokDescriptorInput,
  type UserByokProviderId,
} from "./studio-credit-cascade-types";

export const CROSS_MODEL_WORKFLOWS = [
  "episode-directing",
  "dialogue-localization",
  "cut-continuity-qa",
  "promo-storyboard",
] as const;
export type CrossModelWorkflow = (typeof CROSS_MODEL_WORKFLOWS)[number];

export const CROSS_MODEL_STAGE_IDS = [
  "creative-directing",
  "structural-cross-check",
  "visual-eyeflow-audit",
] as const;
export type CrossModelStageId = (typeof CROSS_MODEL_STAGE_IDS)[number];

export const ANTHROPIC_DIRECTING_MODELS = [
  "claude-opus-5-5",
  "claude-fable-5-2",
  "claude-sonnet-5-5",
] as const;
export type AnthropicDirectingModel = (typeof ANTHROPIC_DIRECTING_MODELS)[number];

export const OPENAI_CROSS_CHECK_FLAGSHIP_MODEL = "gpt-5.5-pro";

export const GEMINI_VISION_AUDIT_MODELS = [
  "gemini-3.8-flash",
  "gemini-2.5-pro",
] as const;
export type GeminiVisionAuditModel = (typeof GEMINI_VISION_AUDIT_MODELS)[number];

export const CREDIT_BUCKET_RESET_POLICIES = [
  "daily-free",
  "monthly-expiring",
  "annual-rollover",
  "prepaid-balance",
] as const;
export type CreditBucketResetPolicy = (typeof CREDIT_BUCKET_RESET_POLICIES)[number];

export const CREDIT_BUCKET_UNIT_KINDS = [
  "usd",
  "credits",
  "tokens",
  "requests",
  "neurons",
] as const;
export type CreditBucketUnitKind = (typeof CREDIT_BUCKET_UNIT_KINDS)[number];

export type CreditExpirationRisk =
  | "critical"
  | "elevated"
  | "normal"
  | "preserve"
  | "cutoff-blocked";

export type CrossModelPipelineMode =
  | "full-cross-model-cloud"
  | "hybrid-byok-cloud"
  | "degraded-cloud-cascade"
  | "partial-local-handoff"
  | "tier3-local-gpu-handoff";

export type PromptCachingStrategy =
  | "anthropic-ephemeral"
  | "openai-automatic-prefix"
  | "gemini-context-cache"
  | "local-kv-cache"
  | "none";

export type PromptCacheControlDirective =
  | "ephemeral"
  | "automatic"
  | "context-cache"
  | "none";

export interface CrossModelSharedContextInput {
  readonly storyBibleTokens?: number;
  readonly characterSheetTokens?: number;
  readonly glossaryOrStyleTokens?: number;
  readonly perCutDynamicTokens?: number;
  readonly warmCache?: boolean;
}

export interface CrossModelPipelinePlanInput {
  readonly workflow?: CrossModelWorkflow;
  readonly cutCount?: number;
  readonly targetLanguages?: readonly string[];
  readonly asyncBatchEligible?: boolean;
  readonly sharedContext?: CrossModelSharedContextInput;
  readonly promptCachingEnabled?: boolean;
  readonly preferFableForCreative?: boolean;
  readonly preferGeminiProVision?: boolean;
  readonly userByokProviders?: readonly UserByokProviderId[];
  readonly userByokDescriptors?: readonly UserByokDescriptorInput[];
  readonly preferredServiceOrder?: readonly CreditCascadeCloudPoolId[];
  readonly exhaustedProviders?: readonly ExhaustedProviderToken[];
  readonly exhaustedByokProviders?: readonly UserByokProviderId[];
  readonly allowTrainingProviders?: boolean;
  readonly localGpu?: LocalGpuCapabilitiesInput;
}

export interface CrossModelPipelinePlanOptions {
  readonly env?: EnvLike;
  readonly nowMs?: number;
  readonly runtimeStates?: ReadonlyMap<CreditCascadeCloudPoolId, CloudPoolRuntimeState>;
  readonly cascadeRouter?: StudioCreditCascadeRouter;
}

export interface CrossModelPromptCachingPlan {
  readonly enabled: boolean;
  readonly eligible: boolean;
  readonly providerStrategy: PromptCachingStrategy;
  readonly cacheControl: PromptCacheControlDirective;
  readonly ttlMinutes: number | null;
  readonly sharedPrefixTokens: number;
  readonly perPassDynamicTokens: number;
  readonly passCount: number;
  readonly minCacheableTokens: number;
  readonly cachedReadDiscountPct: number;
  readonly estimatedCachedInputSavingsPct: number;
  readonly estimatedTotalInputSavingsPct: number;
  readonly effectiveInputMultiplier: number;
  readonly cachedArtifactsKo: readonly string[];
  readonly reasonKo: string;
}

export interface CrossModelBatchApiPlan {
  readonly eligible: boolean;
  readonly enabled: boolean;
  readonly discountPct: number;
  readonly batchMultiplier: number;
  readonly turnaroundWindowHours: number | null;
  readonly recommendedJobKind: string;
  readonly reasonKo: string;
}

export interface CrossModelStagePlan {
  readonly stageIndex: 1 | 2 | 3;
  readonly stageId: CrossModelStageId;
  readonly titleKo: string;
  readonly objectiveKo: string;
  readonly cascadeTaskKind: CreditCascadeTaskKind;
  readonly targetProvider: "anthropic" | "openai" | "gemini";
  readonly targetModel: string;
  readonly alternateTargetModels: readonly string[];
  readonly activeTier: CreditCascadeTier;
  readonly executionSide: CreditCascadeExecutionSide;
  readonly resolvedProviderId: string;
  readonly resolvedModel: string;
  readonly resolvedLabelKo: string;
  readonly degradedToFallback: boolean;
  readonly fallbackFromProvider: "anthropic" | "openai" | "gemini" | null;
  readonly fallbackReasonKo: string | null;
  readonly nextFallback: CreditCascadeWaterfallStep | null;
  readonly promptCaching: CrossModelPromptCachingPlan;
  readonly batchApi: CrossModelBatchApiPlan;
  readonly effectiveWorkMultiplier: number;
  readonly localGpuHandoff: Tier3LocalGpuHandoffPlan;
}

export interface CrossModelOptimizerInvariants {
  readonly paidOverageBlocked: true;
  readonly serverLocalhostProhibited: true;
  readonly failClosed: true;
  readonly zeroOverageGuaranteed: true;
  readonly guaranteedZeroOverageKrwLabel: "₩0";
  readonly livePaidCallsExecuted: false;
  readonly secretKeysAcceptedOnServer: false;
  readonly safetyCutoffRatio: number;
}

export interface CrossModelPipelinePlanResult {
  readonly workflow: CrossModelWorkflow;
  readonly workflowLabelKo: string;
  readonly pipelineMode: CrossModelPipelineMode;
  readonly cutCount: number;
  readonly targetLanguages: readonly string[];
  readonly asyncBatchEligible: boolean;
  readonly crossModelDiversityCount: number;
  readonly crossModelDiversityAchieved: boolean;
  readonly allStagesTier3Local: boolean;
  readonly stages: readonly [CrossModelStagePlan, CrossModelStagePlan, CrossModelStagePlan];
  readonly optimizationSummary: {
    readonly sharedPrefixTokens: number;
    readonly estimatedAnthropicCachedSavingsPct: number;
    readonly batchApiDiscountApplied: boolean;
    readonly combinedEffectiveWorkMultiplier: number;
    readonly summaryKo: string;
  };
  readonly localGpuHandoff: {
    readonly activated: boolean;
    readonly executionSide: "client-direct";
    readonly serverLocalhostProhibited: true;
    readonly primaryTextAndVisionPlan: Tier3LocalGpuHandoffPlan;
    readonly mediaComfyUiStandbyPlan: Tier3LocalGpuHandoffPlan;
    readonly clientDirectLanes: readonly ("webgpu" | "ollama" | "comfyui" | "deterministic-local-coach")[];
    readonly noteKo: string;
  };
  readonly invariants: CrossModelOptimizerInvariants;
  readonly utcDay: string;
  readonly nextResetUtcIso: string;
}

export interface CreditBucketInput {
  readonly serviceId: string;
  readonly labelKo?: string;
  readonly provider?: string;
  readonly resetPolicy: CreditBucketResetPolicy;
  readonly unitKind?: CreditBucketUnitKind;
  readonly totalUsdOrUnits: number;
  readonly usedUsdOrUnits: number;
  readonly daysRemainingInCycle: number;
  readonly safetyCutoffRatio?: number;
  readonly supportsBatchApi?: boolean;
  readonly supportsPromptCaching?: boolean;
  readonly promptCacheDiscountPct?: number;
  readonly batchApiDiscountPct?: number;
  readonly monthlyCycleDays?: number;
}

export interface CreditBurnRatePlanInput {
  readonly buckets: readonly CreditBucketInput[];
  readonly episodeBacklogCount?: number;
  readonly cutsPerEpisode?: number;
  readonly targetLanguages?: readonly string[];
  readonly globalSafetyCutoffRatio?: number;
}

export interface CreditBurnRatePlanOptions {
  readonly env?: EnvLike;
  readonly nowMs?: number;
}

export interface CreditBucketEvaluation {
  readonly rank: number;
  readonly serviceId: string;
  readonly labelKo: string;
  readonly provider: string;
  readonly resetPolicy: CreditBucketResetPolicy;
  readonly resetPolicyBand: 1 | 2 | 3 | 4;
  readonly unitKind: CreditBucketUnitKind;
  readonly totalUsdOrUnits: number;
  readonly usedUsdOrUnits: number;
  readonly safetyCutoffRatio: number;
  readonly safeCeilingUsdOrUnits: number;
  readonly reservedSafetyBufferUsdOrUnits: number;
  readonly safeRemainingUsdOrUnits: number;
  readonly rawRemainingUsdOrUnits: number;
  readonly utilizationPct: number;
  readonly safeUtilizationPct: number;
  readonly daysRemainingInCycle: number;
  readonly cutoffBlocked: boolean;
  readonly expirationRisk: CreditExpirationRisk;
  readonly priorityScore: number;
  readonly recommendedDailyBurnUsdOrUnits: number;
  readonly leverage: {
    readonly supportsBatchApi: boolean;
    readonly batchApiDiscountPct: number;
    readonly batchApiMultiplier: number;
    readonly supportsPromptCaching: boolean;
    readonly promptCacheDiscountPct: number;
    readonly promptCacheMultiplier: number;
    readonly effectiveWorkMultiplier: number;
    readonly peakCachedBatchMultiplier: number;
    readonly effectiveWorkValueUsdOrUnits: number;
  };
  readonly strategyKo: string;
}

export interface RecommendedAsyncBatchJob {
  readonly jobId: string;
  readonly jobKind:
    | "episode-multilingual-localization-batch"
    | "story-bible-continuity-audit-batch"
    | "cut-visual-eyeflow-qa-batch"
    | "promo-storyboard-variation-batch"
    | "prepaid-3d-asset-preserve-policy";
  readonly titleKo: string;
  readonly assignedServiceId: string;
  readonly assignedProvider: string;
  readonly resetPolicy: CreditBucketResetPolicy;
  readonly executionMode: "async-batch-24h" | "daily-free-window" | "deferred-preserve";
  readonly usesBatchApi: boolean;
  readonly usesPromptCaching: boolean;
  readonly cacheControl: PromptCacheControlDirective;
  readonly effectiveWorkMultiplier: number;
  readonly allocatedBudgetUsdOrUnits: number;
  readonly unitKind: CreditBucketUnitKind;
  readonly estimatedEquivalentValueUsdOrUnits: number;
  readonly episodeCount: number;
  readonly estimatedCutCount: number;
  readonly targetLanguages: readonly string[];
  readonly rationaleKo: string;
}

export interface CreditBurnRatePlanResult {
  readonly rankedBuckets: readonly CreditBucketEvaluation[];
  readonly burnOrderServiceIds: readonly string[];
  readonly activeBucketCount: number;
  readonly cutoffBlockedBucketCount: number;
  readonly allBucketsCutoffBlocked: boolean;
  readonly zeroOverageFallbackAction: "continue-ranked-cloud-burn" | "tier3-client-local-gpu";
  readonly recommendedBatchJobs: readonly RecommendedAsyncBatchJob[];
  readonly summary: {
    readonly expiringMonthlySafeRemainingUsd: number;
    readonly expiringMonthlyEffectiveWorkValueUsd: number;
    readonly highestLeverageMultiplier: number;
    readonly dailyFreeActiveCount: number;
    readonly monthlyExpiringActiveCount: number;
    readonly annualRolloverActiveCount: number;
    readonly prepaidPreserveCount: number;
    readonly summaryKo: string;
  };
  readonly invariants: CrossModelOptimizerInvariants;
  readonly utcDay: string;
  readonly nextResetUtcIso: string;
}

export const DEFAULT_CUT_COUNT = 24;
export const DEFAULT_STORY_BIBLE_TOKENS = 6_000;
export const DEFAULT_CHARACTER_SHEET_TOKENS = 2_500;
export const DEFAULT_GLOSSARY_OR_STYLE_TOKENS = 1_500;
export const DEFAULT_PER_CUT_DYNAMIC_TOKENS = 800;
export const DEFAULT_SAFETY_CUTOFF_RATIO = 0.9;
export const MIN_SAFETY_CUTOFF_RATIO = 0.5;
export const MAX_SAFETY_CUTOFF_RATIO = 0.95;

// 웹툰 회차 배치의 평균 토큰 구조: 공유 스토리 바이블·캐릭터 시트가 입력의 약 88%, 입력 원가 비중 약 85%
export const REALISTIC_SHARED_PREFIX_SHARE = 0.88;
export const REALISTIC_INPUT_COST_WEIGHT = 0.85;

const SECRET_LIKE_FIELD_PATTERN = /(?:api[_-]?key|secret|token|password|authorization|credential)/iu;
const SECRET_LIKE_VALUE_PATTERN =
  /(?:^|\s)(?:sk-(?:ant|proj|live|test)-[A-Za-z0-9_-]{8,}|AIzaSy[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{12,})/u;
const LANGUAGE_CODE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,4})?$/u;
const SERVICE_ID_PATTERN = /^[a-z0-9][a-z0-9._:-]{1,63}$/iu;

const CrossModelSharedContextSchema = z
  .object({
    storyBibleTokens: z.number().int().min(0).max(200_000).optional(),
    characterSheetTokens: z.number().int().min(0).max(100_000).optional(),
    glossaryOrStyleTokens: z.number().int().min(0).max(100_000).optional(),
    perCutDynamicTokens: z.number().int().min(100).max(50_000).optional(),
    warmCache: z.boolean().optional(),
  })
  .strict();

export const StudioCrossModelPipelinePlanSchema = z
  .object({
    workflow: z.enum(CROSS_MODEL_WORKFLOWS).default("episode-directing"),
    cutCount: z.number().int().min(1).max(200).optional(),
    targetLanguages: z
      .array(z.string().trim().regex(LANGUAGE_CODE_PATTERN, "언어 코드는 ko, en, ja 같은 BCP-47 형식이어야 해요."))
      .min(1)
      .max(12)
      .optional(),
    asyncBatchEligible: z.boolean().optional(),
    sharedContext: CrossModelSharedContextSchema.optional(),
    promptCachingEnabled: z.boolean().optional(),
    preferFableForCreative: z.boolean().optional(),
    preferGeminiProVision: z.boolean().optional(),
    userByokProviders: z
      .array(z.enum(USER_BYOK_PROVIDER_IDS))
      .max(USER_BYOK_PROVIDER_IDS.length)
      .optional(),
    userByokDescriptors: z
      .array(UserByokDescriptorSchema)
      .max(USER_BYOK_PROVIDER_IDS.length)
      .optional(),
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
    if (
      value.userByokProviders
      && new Set(value.userByokProviders).size !== value.userByokProviders.length
    ) {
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

export class StudioCrossModelPipelinePlanDto extends createZodDto(
  StudioCrossModelPipelinePlanSchema,
) {}

const CreditBucketInputSchema = z
  .object({
    serviceId: z
      .string()
      .trim()
      .regex(SERVICE_ID_PATTERN, "서비스 식별자는 영문·숫자·하이픈·밑줄(2~64자)로 입력해 주세요."),
    labelKo: z.string().trim().min(1).max(120).optional(),
    provider: z.string().trim().min(1).max(40).optional(),
    resetPolicy: z.enum(CREDIT_BUCKET_RESET_POLICIES),
    unitKind: z.enum(CREDIT_BUCKET_UNIT_KINDS).optional(),
    totalUsdOrUnits: z.number().finite().min(0).max(1_000_000_000),
    usedUsdOrUnits: z.number().finite().min(0).max(1_000_000_000),
    daysRemainingInCycle: z.number().finite().min(0).max(3_650),
    safetyCutoffRatio: z
      .number()
      .finite()
      .min(MIN_SAFETY_CUTOFF_RATIO, "안전 차단선(safetyCutoffRatio)은 0.50 이상 0.95 이하로 설정해야 해요.")
      .max(MAX_SAFETY_CUTOFF_RATIO, "초과 과금 ₩0 보장을 위해 safetyCutoffRatio는 0.95를 넘길 수 없어요.")
      .optional(),
    supportsBatchApi: z.boolean().optional(),
    supportsPromptCaching: z.boolean().optional(),
    promptCacheDiscountPct: z.number().finite().min(0).max(90).optional(),
    batchApiDiscountPct: z.number().finite().min(0).max(75).optional(),
    monthlyCycleDays: z.number().int().min(1).max(366).optional(),
  })
  .strict();

export const StudioCreditBurnRatePlanSchema = z
  .object({
    buckets: z.array(CreditBucketInputSchema).max(50),
    episodeBacklogCount: z.number().int().min(1).max(200).optional(),
    cutsPerEpisode: z.number().int().min(1).max(200).optional(),
    targetLanguages: z
      .array(z.string().trim().regex(LANGUAGE_CODE_PATTERN, "언어 코드는 ko, en, ja 같은 BCP-47 형식이어야 해요."))
      .min(1)
      .max(12)
      .optional(),
    globalSafetyCutoffRatio: z
      .number()
      .finite()
      .min(MIN_SAFETY_CUTOFF_RATIO)
      .max(MAX_SAFETY_CUTOFF_RATIO, "전역 안전 차단선(globalSafetyCutoffRatio)은 0.95를 넘길 수 없어요.")
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    for (let index = 0; index < value.buckets.length; index += 1) {
      const bucket = value.buckets[index];
      if (!bucket) continue;
      const key = bucket.serviceId.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["buckets", index, "serviceId"],
          message: `중복된 크레딧 버킷 식별자(${bucket.serviceId})가 있어요.`,
        });
        break;
      }
      seen.add(key);
    }
  });

export class StudioCreditBurnRatePlanDto extends createZodDto(StudioCreditBurnRatePlanSchema) {}

function containsSecretLikeStringValue(raw: unknown, depth = 0): boolean {
  if (depth > 6 || raw === null || raw === undefined) return false;
  if (typeof raw === "string") return SECRET_LIKE_VALUE_PATTERN.test(raw);
  if (Array.isArray(raw)) {
    return raw.some((item) => containsSecretLikeStringValue(item, depth + 1));
  }
  if (typeof raw === "object") {
    for (const value of Object.values(raw as Record<string, unknown>)) {
      if (containsSecretLikeStringValue(value, depth + 1)) return true;
    }
  }
  return false;
}

function hasUnrecognizedSecretKey(issues: readonly z.ZodIssue[]): boolean {
  return issues.some(
    (issue) =>
      issue.code === "unrecognized_keys"
      && issue.keys.some((key) => SECRET_LIKE_FIELD_PATTERN.test(key)),
  );
}

/** 교차 모델 파이프라인 플래너 입력 경계 검증. 비밀 키·토큰 필드가 섞이면 즉시 400 차단한다. */
export function validateCrossModelPipelinePlanInput(raw: unknown): CrossModelPipelinePlanInput {
  if (containsSecretLikeStringValue(raw)) {
    throw new BadRequestException({
      code: "CROSS_MODEL_SECRET_REJECTED",
      message: "API 키나 비밀 토큰 값은 교차 모델 플래너에 보낼 수 없어요. 공급자 식별자만 전달해 주세요.",
    });
  }
  const parsed = StudioCrossModelPipelinePlanSchema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;

  if (hasUnrecognizedSecretKey(parsed.error.issues)) {
    throw new BadRequestException({
      code: "CROSS_MODEL_SECRET_REJECTED",
      message: "API 키나 비밀 토큰 필드는 교차 모델 플래너에 보낼 수 없어요. 공급자 식별자만 전달해 주세요.",
    });
  }

  const firstIssue = parsed.error.issues[0];
  throw new BadRequestException({
    code: "CROSS_MODEL_PIPELINE_INVALID_INPUT",
    message: firstIssue?.message ?? "교차 모델 파이프라인 요청 형식을 확인해 주세요.",
  });
}

/** 만료 인지 크레딧 소진 계획 입력 경계 검증. 비밀 키·토큰 필드와 95% 초과 안전선을 차단한다. */
export function validateCreditBurnRatePlanInput(raw: unknown): CreditBurnRatePlanInput {
  if (containsSecretLikeStringValue(raw)) {
    throw new BadRequestException({
      code: "BURN_RATE_SECRET_REJECTED",
      message: "API 키나 비밀 토큰 값은 크레딧 소진 최적화 플래너에 보낼 수 없어요.",
    });
  }
  const parsed = StudioCreditBurnRatePlanSchema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;

  if (hasUnrecognizedSecretKey(parsed.error.issues)) {
    throw new BadRequestException({
      code: "BURN_RATE_SECRET_REJECTED",
      message: "API 키나 비밀 토큰 필드는 크레딧 소진 최적화 플래너에 보낼 수 없어요.",
    });
  }

  const firstIssue = parsed.error.issues[0];
  throw new BadRequestException({
    code: "BURN_RATE_INVALID_INPUT",
    message: firstIssue?.message ?? "크레딧 소진 계획 요청 형식을 확인해 주세요.",
  });
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function clampSafetyCutoff(raw: number | undefined, fallback: number): number {
  const candidate = typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
  return Math.min(MAX_SAFETY_CUTOFF_RATIO, Math.max(MIN_SAFETY_CUTOFF_RATIO, candidate));
}

export function uniqueOrderedLanguages(
  raw: readonly string[] | undefined,
  fallback: readonly string[],
): readonly string[] {
  const source = raw?.length ? raw : fallback;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const lang of source) {
    const trimmed = lang.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out.length > 0 ? out : fallback;
}
