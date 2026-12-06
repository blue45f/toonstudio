import {
  nextUtcMidnightMs,
  parseSafetyCutoffRatio,
  utcDayString,
} from "./openai-assist/studio-free-ai-provider-catalog";
import {
  clampSafetyCutoff,
  DEFAULT_CUT_COUNT,
  DEFAULT_SAFETY_CUTOFF_RATIO,
  REALISTIC_INPUT_COST_WEIGHT,
  REALISTIC_SHARED_PREFIX_SHARE,
  round2,
  round4,
  uniqueOrderedLanguages,
  type CreditBucketEvaluation,
  type CreditBucketInput,
  type CreditBucketResetPolicy,
  type CreditBucketUnitKind,
  type CreditBurnRatePlanInput,
  type CreditBurnRatePlanOptions,
  type CreditBurnRatePlanResult,
  type CreditExpirationRisk,
  type RecommendedAsyncBatchJob,
} from "./studio-cross-model-types";

function inferBucketProvider(bucket: CreditBucketInput): string {
  if (bucket.provider?.trim()) return bucket.provider.trim().toLowerCase();
  const normalized = bucket.serviceId.toLowerCase();
  if (normalized.includes("anthropic") || normalized.includes("claude")) return "anthropic";
  if (normalized.includes("openai") || normalized.includes("gpt") || normalized.includes("codex")) return "openai";
  if (normalized.includes("gemini") || normalized.includes("google")) return "gemini";
  if (normalized.includes("cloudflare")) return "cloudflare";
  if (normalized.includes("groq")) return "groq";
  if (normalized.includes("meshy")) return "meshy";
  if (normalized.includes("tripo")) return "tripo";
  return "other";
}

function defaultBucketLabelKo(bucket: CreditBucketInput, provider: string): string {
  if (bucket.labelKo?.trim()) return bucket.labelKo.trim();
  const policyLabels: Record<CreditBucketResetPolicy, string> = {
    "daily-free": "일일 리셋 무료 풀",
    "monthly-expiring": "월말 소멸 구독 크레딧",
    "annual-rollover": "12개월 이월 크레딧",
    "prepaid-balance": "선불 잔액 크레딧",
  };
  return `${provider.toUpperCase()} · ${policyLabels[bucket.resetPolicy]}`;
}

function inferBucketLeverageProfile(bucket: CreditBucketInput, provider: string): {
  readonly supportsBatchApi: boolean;
  readonly batchApiDiscountPct: number;
  readonly supportsPromptCaching: boolean;
  readonly promptCacheDiscountPct: number;
} {
  let defaultBatch = false;
  let defaultBatchDiscount = 0;
  let defaultCache = false;
  let defaultCacheDiscount = 0;

  if (provider === "anthropic") {
    defaultBatch = true;
    defaultBatchDiscount = 50;
    defaultCache = true;
    defaultCacheDiscount = 90;
  } else if (provider === "openai") {
    defaultBatch = true;
    defaultBatchDiscount = 50;
    defaultCache = true;
    defaultCacheDiscount = 75;
  } else if (provider === "gemini") {
    defaultBatch = true;
    defaultBatchDiscount = 50;
    defaultCache = true;
    defaultCacheDiscount = 75;
  }

  const supportsBatchApi = bucket.supportsBatchApi ?? defaultBatch;
  const supportsPromptCaching = bucket.supportsPromptCaching ?? defaultCache;
  const batchApiDiscountPct = supportsBatchApi
    ? (bucket.batchApiDiscountPct ?? (defaultBatchDiscount || 50))
    : 0;
  const promptCacheDiscountPct = supportsPromptCaching
    ? (bucket.promptCacheDiscountPct ?? (defaultCacheDiscount || 50))
    : 0;

  return {
    supportsBatchApi,
    batchApiDiscountPct,
    supportsPromptCaching,
    promptCacheDiscountPct,
  };
}

function resetPolicyBandOf(policy: CreditBucketResetPolicy): 1 | 2 | 3 | 4 {
  switch (policy) {
    case "daily-free":
      return 1;
    case "monthly-expiring":
      return 2;
    case "annual-rollover":
      return 3;
    case "prepaid-balance":
      return 4;
  }
}

