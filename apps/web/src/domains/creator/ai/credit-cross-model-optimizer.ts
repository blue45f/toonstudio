/**
 * 3모델 교차 연출 파이프라인 · 프롬프트 캐싱/배치 API 배율 · 만료 인지 소진 우선순위 정책.
 *
 * - 3모델 교차 연출: Anthropic(연출·감정선·대사) → OpenAI(구조·컷 타이밍·다국어 검수) → Google Vision(시선·말풍선 시각 검수)
 * - 실시간 폴백: 2순위 서비스가 한도·차단선으로 소진되면 사용 가능한 다음 2순위 풀 또는 3순위 로컬 GPU(₩0)로 자동 대체
 * - 비용 배율: 기본(1x) → 배치 API(2x) → 프롬프트 캐싱(2x~5x) → 캐싱+배치 결합(4x~10x)
 * - 만료 인지 소진 순서: 일일 리셋 무료 풀 → 월말 만료 구독 크레딧 → 12개월 유효 크레딧 → 선불 보유 크레딧 → 로컬 AI·GPU 폴백
 */

import {
  CREDIT_CASCADE_SERVICES,
  LOCAL_GPU_TIER_PROFILES,
  isTier2ServiceAvailable,
  resolveThreeTierExecutionPlan,
  type CreditCascadeExecutionPlan,
  type CreditCascadeServiceId,
  type CreditCascadeState,
  type CreditCascadeTierNumber,
  type LocalGpuTierProfile,
} from "./credit-cascade-policy";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type CrossModelWorkflowPresetId =
  | "episode-directing"
  | "dialogue-localization"
  | "cut-continuity-qa";

export type CrossModelStageOrder = 1 | 2 | 3;

export type CrossModelStageRouteStatus =
  | "primary"
  | "tier2-fallback"
  | "tier3-local-gpu";

export type BurnRateBucketId =
  | "daily-free-pool"
  | "monthly-expiring-subscription"
  | "annual-credit-pool"
  | "prepaid-retained-credit"
  | "local-gpu-fallback";

export type BurnRateUrgency =
  | "daily-reset"
  | "expiring-soon"
  | "scheduled"
  | "non-expiring"
  | "zero-cost-local";

export type BurnRatePoolAvailability =
  | "active"
  | "available"
  | "partial"
  | "exhausted"
  | "standby";

export interface CrossModelStageSpec {
  readonly stageOrder: CrossModelStageOrder;
  readonly id: string;
  readonly roleTitleKo: string;
  readonly primaryServiceId: CreditCascadeServiceId;
  readonly primaryModelId: string;
  readonly secondaryModelId: string;
  readonly purposeKo: string;
  readonly optimizationTagKo: string;
  readonly supportsPromptCaching: boolean;
  readonly supportsBatchApi: boolean;
}

export interface CrossModelWorkflowPreset {
  readonly id: CrossModelWorkflowPresetId;
  readonly labelKo: string;
  readonly shortBadgeKo: string;
  readonly summaryKo: string;
  readonly typicalBlendedCacheSavings: number;
  readonly stages: readonly [
    CrossModelStageSpec,
    CrossModelStageSpec,
    CrossModelStageSpec,
  ];
}

export interface ResolvedCrossModelStage {
  readonly spec: CrossModelStageSpec;
  readonly routeStatus: CrossModelStageRouteStatus;
  readonly resolvedTier: CreditCascadeTierNumber;
  readonly resolvedServiceId: CreditCascadeServiceId | null;
  readonly resolvedLocalProfile: LocalGpuTierProfile | null;
  readonly resolvedProviderLabelKo: string;
  readonly resolvedModelId: string;
  readonly alternateModelId: string | null;
  readonly substitutedFromServiceId: CreditCascadeServiceId | null;
  readonly substitutedFromLabelKo: string | null;
  readonly statusLabelKo: string;
  readonly substitutionReasonKo: string | null;
}

export interface ResolvedCrossModelPipeline {
  readonly preset: CrossModelWorkflowPreset;
  readonly stages: readonly [
    ResolvedCrossModelStage,
    ResolvedCrossModelStage,
    ResolvedCrossModelStage,
  ];
  readonly primaryActiveCount: number;
  readonly substitutedCount: number;
  readonly localFallbackCount: number;
  readonly allLocalFallback: boolean;
  readonly tier1ByokPriorityActive: boolean;
  readonly zeroPaidOverageEnforced: boolean;
  readonly summaryBadgeKo: string;
}

