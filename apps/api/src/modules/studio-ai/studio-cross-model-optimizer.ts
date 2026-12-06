import { Inject, Injectable, Optional } from "@nestjs/common";

import { computeCreditBurnRatePlan } from "./studio-credit-burn-rate";
import { StudioCreditCascadeRouter } from "./studio-credit-cascade-router";
import { computePromptCachingMetrics } from "./studio-cross-model-caching";
import { planCrossModelDirectingPipeline } from "./studio-cross-model-pipeline";
import {
  ANTHROPIC_DIRECTING_MODELS,
  CREDIT_BUCKET_RESET_POLICIES,
  CREDIT_BUCKET_UNIT_KINDS,
  CROSS_MODEL_STAGE_IDS,
  CROSS_MODEL_WORKFLOWS,
  GEMINI_VISION_AUDIT_MODELS,
  OPENAI_CROSS_CHECK_FLAGSHIP_MODEL,
  StudioCreditBurnRatePlanDto,
  StudioCreditBurnRatePlanSchema,
  StudioCrossModelPipelinePlanDto,
  StudioCrossModelPipelinePlanSchema,
  validateCreditBurnRatePlanInput,
  validateCrossModelPipelinePlanInput,
  type AnthropicDirectingModel,
  type CreditBucketEvaluation,
  type CreditBucketInput,
  type CreditBucketResetPolicy,
  type CreditBucketUnitKind,
  type CreditBurnRatePlanInput,
  type CreditBurnRatePlanOptions,
  type CreditBurnRatePlanResult,
  type CreditExpirationRisk,
  type CrossModelBatchApiPlan,
  type CrossModelOptimizerInvariants,
  type CrossModelPipelineMode,
  type CrossModelPipelinePlanInput,
  type CrossModelPipelinePlanOptions,
  type CrossModelPipelinePlanResult,
  type CrossModelPromptCachingPlan,
  type CrossModelSharedContextInput,
  type CrossModelStageId,
  type CrossModelStagePlan,
  type CrossModelWorkflow,
  type GeminiVisionAuditModel,
  type PromptCacheControlDirective,
  type PromptCachingStrategy,
  type RecommendedAsyncBatchJob,
} from "./studio-cross-model-types";

export {
  ANTHROPIC_DIRECTING_MODELS,
  computeCreditBurnRatePlan,
  computePromptCachingMetrics,
  CREDIT_BUCKET_RESET_POLICIES,
  CREDIT_BUCKET_UNIT_KINDS,
  CROSS_MODEL_STAGE_IDS,
  CROSS_MODEL_WORKFLOWS,
  GEMINI_VISION_AUDIT_MODELS,
  OPENAI_CROSS_CHECK_FLAGSHIP_MODEL,
  planCrossModelDirectingPipeline,
  StudioCreditBurnRatePlanDto,
  StudioCreditBurnRatePlanSchema,
  StudioCrossModelPipelinePlanDto,
  StudioCrossModelPipelinePlanSchema,
  validateCreditBurnRatePlanInput,
  validateCrossModelPipelinePlanInput,
  type AnthropicDirectingModel,
  type CreditBucketEvaluation,
  type CreditBucketInput,
  type CreditBucketResetPolicy,
  type CreditBucketUnitKind,
  type CreditBurnRatePlanInput,
  type CreditBurnRatePlanOptions,
  type CreditBurnRatePlanResult,
  type CreditExpirationRisk,
  type CrossModelBatchApiPlan,
  type CrossModelOptimizerInvariants,
  type CrossModelPipelineMode,
  type CrossModelPipelinePlanInput,
  type CrossModelPipelinePlanOptions,
  type CrossModelPipelinePlanResult,
  type CrossModelPromptCachingPlan,
  type CrossModelSharedContextInput,
  type CrossModelStageId,
  type CrossModelStagePlan,
  type CrossModelWorkflow,
  type GeminiVisionAuditModel,
  type PromptCacheControlDirective,
  type PromptCachingStrategy,
  type RecommendedAsyncBatchJob,
};

/**
 * 교차 모델 연출 파이프라인 · 프롬프트 캐싱/Batch API 배수 · 만료 인지 크레딧 소진 최적화 서비스.
 *
 * `StudioCreditCascadeRouter`의 실시간 소진 원장을 공유해 ₩0 초과 과금 차단과
 * Tier 3 클라이언트 로컬 GPU 안전 핸드오프를 일관되게 보장한다.
 */
@Injectable()
export class StudioCrossModelOptimizer {
  private readonly fallbackCascadeRouter = new StudioCreditCascadeRouter();

  constructor(
    @Optional()
    @Inject(StudioCreditCascadeRouter)
    private readonly cascadeRouter?: StudioCreditCascadeRouter,
  ) {}

  private resolveCascadeRouter(): StudioCreditCascadeRouter {
    return this.cascadeRouter ?? this.fallbackCascadeRouter;
  }

  planCrossModelDirectingPipeline(
    input: CrossModelPipelinePlanInput = {},
    options: Omit<CrossModelPipelinePlanOptions, "cascadeRouter"> = {},
  ): CrossModelPipelinePlanResult {
    return planCrossModelDirectingPipeline(input, {
      ...options,
      cascadeRouter: this.resolveCascadeRouter(),
    });
  }

  computeCreditBurnRatePlan(
    input: CreditBurnRatePlanInput,
    options: CreditBurnRatePlanOptions = {},
  ): CreditBurnRatePlanResult {
    return computeCreditBurnRatePlan(input, options);
  }
}