function evaluateSingleCreditBucket(
  bucket: CreditBucketInput,
  globalCutoff: number,
): Omit<CreditBucketEvaluation, "rank"> {
  const provider = inferBucketProvider(bucket);
  const labelKo = defaultBucketLabelKo(bucket, provider);
  const unitKind: CreditBucketUnitKind = bucket.unitKind ?? "usd";
  const safetyCutoffRatio = clampSafetyCutoff(bucket.safetyCutoffRatio, globalCutoff);

  const totalUsdOrUnits = Math.max(0, round4(bucket.totalUsdOrUnits));
  const usedUsdOrUnits = Math.max(0, round4(bucket.usedUsdOrUnits));
  const safeCeilingUsdOrUnits = round4(totalUsdOrUnits * safetyCutoffRatio);
  const reservedSafetyBufferUsdOrUnits = round4(Math.max(0, totalUsdOrUnits - safeCeilingUsdOrUnits));
  const safeRemainingUsdOrUnits = round4(Math.max(0, safeCeilingUsdOrUnits - usedUsdOrUnits));
  const rawRemainingUsdOrUnits = round4(Math.max(0, totalUsdOrUnits - usedUsdOrUnits));

  const utilizationPct = totalUsdOrUnits > 0
    ? Math.min(100, round2((usedUsdOrUnits / totalUsdOrUnits) * 100))
    : 100;
  const safeUtilizationPct = safeCeilingUsdOrUnits > 0
    ? Math.min(100, round2((usedUsdOrUnits / safeCeilingUsdOrUnits) * 100))
    : 100;
  const cutoffBlocked = totalUsdOrUnits <= 0 || safeRemainingUsdOrUnits <= 0;

  const profile = inferBucketLeverageProfile(bucket, provider);
  const batchFactor = profile.supportsBatchApi ? Math.max(0.25, 1 - profile.batchApiDiscountPct / 100) : 1;
  const batchApiMultiplier = round2(1 / batchFactor);

  const cacheReadFactor = profile.supportsPromptCaching
    ? Math.max(0.1, 1 - profile.promptCacheDiscountPct / 100)
    : 1;
  const realisticInputFactor = profile.supportsPromptCaching
    ? (1 - REALISTIC_SHARED_PREFIX_SHARE) + REALISTIC_SHARED_PREFIX_SHARE * cacheReadFactor
    : 1;
  const promptCacheMultiplier = round2(1 / realisticInputFactor);

  const blendedCostFactor =
    (REALISTIC_INPUT_COST_WEIGHT * realisticInputFactor + (1 - REALISTIC_INPUT_COST_WEIGHT)) * batchFactor;
  const effectiveWorkMultiplier = round2(1 / Math.max(0.08, blendedCostFactor));
  const peakCachedBatchMultiplier = round2(1 / Math.max(0.05, cacheReadFactor * batchFactor));
  const effectiveWorkValueUsdOrUnits = cutoffBlocked
    ? 0
    : round2(safeRemainingUsdOrUnits * effectiveWorkMultiplier);

  const daysRemainingInCycle = Math.max(0, round2(bucket.daysRemainingInCycle));
  const cycleDays = bucket.resetPolicy === "daily-free"
    ? 1
    : bucket.resetPolicy === "monthly-expiring"
      ? (bucket.monthlyCycleDays ?? 30)
      : 365;
  const remainingShare = safeCeilingUsdOrUnits > 0
    ? Math.min(1, safeRemainingUsdOrUnits / safeCeilingUsdOrUnits)
    : 0;
  const expirationUrgency = daysRemainingInCycle <= 0
    ? 1
    : Math.min(
        1,
        (1 / Math.max(1, daysRemainingInCycle)) * 0.65
          + (1 - Math.min(daysRemainingInCycle, cycleDays) / cycleDays) * 0.35,
      );
  const leverageNorm = Math.min(1, Math.max(0, (effectiveWorkMultiplier - 1) / 9));

  const resetPolicyBand = resetPolicyBandOf(bucket.resetPolicy);
  let priorityScore: number;
  let expirationRisk: CreditExpirationRisk;
  let recommendedDailyBurnUsdOrUnits: number;
  let strategyKo: string;

  if (cutoffBlocked) {
    priorityScore = 0;
    expirationRisk = "cutoff-blocked";
    recommendedDailyBurnUsdOrUnits = 0;
    strategyKo = `안전 차단선(${Math.round(safetyCutoffRatio * 100)}%)에 도달해 초과 과금 ₩0 보장을 위해 호출을 중단했어요.`;
  } else if (bucket.resetPolicy === "daily-free") {
    priorityScore = round2(900 + remainingShare * 60 + leverageNorm * 35);
    expirationRisk = "critical";
    recommendedDailyBurnUsdOrUnits = round2(safeRemainingUsdOrUnits);
    strategyKo = "매일 UTC 자정에 초기화되는 무료 풀이라 가장 먼저 90% 안전선까지 소진하는 것이 유리해요.";
  } else if (bucket.resetPolicy === "monthly-expiring") {
    priorityScore = round2(600 + expirationUrgency * 180 + remainingShare * 70 + leverageNorm * 45);
    expirationRisk = daysRemainingInCycle <= 5 && remainingShare >= 0.2
      ? "critical"
      : daysRemainingInCycle <= 12 && remainingShare >= 0.35
        ? "elevated"
        : "normal";
    recommendedDailyBurnUsdOrUnits = round2(safeRemainingUsdOrUnits / Math.max(1, daysRemainingInCycle));
    strategyKo = profile.supportsBatchApi && profile.supportsPromptCaching
      ? `월말 소멸 전 Batch API(${profile.batchApiDiscountPct}% 할인) + 프롬프트 캐싱(${profile.promptCacheDiscountPct}% 할인) 조합으로 약 ${effectiveWorkMultiplier}배 분량의 비동기 회차 작업을 처리해요.`
      : "이월되지 않는 월간 구독 크레딧이므로 만료 전 안전 한도(90%) 안에서 일일 목표치만큼 계획 소진해요.";
  } else if (bucket.resetPolicy === "annual-rollover") {
    priorityScore = round2(300 + expirationUrgency * 160 + remainingShare * 80 + leverageNorm * 50);
    expirationRisk = daysRemainingInCycle <= 30 && remainingShare >= 0.25
      ? "critical"
      : daysRemainingInCycle <= 90 && remainingShare >= 0.3
        ? "elevated"
        : "normal";
    recommendedDailyBurnUsdOrUnits = round2(safeRemainingUsdOrUnits / Math.max(1, daysRemainingInCycle));
    strategyKo = "12개월 이월 크레딧이므로 일일 무료 풀과 월말 소멸 크레딧을 먼저 쓴 뒤 고품질 비전·긴 컨텍스트 작업에 배분해요.";
  } else {
    priorityScore = round2(100 + remainingShare * 100 + leverageNorm * 80);
    expirationRisk = "preserve";
    recommendedDailyBurnUsdOrUnits = 0;
    strategyKo = "선불 잔액 자산이므로 무료·월간 소멸 크레딧을 우선 사용하고 꼭 필요한 3D·고정밀 작업에만 보존해 쓰세요.";
  }

  return {
    serviceId: bucket.serviceId,
    labelKo,
    provider,
    resetPolicy: bucket.resetPolicy,
    resetPolicyBand,
    unitKind,
    totalUsdOrUnits,
    usedUsdOrUnits,
    safetyCutoffRatio,
    safeCeilingUsdOrUnits,
    reservedSafetyBufferUsdOrUnits,
    safeRemainingUsdOrUnits,
    rawRemainingUsdOrUnits,
    utilizationPct,
    safeUtilizationPct,
    daysRemainingInCycle,
    cutoffBlocked,
    expirationRisk,
    priorityScore,
    recommendedDailyBurnUsdOrUnits,
    leverage: {
      supportsBatchApi: profile.supportsBatchApi,
      batchApiDiscountPct: profile.batchApiDiscountPct,
      batchApiMultiplier,
      supportsPromptCaching: profile.supportsPromptCaching,
      promptCacheDiscountPct: profile.promptCacheDiscountPct,
      effectiveWorkMultiplier,
      promptCacheMultiplier,
      peakCachedBatchMultiplier,
      effectiveWorkValueUsdOrUnits,
    },
    strategyKo,
  };
}