export interface CreditMultiplierOptions {
  readonly promptCachingEnabled: boolean;
  readonly batchApiEnabled: boolean;
  readonly presetId?: CrossModelWorkflowPresetId;
}

export interface CrossModelMultiplierSummary {
  readonly promptCachingEnabled: boolean;
  readonly batchApiEnabled: boolean;
  readonly effectiveMultiplier: number;
  readonly minMultiplier: number;
  readonly maxMultiplier: number;
  readonly rangeLabelKo: string;
  readonly effectiveLabelKo: string;
  readonly costReductionPercent: number;
  readonly baseCutsBudget: number;
  readonly estimatedCutsPerBaseBudget: number;
  readonly headlineKo: string;
  readonly detailKo: string;
}

export interface BurnRateBucketSpec {
  readonly id: BurnRateBucketId;
  readonly priorityRank: 1 | 2 | 3 | 4 | 5;
  readonly labelKo: string;
  readonly providersKo: string;
  readonly expiryPolicyKo: string;
  readonly rolloverAllowed: boolean;
  readonly defaultDaysRemaining: number | null;
  readonly linkedServiceIds: readonly CreditCascadeServiceId[];
}

export interface ResolvedBurnRateBucket {
  readonly id: BurnRateBucketId;
  readonly priorityRank: 1 | 2 | 3 | 4 | 5;
  readonly labelKo: string;
  readonly providersKo: string;
  readonly expiryPolicyKo: string;
  readonly rolloverAllowed: boolean;
  readonly daysRemaining: number | null;
  readonly isExpiringSoon: boolean;
  readonly urgency: BurnRateUrgency;
  readonly expiryBadgeKo: string;
  readonly poolAvailability: BurnRatePoolAvailability;
  readonly poolStatusLabelKo: string;
}

export interface ResolveBurnRatePriorityInput {
  readonly cascadeState?: CreditCascadeState;
  readonly referenceDate?: Date;
  readonly daysRemainingOverrides?: Partial<Record<BurnRateBucketId, number | null>>;
  readonly expiringThresholdDays?: number;
}

export interface ResolvedBurnRateQueue {
  readonly buckets: readonly [
    ResolvedBurnRateBucket,
    ResolvedBurnRateBucket,
    ResolvedBurnRateBucket,
    ResolvedBurnRateBucket,
    ResolvedBurnRateBucket,
  ];
  readonly expiringSoonBuckets: readonly ResolvedBurnRateBucket[];
  readonly expiringSoonCount: number;
  readonly thresholdDays: number;
  readonly alertMessageKo: string | null;
}

export const EXPIRING_SOON_THRESHOLD_DAYS = 7;
export const BASE_CUTS_BUDGET_UNIT = 10;

export const CROSS_MODEL_WORKFLOW_PRESET_ORDER: readonly CrossModelWorkflowPresetId[] = Object.freeze([
  "episode-directing",
  "dialogue-localization",
  "cut-continuity-qa",
]);

