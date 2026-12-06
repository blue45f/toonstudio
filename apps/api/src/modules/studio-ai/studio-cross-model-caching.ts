import type { CreditCascadeTier } from "./studio-credit-cascade-types";
import {
  OPENAI_CROSS_CHECK_FLAGSHIP_MODEL,
  REALISTIC_INPUT_COST_WEIGHT,
  round1,
  round2,
  type CrossModelBatchApiPlan,
  type CrossModelPromptCachingPlan,
  type PromptCacheControlDirective,
  type PromptCachingStrategy,
} from "./studio-cross-model-types";

/**
 * 공급자별 프롬프트 캐싱 절감률과 유효 입력 배수를 결정론적으로 계산한다.
 * Anthropic은 `cacheControl: "ephemeral"`(읽기 90% 할인·쓰기 1.25배), OpenAI는 자동 접두사 캐싱,
 * Gemini는 컨텍스트 캐싱(75% 할인)을 반영한다.
 */
export function computePromptCachingMetrics(params: {
  readonly providerId: string;
  readonly tier: CreditCascadeTier;
  readonly resolvedModel: string;
  readonly promptCachingEnabled: boolean;
  readonly sharedPrefixTokens: number;
  readonly perPassDynamicTokens: number;
  readonly passCount: number;
  readonly warmCache: boolean;
  readonly cachedArtifactsKo: readonly string[];
}): CrossModelPromptCachingPlan {
  const {
    providerId,
    tier,
    resolvedModel,
    promptCachingEnabled,
    sharedPrefixTokens,
    perPassDynamicTokens,
    passCount,
    warmCache,
    cachedArtifactsKo,
  } = params;

  if (tier === "tier3-local-gpu") {
    const isGpuRuntime = providerId === "webgpu-browser" || providerId === "ollama-local-gpu";
    return {
      enabled: false,
      eligible: false,
      providerStrategy: isGpuRuntime ? "local-kv-cache" : "none",
      cacheControl: "none",
      ttlMinutes: null,
      sharedPrefixTokens,
      perPassDynamicTokens,
      passCount,
      minCacheableTokens: 0,
      cachedReadDiscountPct: 0,
      estimatedCachedInputSavingsPct: 0,
      estimatedTotalInputSavingsPct: 0,
      effectiveInputMultiplier: 1,
      cachedArtifactsKo,
      reasonKo: isGpuRuntime
        ? "클라이언트 로컬 GPU 경로는 과금 없이 기기 KV 캐시로 공통 컨텍스트 지연만 줄여요."
        : "로컬 결정론적 코치 경로는 ₩0 무과금으로 즉시 동작해요.",
    };
  }

  let providerStrategy: PromptCachingStrategy = "none";
  let cacheControl: PromptCacheControlDirective = "none";
  let ttlMinutes: number | null = null;
  let minCacheableTokens = 0;
  let cachedReadDiscountPct = 0;
  let writeCostMultiplier = 1;

  if (providerId === "anthropic") {
    providerStrategy = "anthropic-ephemeral";
    cacheControl = "ephemeral";
    ttlMinutes = 5;
    minCacheableTokens = resolvedModel === "claude-opus-5-5" ? 2_048 : 1_024;
    cachedReadDiscountPct = 90;
    writeCostMultiplier = 1.25;
  } else if (providerId === "openai") {
    providerStrategy = "openai-automatic-prefix";
    cacheControl = "automatic";
    ttlMinutes = 10;
    minCacheableTokens = 1_024;
    cachedReadDiscountPct = resolvedModel === OPENAI_CROSS_CHECK_FLAGSHIP_MODEL ? 75 : 50;
    writeCostMultiplier = 1;
  } else if (providerId === "gemini") {
    providerStrategy = "gemini-context-cache";
    cacheControl = "context-cache";
    ttlMinutes = 60;
    minCacheableTokens = 2_048;
    cachedReadDiscountPct = 75;
    writeCostMultiplier = 1;
  }

  if (providerStrategy === "none") {
    return {
      enabled: false,
      eligible: false,
      providerStrategy: "none",
      cacheControl: "none",
      ttlMinutes: null,
      sharedPrefixTokens,
      perPassDynamicTokens,
      passCount,
      minCacheableTokens: 0,
      cachedReadDiscountPct: 0,
      estimatedCachedInputSavingsPct: 0,
      estimatedTotalInputSavingsPct: 0,
      effectiveInputMultiplier: 1,
      cachedArtifactsKo,
      reasonKo: "현재 페일오버 무료 풀은 전용 프롬프트 캐싱 과금 할인이 없으며 ₩0 무료 한도 안에서 실행해요.",
    };
  }

  if (!promptCachingEnabled) {
    return {
      enabled: false,
      eligible: false,
      providerStrategy,
      cacheControl: "none",
      ttlMinutes,
      sharedPrefixTokens,
      perPassDynamicTokens,
      passCount,
      minCacheableTokens,
      cachedReadDiscountPct,
      estimatedCachedInputSavingsPct: 0,
      estimatedTotalInputSavingsPct: 0,
      effectiveInputMultiplier: 1,
      cachedArtifactsKo,
      reasonKo: "요청 설정에서 프롬프트 캐싱이 꺼져 있어 비캐시 기준으로 계산했어요.",
    };
  }

  if (sharedPrefixTokens < minCacheableTokens) {
    return {
      enabled: false,
      eligible: false,
      providerStrategy,
      cacheControl,
      ttlMinutes,
      sharedPrefixTokens,
      perPassDynamicTokens,
      passCount,
      minCacheableTokens,
      cachedReadDiscountPct,
      estimatedCachedInputSavingsPct: 0,
      estimatedTotalInputSavingsPct: 0,
      effectiveInputMultiplier: 1,
      cachedArtifactsKo,
      reasonKo: `공유 컨텍스트(${sharedPrefixTokens.toLocaleString("en-US")} 토큰)가 최소 캐시 임계값(${minCacheableTokens.toLocaleString("en-US")} 토큰)보다 작아 캐시 적중 이득이 없어요.`,
    };
  }

  if (passCount < 2 && !warmCache) {
    return {
      enabled: false,
      eligible: false,
      providerStrategy,
      cacheControl,
      ttlMinutes,
      sharedPrefixTokens,
      perPassDynamicTokens,
      passCount,
      minCacheableTokens,
      cachedReadDiscountPct,
      estimatedCachedInputSavingsPct: 0,
      estimatedTotalInputSavingsPct: 0,
      effectiveInputMultiplier: 1,
      cachedArtifactsKo,
      reasonKo: "단발 1회 호출(콜드 캐시)은 캐시 쓰기 이점이 없어 2컷 이상 연속 회차 작업부터 캐싱을 켜는 편이 유리해요.",
    };
  }

  const readFactor = 1 - cachedReadDiscountPct / 100;
  const uncachedSharedUnits = passCount * sharedPrefixTokens;
  const cachedSharedUnits = warmCache
    ? passCount * sharedPrefixTokens * readFactor
    : sharedPrefixTokens * writeCostMultiplier + Math.max(0, passCount - 1) * sharedPrefixTokens * readFactor;

  const estimatedCachedInputSavingsPct = uncachedSharedUnits > 0
    ? Math.max(0, round1((1 - cachedSharedUnits / uncachedSharedUnits) * 100))
    : 0;

  const uncachedTotalInput = passCount * (sharedPrefixTokens + perPassDynamicTokens);
  const cachedTotalInput = cachedSharedUnits + passCount * perPassDynamicTokens;
  const estimatedTotalInputSavingsPct = uncachedTotalInput > 0
    ? Math.max(0, round1((1 - cachedTotalInput / uncachedTotalInput) * 100))
    : 0;
  const effectiveInputMultiplier = cachedTotalInput > 0
    ? round2(Math.max(1, uncachedTotalInput / cachedTotalInput))
    : 1;

  const reasonKo = providerId === "anthropic"
    ? `Anthropic 임시 캐시(cacheControl: "ephemeral")로 공유 스토리 바이블·캐릭터 시트 입력 비용을 약 ${estimatedCachedInputSavingsPct}% 절감해요.`
    : providerId === "openai"
      ? `OpenAI 접두사 프롬프트 캐싱으로 반복 공유 입력 비용을 약 ${estimatedCachedInputSavingsPct}% 절감해요.`
      : `Google Gemini 컨텍스트 캐싱으로 공통 검수 기준 입력 비용을 약 ${estimatedCachedInputSavingsPct}% 절감해요.`;

  return {
    enabled: true,
    eligible: true,
    providerStrategy,
    cacheControl,
    ttlMinutes,
    sharedPrefixTokens,
    perPassDynamicTokens,
    passCount,
    minCacheableTokens,
    cachedReadDiscountPct,
    estimatedCachedInputSavingsPct,
    estimatedTotalInputSavingsPct,
    effectiveInputMultiplier,
    cachedArtifactsKo,
    reasonKo,
  };
}