function buildRecommendedBatchJobs(
  rankedBuckets: readonly CreditBucketEvaluation[],
  episodeBacklogCount: number,
  cutsPerEpisode: number,
  targetLanguages: readonly string[],
): readonly RecommendedAsyncBatchJob[] {
  const active = rankedBuckets.filter((bucket) => !bucket.cutoffBlocked);
  if (active.length === 0) return [];

  const totalCuts = episodeBacklogCount * cutsPerEpisode;
  const jobs: RecommendedAsyncBatchJob[] = [];
  const remainingByService = new Map<string, number>(
    active.map((bucket) => [bucket.serviceId, bucket.safeRemainingUsdOrUnits]),
  );

  const allocateFromBucket = (bucket: CreditBucketEvaluation, share: number): number => {
    const available = remainingByService.get(bucket.serviceId) ?? 0;
    if (available <= 0) return 0;
    const allocated = round2(Math.min(available, Math.max(0.01, available * share)));
    remainingByService.set(bucket.serviceId, round4(Math.max(0, available - allocated)));
    return allocated;
  };

  const pickBest = (
    predicate: (bucket: CreditBucketEvaluation) => boolean,
  ): CreditBucketEvaluation | undefined =>
    active.find((bucket) => (remainingByService.get(bucket.serviceId) ?? 0) > 0 && predicate(bucket));

  // 1. 컷 시선 흐름 · 말풍선 겹침 시각 QA 배치 (일일 무료 Gemini → 연간 이월 Gemini → 기타 활성 풀)
  const visualBucket =
    pickBest((b) => b.provider === "gemini" && b.resetPolicy === "daily-free")
    ?? pickBest((b) => b.provider === "gemini" && b.resetPolicy !== "prepaid-balance")
    ?? pickBest((b) => b.resetPolicy === "daily-free");

  if (visualBucket) {
    const share = visualBucket.resetPolicy === "daily-free" ? 0.6 : 0.35;
    const allocated = allocateFromBucket(visualBucket, share);
    if (allocated > 0) {
      const usesBatch = visualBucket.leverage.supportsBatchApi && visualBucket.resetPolicy !== "daily-free";
      const multiplier = usesBatch
        ? visualBucket.leverage.effectiveWorkMultiplier
        : visualBucket.leverage.promptCacheMultiplier;
      jobs.push({
        jobId: `batch-visual-qa-${visualBucket.serviceId}`,
        jobKind: "cut-visual-eyeflow-qa-batch",
        titleKo: "회차 컷 시선 흐름 · 말풍선 겹침 시각 QA 배치",
        assignedServiceId: visualBucket.serviceId,
        assignedProvider: visualBucket.provider,
        resetPolicy: visualBucket.resetPolicy,
        executionMode: visualBucket.resetPolicy === "daily-free" ? "daily-free-window" : "async-batch-24h",
        usesBatchApi: usesBatch,
        usesPromptCaching: visualBucket.leverage.supportsPromptCaching,
        cacheControl: visualBucket.provider === "gemini" ? "context-cache" : "none",
        effectiveWorkMultiplier: multiplier,
        allocatedBudgetUsdOrUnits: allocated,
        unitKind: visualBucket.unitKind,
        estimatedEquivalentValueUsdOrUnits: round2(allocated * multiplier),
        episodeCount: episodeBacklogCount,
        estimatedCutCount: totalCuts,
        targetLanguages,
        rationaleKo:
          visualBucket.resetPolicy === "daily-free"
            ? "자정에 초기화되는 무료 비전 풀로 컷 시선 동선과 말풍선 겹침 검수를 먼저 소화해요."
            : "비전 컨텍스트 캐싱과 배치를 묶어 전 회차 컷 시각 QA 비용을 줄여요.",
      });
    }
  }

  // 2. 회차 다국어 대사 현지화 일괄 배치 (월말 소멸 OpenAI / Anthropic Batch+Caching 최우선)
  const localizationBucket =
    pickBest((b) => b.resetPolicy === "monthly-expiring" && b.provider === "openai")
    ?? pickBest((b) => b.resetPolicy === "monthly-expiring" && b.leverage.supportsBatchApi)
    ?? pickBest((b) => b.resetPolicy !== "prepaid-balance" && b.leverage.supportsBatchApi);

  if (localizationBucket) {
    const allocated = allocateFromBucket(localizationBucket, 0.55);
    if (allocated > 0) {
      const multiplier = localizationBucket.leverage.effectiveWorkMultiplier;
      jobs.push({
        jobId: `batch-localization-${localizationBucket.serviceId}`,
        jobKind: "episode-multilingual-localization-batch",
        titleKo: `회차 다국어 대사 현지화 일괄 배치 (${targetLanguages.join("·")})`,
        assignedServiceId: localizationBucket.serviceId,
        assignedProvider: localizationBucket.provider,
        resetPolicy: localizationBucket.resetPolicy,
        executionMode: "async-batch-24h",
        usesBatchApi: localizationBucket.leverage.supportsBatchApi,
        usesPromptCaching: localizationBucket.leverage.supportsPromptCaching,
        cacheControl:
          localizationBucket.provider === "anthropic"
            ? "ephemeral"
            : localizationBucket.provider === "openai"
              ? "automatic"
              : "context-cache",
        effectiveWorkMultiplier: multiplier,
        allocatedBudgetUsdOrUnits: allocated,
        unitKind: localizationBucket.unitKind,
        estimatedEquivalentValueUsdOrUnits: round2(allocated * multiplier),
        episodeCount: episodeBacklogCount,
        estimatedCutCount: totalCuts * Math.max(1, targetLanguages.length),
        targetLanguages,
        rationaleKo: `월말 소멸 크레딧에 Batch API(${localizationBucket.leverage.batchApiDiscountPct}% 할인)와 프롬프트 캐싱을 결합해 약 ${multiplier}배 효율로 다국어 대사 배치를 처리해요.`,
      });
    }
  }

  // 3. 스토리 바이블 · 캐릭터 설정 연속성 일괄 검수 배치 (월말 소멸 Anthropic 최우선)
  const continuityBucket =
    pickBest((b) => b.resetPolicy === "monthly-expiring" && b.provider === "anthropic")
    ?? pickBest((b) => b.provider === "anthropic" && b.resetPolicy !== "prepaid-balance")
    ?? pickBest((b) => b.resetPolicy === "monthly-expiring")
    ?? pickBest((b) => b.resetPolicy !== "prepaid-balance");

  if (continuityBucket) {
    const allocated = allocateFromBucket(continuityBucket, 0.55);
    if (allocated > 0) {
      const multiplier = continuityBucket.leverage.effectiveWorkMultiplier;
      jobs.push({
        jobId: `batch-continuity-${continuityBucket.serviceId}`,
        jobKind: "story-bible-continuity-audit-batch",
        titleKo: "스토리 바이블 · 캐릭터 설정 연속성 일괄 검수 배치",
        assignedServiceId: continuityBucket.serviceId,
        assignedProvider: continuityBucket.provider,
        resetPolicy: continuityBucket.resetPolicy,
        executionMode: continuityBucket.resetPolicy === "daily-free" ? "daily-free-window" : "async-batch-24h",
        usesBatchApi: continuityBucket.leverage.supportsBatchApi,
        usesPromptCaching: continuityBucket.leverage.supportsPromptCaching,
        cacheControl:
          continuityBucket.provider === "anthropic"
            ? "ephemeral"
            : continuityBucket.provider === "openai"
              ? "automatic"
              : continuityBucket.provider === "gemini"
                ? "context-cache"
                : "none",
        effectiveWorkMultiplier: multiplier,
        allocatedBudgetUsdOrUnits: allocated,
        unitKind: continuityBucket.unitKind,
        estimatedEquivalentValueUsdOrUnits: round2(allocated * multiplier),
        episodeCount: episodeBacklogCount,
        estimatedCutCount: totalCuts,
        targetLanguages: ["ko"],
        rationaleKo:
          continuityBucket.provider === "anthropic"
            ? `스토리 바이블·캐릭터 시트를 임시 캐시(ephemeral)에 올려두고 약 ${multiplier}배 효율로 회차 복선·설정 모순을 일괄 감사해요.`
            : "남은 우선 소진 풀로 회차 간 스토리 바이블·인물 설정 일관성을 비동기 일괄 검수해요.",
      });
    }
  }

  // 4. 월말 소멸 크레딧 잔여분이 남아 있으면 홍보 숏폼 스토리보드 변주 배치 추가 제안
  const surplusMonthly = pickBest(
    (b) => b.resetPolicy === "monthly-expiring" && (remainingByService.get(b.serviceId) ?? 0) >= 1,
  );
  if (surplusMonthly) {
    const allocated = allocateFromBucket(surplusMonthly, 0.5);
    if (allocated > 0) {
      const multiplier = surplusMonthly.leverage.effectiveWorkMultiplier;
      jobs.push({
        jobId: `batch-promo-${surplusMonthly.serviceId}`,
        jobKind: "promo-storyboard-variation-batch",
        titleKo: "홍보 숏폼 · 티저 스토리보드 다중 변주 배치",
        assignedServiceId: surplusMonthly.serviceId,
        assignedProvider: surplusMonthly.provider,
        resetPolicy: surplusMonthly.resetPolicy,
        executionMode: "async-batch-24h",
        usesBatchApi: surplusMonthly.leverage.supportsBatchApi,
        usesPromptCaching: surplusMonthly.leverage.supportsPromptCaching,
        cacheControl:
          surplusMonthly.provider === "anthropic"
            ? "ephemeral"
            : surplusMonthly.provider === "openai"
              ? "automatic"
              : "none",
        effectiveWorkMultiplier: multiplier,
        allocatedBudgetUsdOrUnits: allocated,
        unitKind: surplusMonthly.unitKind,
        estimatedEquivalentValueUsdOrUnits: round2(allocated * multiplier),
        episodeCount: episodeBacklogCount,
        estimatedCutCount: Math.max(6, episodeBacklogCount * 6),
        targetLanguages,
        rationaleKo: `월말 소멸까지 ${surplusMonthly.daysRemainingInCycle}일 남은 잔여 한도를 버리지 않고 숏폼 프로모 콘티 변주 생성에 배치 투입해요.`,
      });
    }
  }

  // 5. 선불 크레딧(예: Meshy)은 즉시 소진 대신 보존 정책을 명시한다.
  const prepaidBucket = active.find((bucket) => bucket.resetPolicy === "prepaid-balance");
  if (prepaidBucket) {
    jobs.push({
      jobId: `preserve-prepaid-${prepaidBucket.serviceId}`,
      jobKind: "prepaid-3d-asset-preserve-policy",
      titleKo: "선불 크레딧 보존 · 핵심 3D 배경·소품 수동 배정",
      assignedServiceId: prepaidBucket.serviceId,
      assignedProvider: prepaidBucket.provider,
      resetPolicy: "prepaid-balance",
      executionMode: "deferred-preserve",
      usesBatchApi: false,
      usesPromptCaching: false,
      cacheControl: "none",
      effectiveWorkMultiplier: 1,
      allocatedBudgetUsdOrUnits: 0,
      unitKind: prepaidBucket.unitKind,
      estimatedEquivalentValueUsdOrUnits: 0,
      episodeCount: 0,
      estimatedCutCount: 0,
      targetLanguages: [],
      rationaleKo: "선불 잔액은 월말에 사라지지 않으므로 무료·만료 예정 크레딧을 먼저 소진하고 꼭 필요한 3D 에셋 제작 시에만 소비해요.",
    });
  }

  return jobs;
}