export const CROSS_MODEL_WORKFLOW_PRESETS: Readonly<Record<CrossModelWorkflowPresetId, CrossModelWorkflowPreset>> = Object.freeze({
  "episode-directing": Object.freeze({
    id: "episode-directing",
    labelKo: "회차 연출",
    shortBadgeKo: "감정선 · 컷 · 시선",
    summaryKo: "감정선 대사, 컷 타이밍 설계, 시선 유도 시각 검수를 3개 강점 모델로 나눠 교차 검증해요.",
    typicalBlendedCacheSavings: 0.72,
    stages: Object.freeze([
      Object.freeze({
        stageOrder: 1 as const,
        id: "directing-emotion-dialogue",
        roleTitleKo: "연출 · 감정선 · 대사",
        primaryServiceId: "anthropic-claude" as const,
        primaryModelId: "claude-opus-5-5",
        secondaryModelId: "claude-fable-5-2",
        purposeKo: "인물 감정선, 회차 훅, 자연스러운 한국어 대사 리듬을 다듬어요.",
        optimizationTagKo: "프롬프트 캐싱 최대 90% 절감",
        supportsPromptCaching: true,
        supportsBatchApi: true,
      }),
      Object.freeze({
        stageOrder: 2 as const,
        id: "directing-cut-timing",
        roleTitleKo: "구조 · 컷 타이밍 · 다국어 검수",
        primaryServiceId: "openai-gpt" as const,
        primaryModelId: "gpt-5.5-pro",
        secondaryModelId: "gpt-4.1",
        purposeKo: "세로 스크롤 컷 분할, 호흡 간격, 대사량 균형을 구조화해 점검해요.",
        optimizationTagKo: "배치 API 50% 절감",
        supportsPromptCaching: true,
        supportsBatchApi: true,
      }),
      Object.freeze({
        stageOrder: 3 as const,
        id: "directing-vision-flow",
        roleTitleKo: "시선 유도 · 말풍선 가림 시각 검수",
        primaryServiceId: "google-gemini" as const,
        primaryModelId: "gemini-3.8-flash",
        secondaryModelId: "gemini-2.5-pro",
        purposeKo: "렌더된 컷 이미지를 보고 시선 흐름과 말풍선 가림 구간을 바로 짚어내요.",
        optimizationTagKo: "시각 검수 · 12개월 크레딧 우선 보존",
        supportsPromptCaching: true,
        supportsBatchApi: true,
      }),
    ] as const),
  }),
  "dialogue-localization": Object.freeze({
    id: "dialogue-localization",
    labelKo: "다국어 식자",
    shortBadgeKo: "말투 · 일괄 검수 · 말풍선",
    summaryKo: "캐릭터 말투 번역, 다국어 길이·용어 배치 검수, 말풍선 넘침 시각 확인을 한 번에 묶어요.",
    typicalBlendedCacheSavings: 0.75,
    stages: Object.freeze([
      Object.freeze({
        stageOrder: 1 as const,
        id: "localization-voice-draft",
        roleTitleKo: "캐릭터 말투 · 감정 각색",
        primaryServiceId: "anthropic-claude" as const,
        primaryModelId: "claude-fable-5-2",
        secondaryModelId: "claude-opus-5-5",
        purposeKo: "작품 용어집과 말투 시트를 캐시에 고정해 인물별 어조를 일관되게 옮겨요.",
        optimizationTagKo: "프롬프트 캐싱 최대 90% 절감",
        supportsPromptCaching: true,
        supportsBatchApi: true,
      }),
      Object.freeze({
        stageOrder: 2 as const,
        id: "localization-batch-qa",
        roleTitleKo: "다국어 용어 · 줄바꿈 배치 검수",
        primaryServiceId: "openai-gpt" as const,
        primaryModelId: "gpt-5.5-pro",
        secondaryModelId: "gpt-4.1",
        purposeKo: "회차 전체 식자 텍스트를 배치로 보내 오역·존칭 불일치·글자 수 초과를 걸러요.",
        optimizationTagKo: "배치 API 50% 절감",
        supportsPromptCaching: true,
        supportsBatchApi: true,
      }),
      Object.freeze({
        stageOrder: 3 as const,
        id: "localization-bubble-vision",
        roleTitleKo: "말풍선 가림 · 식자 가독성 검수",
        primaryServiceId: "google-gemini" as const,
        primaryModelId: "gemini-3.8-flash",
        secondaryModelId: "gemini-2.5-pro",
        purposeKo: "번역 식자가 말풍선 밖으로 넘치거나 표정을 가리는 컷을 시각적으로 찾아내요.",
        optimizationTagKo: "멀티모달 시각 검수",
        supportsPromptCaching: true,
        supportsBatchApi: true,
      }),
    ] as const),
  }),
  "cut-continuity-qa": Object.freeze({
    id: "cut-continuity-qa",
    labelKo: "컷 연속성 검수",
    shortBadgeKo: "복선 · 시간선 · 작화 일관성",
    summaryKo: "대사 복선, 컷 순서·시간선 오류, 의상·소품·말풍선 가림을 단계별로 대조해요.",
    typicalBlendedCacheSavings: 0.68,
    stages: Object.freeze([
      Object.freeze({
        stageOrder: 1 as const,
        id: "continuity-lore-check",
        roleTitleKo: "복선 · 감정 연결 검수",
        primaryServiceId: "anthropic-claude" as const,
        primaryModelId: "claude-opus-5-5",
        secondaryModelId: "claude-fable-5-2",
        purposeKo: "이전 회차 요약과 설정집을 캐시에 올려 대사 모순과 감정 비약을 점검해요.",
        optimizationTagKo: "프롬프트 캐싱 최대 90% 절감",
        supportsPromptCaching: true,
        supportsBatchApi: true,
      }),
      Object.freeze({
        stageOrder: 2 as const,
        id: "continuity-structure-audit",
        roleTitleKo: "컷 순서 · 시간선 교차 검증",
        primaryServiceId: "openai-gpt" as const,
        primaryModelId: "gpt-5.5-pro",
        secondaryModelId: "gpt-4.1",
        purposeKo: "장면 전환, 인물 등장 여부, 컷 번호 누락을 배치 검수로 정리해요.",
        optimizationTagKo: "배치 API 50% 절감",
        supportsPromptCaching: true,
        supportsBatchApi: true,
      }),
      Object.freeze({
        stageOrder: 3 as const,
        id: "continuity-visual-audit",
        roleTitleKo: "소품 · 시선 · 말풍선 정밀 시각 검수",
        primaryServiceId: "google-gemini" as const,
        primaryModelId: "gemini-2.5-pro",
        secondaryModelId: "gemini-3.8-flash",
        purposeKo: "연속 컷 간 의상·소품·조명 차이와 말풍선 가림을 Vision 모델로 비교해요.",
        optimizationTagKo: "정밀 Vision 시각 검수",
        supportsPromptCaching: true,
        supportsBatchApi: true,
      }),
    ] as const),
  }),
});