export function buildStageBatchApiPlan(params: {
  readonly providerId: string;
  readonly tier: CreditCascadeTier;
  readonly asyncBatchEligible: boolean;
  readonly recommendedJobKind: string;
}): CrossModelBatchApiPlan {
  const { providerId, tier, asyncBatchEligible, recommendedJobKind } = params;

  if (tier === "tier3-local-gpu") {
    return {
      eligible: false,
      enabled: false,
      discountPct: 0,
      batchMultiplier: 1,
      turnaroundWindowHours: null,
      recommendedJobKind,
      reasonKo: "로컬 GPU 직접 실행은 외부 클라우드 Batch API를 호출하지 않고 기기에서 바로 처리해요.",
    };
  }

  const providerSupportsBatch =
    providerId === "openai" || providerId === "anthropic" || providerId === "gemini";

  if (!providerSupportsBatch) {
    return {
      eligible: false,
      enabled: false,
      discountPct: 0,
      batchMultiplier: 1,
      turnaroundWindowHours: null,
      recommendedJobKind,
      reasonKo: "현재 페일오버 무료 풀은 Batch API 50% 할인 대상이 아니며 일일 무료 한도 내에서 순차 처리해요.",
    };
  }

  if (!asyncBatchEligible) {
    return {
      eligible: true,
      enabled: false,
      discountPct: 0,
      batchMultiplier: 1,
      turnaroundWindowHours: null,
      recommendedJobKind,
      reasonKo: "실시간 대화형 작업으로 설정되어 즉시 응답 모드로 실행해요. 비동기 회차 작업으로 전환하면 Batch API 50% 할인을 받을 수 있어요.",
    };
  }

  return {
    eligible: true,
    enabled: true,
    discountPct: 50,
    batchMultiplier: 2,
    turnaroundWindowHours: 24,
    recommendedJobKind,
    reasonKo: "비동기 회차 배치 작업(24시간 창)에 Batch API 50% 할인을 적용해 동일 크레딧으로 2배 분량을 처리해요.",
  };
}

export function computeStageEffectiveMultiplier(
  promptCaching: CrossModelPromptCachingPlan,
  batchApi: CrossModelBatchApiPlan,
): number {
  const inputCostFactor = 1 / Math.max(1, promptCaching.effectiveInputMultiplier);
  const blendedCacheFactor =
    REALISTIC_INPUT_COST_WEIGHT * inputCostFactor + (1 - REALISTIC_INPUT_COST_WEIGHT);
  const batchFactor = batchApi.enabled ? 1 - batchApi.discountPct / 100 : 1;
  const totalCostFactor = Math.max(0.05, blendedCacheFactor * batchFactor);
  return round2(1 / totalCostFactor);
}