/**
 * 만료 정책·안전 차단선(기본 90%)·Batch API(50% 할인)·프롬프트 캐싱(최대 90% 할인)을
 * 함께 반영해 서비스별 크레딧 소진 우선순위와 권장 비동기 배치 작업을 계산하는 순수 함수.
 *
 * 우선순위 불변 순서:
 * 1. `daily-free` (매일 리셋 무료 풀)
 * 2. `monthly-expiring` (월말 소멸 구독 크레딧 — Batch + Caching 4x~10x 레버리지 극대화)
 * 3. `annual-rollover` (12개월 이월 크레딧 — 예: Google AI Studio)
 * 4. `prepaid-balance` (선불 잔액 크레딧 — 예: Meshy 보존)
 * 5. `cutoff-blocked` (안전선 도달 버킷 — ₩0 초과 과금 차단을 위해 즉시 0점 제외)
 */
export function computeCreditBurnRatePlan(
  input: CreditBurnRatePlanInput,
  options: CreditBurnRatePlanOptions = {},
): CreditBurnRatePlanResult {
  const env = options.env ?? process.env;
  const nowMs = options.nowMs ?? Date.now();
  const envCutoff = parseSafetyCutoffRatio(env);
  const globalSafetyCutoffRatio = clampSafetyCutoff(
    input.globalSafetyCutoffRatio,
    envCutoff || DEFAULT_SAFETY_CUTOFF_RATIO,
  );
  const utcDay = utcDayString(nowMs);
  const nextResetUtcIso = new Date(nextUtcMidnightMs(nowMs)).toISOString();

  const episodeBacklogCount = input.episodeBacklogCount ?? 4;
  const cutsPerEpisode = input.cutsPerEpisode ?? DEFAULT_CUT_COUNT;
  const targetLanguages = uniqueOrderedLanguages(input.targetLanguages, ["en", "ja"]);

  const evaluated = input.buckets
    .map((bucket) => evaluateSingleCreditBucket(bucket, globalSafetyCutoffRatio))
    .sort((left, right) => {
      if (left.cutoffBlocked !== right.cutoffBlocked) {
        return left.cutoffBlocked ? 1 : -1;
      }
      if (left.priorityScore !== right.priorityScore) {
        return right.priorityScore - left.priorityScore;
      }
      if (left.daysRemainingInCycle !== right.daysRemainingInCycle) {
        return left.daysRemainingInCycle - right.daysRemainingInCycle;
      }
      return left.serviceId.localeCompare(right.serviceId);
    });

  const rankedBuckets: CreditBucketEvaluation[] = evaluated.map((item, index) => ({
    rank: index + 1,
    ...item,
  }));

  const activeBuckets = rankedBuckets.filter((bucket) => !bucket.cutoffBlocked);
  const cutoffBlockedBuckets = rankedBuckets.filter((bucket) => bucket.cutoffBlocked);
  const allBucketsCutoffBlocked = activeBuckets.length === 0;

  const recommendedBatchJobs = buildRecommendedBatchJobs(
    rankedBuckets,
    episodeBacklogCount,
    cutsPerEpisode,
    targetLanguages,
  );

  const monthlyExpiringUsdBuckets = activeBuckets.filter(
    (bucket) => bucket.resetPolicy === "monthly-expiring" && bucket.unitKind === "usd",
  );
  const expiringMonthlySafeRemainingUsd = round2(
    monthlyExpiringUsdBuckets.reduce((sum, bucket) => sum + bucket.safeRemainingUsdOrUnits, 0),
  );
  const expiringMonthlyEffectiveWorkValueUsd = round2(
    monthlyExpiringUsdBuckets.reduce((sum, bucket) => sum + bucket.leverage.effectiveWorkValueUsdOrUnits, 0),
  );
  const highestLeverageMultiplier = activeBuckets.reduce(
    (max, bucket) => Math.max(max, bucket.leverage.effectiveWorkMultiplier),
    1,
  );

  const dailyFreeActiveCount = activeBuckets.filter((b) => b.resetPolicy === "daily-free").length;
  const monthlyExpiringActiveCount = activeBuckets.filter((b) => b.resetPolicy === "monthly-expiring").length;
  const annualRolloverActiveCount = activeBuckets.filter((b) => b.resetPolicy === "annual-rollover").length;
  const prepaidPreserveCount = activeBuckets.filter((b) => b.resetPolicy === "prepaid-balance").length;

  const summaryKo = allBucketsCutoffBlocked
    ? "활성 크레딧 버킷이 없거나 모두 안전 차단선에 도달해 추가 클라우드 지출을 막았어요(₩0). 로컬 GPU 경로로 이어 실행하세요."
    : `일일 무료(${dailyFreeActiveCount}개) → 월말 소멸(${monthlyExpiringActiveCount}개, 최대 ${highestLeverageMultiplier}배 레버리지) → 연간 이월(${annualRolloverActiveCount}개) → 선불 보존(${prepaidPreserveCount}개) 순으로 소진 계획을 세웠어요.`;

  return {
    rankedBuckets,
    burnOrderServiceIds: activeBuckets.map((bucket) => bucket.serviceId),
    activeBucketCount: activeBuckets.length,
    cutoffBlockedBucketCount: cutoffBlockedBuckets.length,
    allBucketsCutoffBlocked,
    zeroOverageFallbackAction: allBucketsCutoffBlocked
      ? "tier3-client-local-gpu"
      : "continue-ranked-cloud-burn",
    recommendedBatchJobs,
    summary: {
      expiringMonthlySafeRemainingUsd,
      expiringMonthlyEffectiveWorkValueUsd,
      highestLeverageMultiplier,
      dailyFreeActiveCount,
      monthlyExpiringActiveCount,
      annualRolloverActiveCount,
      prepaidPreserveCount,
      summaryKo,
    },
    invariants: {
      paidOverageBlocked: true,
      serverLocalhostProhibited: true,
      failClosed: true,
      zeroOverageGuaranteed: true,
      guaranteedZeroOverageKrwLabel: "₩0",
      livePaidCallsExecuted: false,
      secretKeysAcceptedOnServer: false,
      safetyCutoffRatio: globalSafetyCutoffRatio,
    },
    utcDay,
    nextResetUtcIso,
  };
}