export const BURN_RATE_BUCKET_SPECS: readonly [
  BurnRateBucketSpec,
  BurnRateBucketSpec,
  BurnRateBucketSpec,
  BurnRateBucketSpec,
  BurnRateBucketSpec,
] = Object.freeze([
  Object.freeze({
    id: "daily-free-pool",
    priorityRank: 1 as const,
    labelKo: "일일 리셋 무료 풀",
    providersKo: "Cloudflare Workers AI · Groq · OpenRouter 무료",
    expiryPolicyKo: "매일 00:00(UTC) 자동 초기화 · 미사용분 소멸",
    rolloverAllowed: false,
    defaultDaysRemaining: 1,
    linkedServiceIds: Object.freeze(["cloudflare-free", "groq-free", "openrouter-free"] as const),
  }),
  Object.freeze({
    id: "monthly-expiring-subscription",
    priorityRank: 2 as const,
    labelKo: "월말 만료 구독 크레딧 (GPT · Claude, 이월 불가)",
    providersKo: "Anthropic Claude · OpenAI GPT",
    expiryPolicyKo: "매월 말 만료 · 다음 달 이월 불가",
    rolloverAllowed: false,
    defaultDaysRemaining: null,
    linkedServiceIds: Object.freeze(["anthropic-claude", "openai-gpt"] as const),
  }),
  Object.freeze({
    id: "annual-credit-pool",
    priorityRank: 3 as const,
    labelKo: "12개월 유효 크레딧 (Google AI Studio)",
    providersKo: "Google AI Studio · Gemini",
    expiryPolicyKo: "발급 후 12개월 유효 · 월말 만료분 소진 뒤 사용",
    rolloverAllowed: true,
    defaultDaysRemaining: 365,
    linkedServiceIds: Object.freeze(["google-gemini"] as const),
  }),
  Object.freeze({
    id: "prepaid-retained-credit",
    priorityRank: 4 as const,
    labelKo: "선불 보유 크레딧 (Meshy)",
    providersKo: "Meshy 3D 선불 보유분",
    expiryPolicyKo: "선불 잔액 유지 · 3D 자산 생성 시에만 선택 사용",
    rolloverAllowed: true,
    defaultDaysRemaining: null,
    linkedServiceIds: Object.freeze([]),
  }),
  Object.freeze({
    id: "local-gpu-fallback",
    priorityRank: 5 as const,
    labelKo: "로컬 AI·GPU 폴백",
    providersKo: "WebGPU · Ollama · ComfyUI · 로컬 코치",
    expiryPolicyKo: "상시 ₩0 · 만료 없음 · 유료 초과 과금 차단",
    rolloverAllowed: true,
    defaultDaysRemaining: null,
    linkedServiceIds: Object.freeze([]),
  }),
]);

function selectLocalGpuFallbackProfile(
  state: CreditCascadeState,
  plan?: CreditCascadeExecutionPlan,
): LocalGpuTierProfile {
  if (plan?.activeLocalProfile) return plan.activeLocalProfile;
  if (state.localOllamaConnected) return LOCAL_GPU_TIER_PROFILES["ollama-local-gpu"];
  if (state.localComfyUiConnected) return LOCAL_GPU_TIER_PROFILES["comfyui-local-gpu"];
  if (state.webGpu.supported) return LOCAL_GPU_TIER_PROFILES["webgpu-browser"];
  return LOCAL_GPU_TIER_PROFILES["deterministic-local"];
}

function resolveSingleCrossModelStage(
  stage: CrossModelStageSpec,
  state: CreditCascadeState,
  localProfile: LocalGpuTierProfile,
): ResolvedCrossModelStage {
  const primaryPool = state.tier2Pools[stage.primaryServiceId];
  const primarySpec = CREDIT_CASCADE_SERVICES[stage.primaryServiceId];
  if (primaryPool && isTier2ServiceAvailable(primaryPool, state.blockPaidOverage)) {
    return Object.freeze({
      spec: stage,
      routeStatus: "primary",
      resolvedTier: 2,
      resolvedServiceId: stage.primaryServiceId,
      resolvedLocalProfile: null,
      resolvedProviderLabelKo: primarySpec.labelKo,
      resolvedModelId: stage.primaryModelId,
      alternateModelId: stage.secondaryModelId,
      substitutedFromServiceId: null,
      substitutedFromLabelKo: null,
      statusLabelKo: "기본 모델 활성",
      substitutionReasonKo: null,
    });
  }

  const fallbackServiceId =
    state.tier2Order.find(
      (serviceId) =>
        serviceId !== stage.primaryServiceId
        && isTier2ServiceAvailable(state.tier2Pools[serviceId], state.blockPaidOverage),
    ) ?? null;

  if (fallbackServiceId) {
    const fallbackSpec = CREDIT_CASCADE_SERVICES[fallbackServiceId];
    return Object.freeze({
      spec: stage,
      routeStatus: "tier2-fallback",
      resolvedTier: 2,
      resolvedServiceId: fallbackServiceId,
      resolvedLocalProfile: null,
      resolvedProviderLabelKo: fallbackSpec.labelKo,
      resolvedModelId: fallbackSpec.bestQualityModel,
      alternateModelId: fallbackSpec.fastFallbackModel,
      substitutedFromServiceId: stage.primaryServiceId,
      substitutedFromLabelKo: primarySpec.shortLabelKo,
      statusLabelKo: "대체 풀 전환",
      substitutionReasonKo: resolveJosa(`${primarySpec.shortLabelKo} 차단선·소진 → 추가 결제 없이 ${fallbackSpec.shortLabelKo}(으)로 대체`),
    });
  }

  return Object.freeze({
    spec: stage,
    routeStatus: "tier3-local-gpu",
    resolvedTier: 3,
    resolvedServiceId: null,
    resolvedLocalProfile: localProfile,
    resolvedProviderLabelKo: localProfile.shortLabelKo,
    resolvedModelId: localProfile.recommendedModel,
    alternateModelId: null,
    substitutedFromServiceId: stage.primaryServiceId,
    substitutedFromLabelKo: primarySpec.shortLabelKo,
    statusLabelKo: "₩0 로컬 GPU 전환",
    substitutionReasonKo: resolveJosa(`${primarySpec.shortLabelKo} 포함 클라우드 소진 → ₩0 ${localProfile.shortLabelKo}(으)로 자동 전환`),
  });
}

/**
 * 선택된 웹툰 작업 프리셋의 3단계 교차 연출 파이프라인을 현재 크레딧 캐스케이드 상태에 맞춰 해석한다.
 * 소진되거나 안전 차단선에 도달한 2순위 서비스는 사용 가능한 2순위 대체 풀 또는 3순위 로컬 GPU로 즉시 치환한다.
 */
export function resolveCrossModelPipeline(
  presetId: CrossModelWorkflowPresetId,
  state: CreditCascadeState,
  existingPlan?: CreditCascadeExecutionPlan,
): ResolvedCrossModelPipeline {
  const preset = CROSS_MODEL_WORKFLOW_PRESETS[presetId];
  const plan = existingPlan ?? resolveThreeTierExecutionPlan(state);
  const localProfile = selectLocalGpuFallbackProfile(state, plan);

  const stage1 = resolveSingleCrossModelStage(preset.stages[0], state, localProfile);
  const stage2 = resolveSingleCrossModelStage(preset.stages[1], state, localProfile);
  const stage3 = resolveSingleCrossModelStage(preset.stages[2], state, localProfile);
  const stages = Object.freeze([stage1, stage2, stage3] as const);

  const primaryActiveCount = stages.filter((item) => item.routeStatus === "primary").length;
  const localFallbackCount = stages.filter((item) => item.routeStatus === "tier3-local-gpu").length;
  const substitutedCount = stages.length - primaryActiveCount;
  const allLocalFallback = localFallbackCount === stages.length;
  const tier1ByokPriorityActive = Boolean(state.tier1UserByok?.configured && !state.tier1UserByok.exhausted);

  const summaryBadgeKo = allLocalFallback
    ? `₩0 로컬 GPU ${localFallbackCount}/3`
    : substitutedCount > 0
      ? `대체 전환 ${substitutedCount}/3 · 기본 ${primaryActiveCount}/3`
      : "3/3 기본 교차 활성";

  return Object.freeze({
    preset,
    stages,
    primaryActiveCount,
    substitutedCount,
    localFallbackCount,
    allLocalFallback,
    tier1ByokPriorityActive,
    zeroPaidOverageEnforced: state.blockPaidOverage,
    summaryBadgeKo,
  });
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 프롬프트 캐싱(최대 90% 입력 절감)과 배치 API(50% 절감) 조합에 따른 실효 크레딧 작업량 배율을 산출한다.
 * - 모두 꺼짐: 1x
 * - 배치 API 단독: 2x (50% 절감)
 * - 프롬프트 캐싱 단독: 2x~5x (작업별 반복 문맥 비율 반영)
 * - 캐싱 + 배치 결합: 4x~10x
 */
export function computeCrossModelCreditMultiplier(
  options: CreditMultiplierOptions,
): CrossModelMultiplierSummary {
  const preset = CROSS_MODEL_WORKFLOW_PRESETS[options.presetId ?? "episode-directing"];
  const { promptCachingEnabled, batchApiEnabled } = options;

  if (!promptCachingEnabled && !batchApiEnabled) {
    return Object.freeze({
      promptCachingEnabled: false,
      batchApiEnabled: false,
      effectiveMultiplier: 1,
      minMultiplier: 1,
      maxMultiplier: 1,
      rangeLabelKo: "1x",
      effectiveLabelKo: "1.0x",
      costReductionPercent: 0,
      baseCutsBudget: BASE_CUTS_BUDGET_UNIT,
      estimatedCutsPerBaseBudget: BASE_CUTS_BUDGET_UNIT,
      headlineKo: "기본 단가 · 1x",
      detailKo: "실시간 단일 호출 기준이에요. 반복 프롬프트 캐싱이나 배치 API를 켜면 같은 크레딧으로 더 많은 컷을 검수해요.",
    });
  }

  if (!promptCachingEnabled && batchApiEnabled) {
    return Object.freeze({
      promptCachingEnabled: false,
      batchApiEnabled: true,
      effectiveMultiplier: 2,
      minMultiplier: 2,
      maxMultiplier: 2,
      rangeLabelKo: "2x",
      effectiveLabelKo: "2.0x",
      costReductionPercent: 50,
      baseCutsBudget: BASE_CUTS_BUDGET_UNIT,
      estimatedCutsPerBaseBudget: BASE_CUTS_BUDGET_UNIT * 2,
      headlineKo: "배치 API 적용 · 2x (50% 절감)",
      detailKo: "비실시간 구조·식자·연속성 검수를 배치 큐로 묶어 토큰 단가를 절반으로 줄여요.",
    });
  }

  const cacheCostFactor = Math.max(0.1, 1 - preset.typicalBlendedCacheSavings);

  if (promptCachingEnabled && !batchApiEnabled) {
    const rawMultiplier = roundToOneDecimal(1 / cacheCostFactor);
    const effectiveMultiplier = Math.min(5, Math.max(2, rawMultiplier));
    const costReductionPercent = Math.round((1 - cacheCostFactor) * 100);
    return Object.freeze({
      promptCachingEnabled: true,
      batchApiEnabled: false,
      effectiveMultiplier,
      minMultiplier: 2,
      maxMultiplier: 5,
      rangeLabelKo: "2x~5x",
      effectiveLabelKo: `${effectiveMultiplier.toFixed(1)}x`,
      costReductionPercent,
      baseCutsBudget: BASE_CUTS_BUDGET_UNIT,
      estimatedCutsPerBaseBudget: Math.round(BASE_CUTS_BUDGET_UNIT * effectiveMultiplier),
      headlineKo: `프롬프트 캐싱 적용 · ${effectiveMultiplier.toFixed(1)}x (최대 90% 입력 절감)`,
      detailKo: "회차 설정집·캐릭터 시트·용어집을 캐시에 고정해 반복 전송 토큰 비용을 크게 아껴요.",
    });
  }

  const combinedCostFactor = cacheCostFactor * 0.5;
  const rawMultiplier = roundToOneDecimal(1 / combinedCostFactor);
  const effectiveMultiplier = Math.min(10, Math.max(4, rawMultiplier));
  const costReductionPercent = Math.round((1 - combinedCostFactor) * 100);

  return Object.freeze({
    promptCachingEnabled: true,
    batchApiEnabled: true,
    effectiveMultiplier,
    minMultiplier: 4,
    maxMultiplier: 10,
    rangeLabelKo: "4x~10x",
    effectiveLabelKo: `${effectiveMultiplier.toFixed(1)}x`,
    costReductionPercent,
    baseCutsBudget: BASE_CUTS_BUDGET_UNIT,
    estimatedCutsPerBaseBudget: Math.round(BASE_CUTS_BUDGET_UNIT * effectiveMultiplier),
    headlineKo: `캐싱 + 배치 결합 · ${effectiveMultiplier.toFixed(1)}x (4x~10x 구간)`,
    detailKo: "반복 설정 프롬프트 캐싱과 50% 배치 API 할인을 함께 적용해 같은 크레딧으로 4~10배 분량을 처리해요.",
  });
}

/**
 * 기준 날짜(UTC 기준)에서 이번 달 말일까지 남은 일수를 계산한다.
 */
export function computeDaysRemainingInMonth(referenceDate: Date = new Date()): number {
  const year = referenceDate.getUTCFullYear();
  const month = referenceDate.getUTCMonth();
  const currentDay = referenceDate.getUTCDate();
  const lastDayOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Math.max(0, lastDayOfMonth - currentDay);
}

/**
 * 남은 유효 일수가 임계치(기본 7일) 이하인 만료 임박 크레딧인지 판정한다.
 */
export function isExpiringCreditSoon(
  daysRemaining: number | null | undefined,
  thresholdDays: number = EXPIRING_SOON_THRESHOLD_DAYS,
): boolean {
  if (typeof daysRemaining !== "number" || !Number.isFinite(daysRemaining)) return false;
  return daysRemaining >= 0 && daysRemaining <= thresholdDays;
}

function normalizeDaysRemaining(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.floor(value));
}

function resolveBucketPoolStatus(
  spec: BurnRateBucketSpec,
  cascadeState?: CreditCascadeState,
): { readonly availability: BurnRatePoolAvailability; readonly labelKo: string } {
  if (spec.id === "prepaid-retained-credit") {
    return { availability: "standby", labelKo: "필요 시 사용" };
  }
  if (spec.id === "local-gpu-fallback") {
    if (!cascadeState) {
      return { availability: "standby", labelKo: "₩0 상시 대기" };
    }
    const plan = resolveThreeTierExecutionPlan(cascadeState);
    if (plan.activeTier === 3) {
      return {
        availability: "active",
        labelKo: `₩0 활성 (${plan.activeLocalProfile?.shortLabelKo ?? "로컬 GPU"})`,
      };
    }
    return { availability: "standby", labelKo: "₩0 최후 폴백" };
  }

  if (!cascadeState || spec.linkedServiceIds.length === 0) {
    return { availability: "available", labelKo: "사용 가능" };
  }

  const total = spec.linkedServiceIds.length;
  const availableCount = spec.linkedServiceIds.filter((serviceId) => {
    const pool = cascadeState.tier2Pools[serviceId];
    return Boolean(pool && isTier2ServiceAvailable(pool, cascadeState.blockPaidOverage));
  }).length;

  if (availableCount === 0) {
    return { availability: "exhausted", labelKo: `0/${total} 소진 · 차단` };
  }
  if (availableCount < total) {
    return { availability: "partial", labelKo: `${availableCount}/${total} 남음` };
  }
  return { availability: "available", labelKo: `${availableCount}/${total} 활성` };
}

/**
 * 만료 인지 소진 우선순위 큐를 산출한다.
 * 순서: 일일 리셋 무료 풀 → 월말 만료 구독 크레딧 → 12개월 유효 크레딧 → 선불 보유 크레딧 → 로컬 AI·GPU 폴백.
 * 남은 기간이 `expiringThresholdDays`(기본 7일) 이하인 만료성 크레딧을 자동 표시한다.
 */
export function resolveBurnRatePriorityQueue(
  input: ResolveBurnRatePriorityInput = {},
): ResolvedBurnRateQueue {
  const referenceDate = input.referenceDate ?? new Date();
  const thresholdDays = Math.max(1, Math.floor(input.expiringThresholdDays ?? EXPIRING_SOON_THRESHOLD_DAYS));
  const overrides = input.daysRemainingOverrides;
  const monthDaysLeft = computeDaysRemainingInMonth(referenceDate);

  const resolvedBuckets = BURN_RATE_BUCKET_SPECS.map((spec): ResolvedBurnRateBucket => {
    const hasOverride = overrides !== undefined && Object.prototype.hasOwnProperty.call(overrides, spec.id);
    const rawDays = hasOverride
      ? overrides[spec.id]
      : spec.id === "monthly-expiring-subscription"
        ? monthDaysLeft
        : spec.defaultDaysRemaining;
    const daysRemaining = normalizeDaysRemaining(rawDays);

    let urgency: BurnRateUrgency;
    let isExpiringSoon: boolean;
    let expiryBadgeKo: string;

    if (spec.id === "daily-free-pool") {
      urgency = "daily-reset";
      isExpiringSoon = false;
      expiryBadgeKo = "매일 초기화 · 1순위";
    } else if (spec.id === "local-gpu-fallback") {
      urgency = "zero-cost-local";
      isExpiringSoon = false;
      expiryBadgeKo = "만료 없음 · ₩0";
    } else if (daysRemaining === null) {
      urgency = "non-expiring";
      isExpiringSoon = false;
      expiryBadgeKo = "이월 유지";
    } else if (isExpiringCreditSoon(daysRemaining, thresholdDays)) {
      urgency = "expiring-soon";
      isExpiringSoon = true;
      expiryBadgeKo = daysRemaining === 0 ? "오늘 만료 · 우선 소진" : `만료 임박 · D-${daysRemaining}`;
    } else {
      urgency = "scheduled";
      isExpiringSoon = false;
      expiryBadgeKo = `유효 D-${daysRemaining}`;
    }

    const poolStatus = resolveBucketPoolStatus(spec, input.cascadeState);

    return Object.freeze({
      id: spec.id,
      priorityRank: spec.priorityRank,
      labelKo: spec.labelKo,
      providersKo: spec.providersKo,
      expiryPolicyKo: spec.expiryPolicyKo,
      rolloverAllowed: spec.rolloverAllowed,
      daysRemaining,
      isExpiringSoon,
      urgency,
      expiryBadgeKo,
      poolAvailability: poolStatus.availability,
      poolStatusLabelKo: poolStatus.labelKo,
    });
  }) as [
    ResolvedBurnRateBucket,
    ResolvedBurnRateBucket,
    ResolvedBurnRateBucket,
    ResolvedBurnRateBucket,
    ResolvedBurnRateBucket,
  ];

  const buckets = Object.freeze(resolvedBuckets);
  const expiringSoonBuckets = Object.freeze(buckets.filter((bucket) => bucket.isExpiringSoon));
  const expiringSoonCount = expiringSoonBuckets.length;

  const alertMessageKo = expiringSoonCount > 0
    ? `${expiringSoonBuckets.map((item) => item.labelKo).join(", ")} 만료까지 ${thresholdDays}일 이하가 남았어요. 이월되는 크레딧보다 먼저 소진해 손실을 줄이세요.`
    : null;

  return Object.freeze({
    buckets,
    expiringSoonBuckets,
    expiringSoonCount,
    thresholdDays,
    alertMessageKo,
  });
}
