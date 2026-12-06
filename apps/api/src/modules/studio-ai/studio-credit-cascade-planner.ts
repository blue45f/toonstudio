import {
  nextUtcMidnightMs,
  parseSafetyCutoffRatio,
  utcDayString,
} from "./openai-assist/studio-free-ai-provider-catalog";
import { studioAiTrainingFreeProvidersAllowed } from "./studio-ai-privacy-guard";
import {
  nextUtcMonthStartMs,
  resolveCreditCascadeCloudPools,
  USER_BYOK_CATALOG,
  utcMonthString,
} from "./studio-credit-cascade-catalog";
import { buildLocalGpuHandoffPlan } from "./studio-credit-cascade-local-gpu";
import {
  CREDIT_CASCADE_CLOUD_POOL_ORDER,
  DEFAULT_BYOK_RATE_LIMIT_RPM,
  DEFAULT_BYOK_SAFETY_CUTOFF_PCT,
  type CloudPoolRuntimeState,
  type CreditCascadeCloudPoolId,
  type CreditCascadeCloudPoolSpec,
  type CreditCascadeCloudPoolStatus,
  type CreditCascadeExhaustionReason,
  type CreditCascadePlanInput,
  type CreditCascadePlanOptions,
  type CreditCascadePlanResult,
  type CreditCascadeStepStatus,
  type CreditCascadeTaskKind,
  type CreditCascadeWaterfallStep,
  type LocalGpuHandoffReasonCode,
  type UserByokDescriptorInput,
  type UserByokProviderId,
} from "./studio-credit-cascade-types";

function emptyRuntimeState(nowMs: number): CloudPoolRuntimeState {
  return {
    utcDay: utcDayString(nowMs),
    utcMonth: utcMonthString(nowMs),
    usedRequests: 0,
    usedTokens: 0,
    usedNeurons: 0,
    usedMonthlyRequests: 0,
    usedMonthlyTokens: 0,
    blockedUntilMs: null,
    exhaustionReason: null,
  };
}

export function normalizedRuntimeSnapshot(
  state: CloudPoolRuntimeState | undefined,
  nowMs: number,
): CloudPoolRuntimeState {
  const today = utcDayString(nowMs);
  const thisMonth = utcMonthString(nowMs);
  if (!state) return emptyRuntimeState(nowMs);
  const dayReset = state.utcDay !== today;
  const monthReset = state.utcMonth !== thisMonth;
  const stillBlocked = state.blockedUntilMs !== null && state.blockedUntilMs > nowMs;
  return {
    utcDay: today,
    utcMonth: thisMonth,
    usedRequests: dayReset ? 0 : state.usedRequests,
    usedTokens: dayReset ? 0 : state.usedTokens,
    usedNeurons: dayReset ? 0 : state.usedNeurons,
    usedMonthlyRequests: monthReset ? 0 : state.usedMonthlyRequests,
    usedMonthlyTokens: monthReset ? 0 : state.usedMonthlyTokens,
    blockedUntilMs: stillBlocked ? state.blockedUntilMs : null,
    exhaustionReason: stillBlocked ? state.exhaustionReason : null,
  };
}

export function evaluatePoolStatus(
  spec: CreditCascadeCloudPoolSpec,
  runtime: CloudPoolRuntimeState,
  cutoffRatio: number,
  allowTraining: boolean,
  nowMs: number,
): CreditCascadeCloudPoolStatus {
  const nextResetUtcIso = new Date(nextUtcMidnightMs(nowMs)).toISOString();
  const safeRequestCutoff = Math.max(1, Math.floor(spec.dailyRequestCap * cutoffRatio));
  const safeTokenCutoff = Math.max(1, Math.floor(spec.dailyTokenCap * cutoffRatio));
  const safeNeuronCutoff =
    spec.dailyNeuronCap !== null ? Math.max(1, Math.floor(spec.dailyNeuronCap * cutoffRatio)) : null;
  const safeMonthlyRequestCutoff =
    spec.monthlyRequestCap !== null ? Math.max(1, Math.floor(spec.monthlyRequestCap * cutoffRatio)) : null;
  const safeMonthlyTokenCutoff =
    spec.monthlyTokenCap !== null ? Math.max(1, Math.floor(spec.monthlyTokenCap * cutoffRatio)) : null;

  const dailySafetyCutoffReached =
    runtime.usedRequests >= safeRequestCutoff
    || runtime.usedTokens >= safeTokenCutoff
    || (safeNeuronCutoff !== null && runtime.usedNeurons >= safeNeuronCutoff);
  const monthlySafetyCutoffReached =
    (safeMonthlyRequestCutoff !== null && runtime.usedMonthlyRequests >= safeMonthlyRequestCutoff)
    || (safeMonthlyTokenCutoff !== null && runtime.usedMonthlyTokens >= safeMonthlyTokenCutoff);

  const ledgerExhausted =
    runtime.blockedUntilMs !== null
    && runtime.blockedUntilMs > nowMs
    && runtime.exhaustionReason !== null;

  const exhausted = ledgerExhausted || dailySafetyCutoffReached || monthlySafetyCutoffReached;
  const exhaustionReason: CreditCascadeExhaustionReason | null = ledgerExhausted
    ? runtime.exhaustionReason
    : dailySafetyCutoffReached || monthlySafetyCutoffReached
      ? "safety_cutoff"
      : null;

  const blockedUntilUtc = ledgerExhausted && runtime.blockedUntilMs !== null
    ? new Date(runtime.blockedUntilMs).toISOString()
    : monthlySafetyCutoffReached
      ? new Date(nextUtcMonthStartMs(nowMs)).toISOString()
      : dailySafetyCutoffReached
        ? nextResetUtcIso
        : null;

  const freePoolDisabled = !spec.poolEnabled;
  const autoDisabled = !spec.automaticEnabled;
  const modelBlocked = spec.configured && !spec.modelAllowed;
  const unconfirmed = spec.configured && !spec.freeBillingConfirmed;
  const trainingConsentRequired = spec.configured && !spec.manuscriptSafe && !allowTraining;

  let blockReason: string | null = null;
  if (!spec.configured) {
    blockReason = "not_configured";
  } else if (freePoolDisabled) {
    blockReason = "free_pool_disabled";
  } else if (autoDisabled) {
    blockReason = "disabled_by_operator";
  } else if (modelBlocked) {
    blockReason = spec.modelBlockReason ?? "paid_model_blocked";
  } else if (unconfirmed) {
    blockReason = "free_billing_unconfirmed";
  } else if (trainingConsentRequired) {
    blockReason = "training_consent_required";
  } else if (exhausted) {
    blockReason = exhaustionReason;
  }

  const ratios = [
    safeRequestCutoff > 0 ? runtime.usedRequests / safeRequestCutoff : 0,
    safeTokenCutoff > 0 ? runtime.usedTokens / safeTokenCutoff : 0,
    safeNeuronCutoff !== null && safeNeuronCutoff > 0 ? runtime.usedNeurons / safeNeuronCutoff : 0,
    safeMonthlyRequestCutoff !== null && safeMonthlyRequestCutoff > 0
      ? runtime.usedMonthlyRequests / safeMonthlyRequestCutoff
      : 0,
    safeMonthlyTokenCutoff !== null && safeMonthlyTokenCutoff > 0
      ? runtime.usedMonthlyTokens / safeMonthlyTokenCutoff
      : 0,
  ];
  const utilizationPct = Math.min(100, Math.round(Math.max(...ratios) * 100));
  const blocked = blockReason !== null;

  return {
    id: spec.id,
    labelKo: spec.labelKo,
    qualityRank: spec.qualityRank,
    qualityTier: spec.qualityTier,
    billingMode: spec.billingMode,
    configured: spec.configured,
    active: spec.configured && !blocked,
    model: spec.model,
    modelAllowed: spec.modelAllowed,
    modelBlockReason: spec.modelBlockReason,
    supportedTasks: spec.supportedTasks,
    manuscriptSafe: spec.manuscriptSafe,
    dataUsage: spec.dataTerms.dataUsage,
    dataTermsLabel: spec.dataTerms.dataTermsLabel,
    dailyRequestCap: spec.dailyRequestCap,
    safeRequestCutoff,
    usedRequests: runtime.usedRequests,
    remainingSafeRequests: Math.max(0, safeRequestCutoff - runtime.usedRequests),
    dailyTokenCap: spec.dailyTokenCap,
    safeTokenCutoff,
    usedTokens: runtime.usedTokens,
    remainingSafeTokens: Math.max(0, safeTokenCutoff - runtime.usedTokens),
    dailyNeuronCap: spec.dailyNeuronCap,
    safeNeuronCutoff,
    usedNeurons: runtime.usedNeurons,
    monthlyRequestCap: spec.monthlyRequestCap,
    safeMonthlyRequestCutoff,
    usedMonthlyRequests: runtime.usedMonthlyRequests,
    monthlyTokenCap: spec.monthlyTokenCap,
    safeMonthlyTokenCutoff,
    usedMonthlyTokens: runtime.usedMonthlyTokens,
    utilizationPct,
    exhausted,
    exhaustionReason,
    blocked,
    blockReason,
    blockedUntilUtc,
    zeroOverageGuaranteed: true,
  };
}

function normalizeByokDescriptors(input: CreditCascadePlanInput): readonly UserByokDescriptorInput[] {
  const result: UserByokDescriptorInput[] = [];
  const seen = new Set<UserByokProviderId>();

  if (input.userByokDescriptors?.length) {
    for (const descriptor of input.userByokDescriptors) {
      if (seen.has(descriptor.provider)) continue;
      seen.add(descriptor.provider);
      result.push(descriptor);
    }
  }
  if (input.userByokProviders?.length) {
    for (const provider of input.userByokProviders) {
      if (seen.has(provider)) continue;
      seen.add(provider);
      result.push({
        provider,
        configured: true,
        exhausted: false,
        dailyBudgetUsedPct: 0,
        safetyCutoffPct: DEFAULT_BYOK_SAFETY_CUTOFF_PCT,
        rateLimitRpm: DEFAULT_BYOK_RATE_LIMIT_RPM,
      });
    }
  }
  return result;
}

function exhaustionReasonKo(reason: CreditCascadeExhaustionReason | "caller_reported_exhausted"): string {
  switch (reason) {
    case "http_402":
      return "HTTP 402 크레딧 부족 응답으로 UTC 자정까지 자동 차단했어요.";
    case "http_429":
      return "HTTP 429 호출 한도 초과로 UTC 자정까지 자동 차단하고 다음 풀로 넘겨요.";
    case "insufficient_quota":
      return "무료·크레딧 할당량이 소진되어 다음 클라우드 풀로 전환해요.";
    case "billing_hard_limit":
      return "지출 상한에 도달해 유료 초과 과금을 막으려 즉시 차단했어요.";
    case "safety_cutoff":
      return "일일·월간 안전선(90%)에 도달해 초과 과금 방지를 위해 다음 풀로 전환해요.";
    case "caller_reported_exhausted":
      return "직전 호출에서 소진 상태가 보고되어 다음 가용 풀로 자동 전환해요.";
  }
}

function cloudBlockReasonKo(reasonCode: string): string {
  switch (reasonCode) {
    case "not_configured":
      return "서버에 이 클라우드 풀 자격이 설정되지 않았어요.";
    case "free_pool_disabled":
      return "공유 무료 풀 활성화 플래그가 꺼져 있어요.";
    case "disabled_by_operator":
      return "운영 설정에서 자동 경로가 비활성화되어 있어요.";
    case "paid_model_blocked":
      return "허용 무료·크레딧 상한 모델 목록 밖의 유료 모델이라 호출 전에 차단했어요.";
    case "retired_model_blocked":
      return "종료된 모델이라 호출 전에 차단했어요.";
    case "free_billing_unconfirmed":
      return "계정의 무료 자격·초과 과금 차단 확인 플래그가 없어 fail-closed로 대기해요.";
    case "training_consent_required":
      return "미공개 원고 보호를 위해 학습 허용·약관 미확인 무료 티어는 동의 후에만 사용해요.";
    case "task_not_supported":
      return "요청한 모달리티 작업을 이 클라우드 풀이 지원하지 않아요.";
    default:
      return "안전 정책으로 이 클라우드 풀을 건너뛰었어요.";
  }
}

/**
 * 3단계 크레딧 소진 워터폴 실행 계획을 결정론적으로 계산하는 순수 함수.
 *
 * - Tier 1: 사용자 개인 API 키(BYOK)를 설정 순서대로 우선 배치(예산·속도 가드 적용)
 * - Tier 2: 무료·크레딧 상한 클라우드 풀을 고품질 우선순위로 자동 전환(₩0 초과 과금 차단)
 * - Tier 3: 모든 클라우드 풀 소진·차단 시 백엔드 localhost 호출 없이 클라이언트 직접 로컬 GPU 핸드오프
 */
export function planCreditCascadeRoute(
  input: CreditCascadePlanInput = {},
  options: CreditCascadePlanOptions = {},
): CreditCascadePlanResult {
  const env = options.env ?? process.env;
  const nowMs = options.nowMs ?? Date.now();
  const taskKind: CreditCascadeTaskKind = input.taskKind ?? "chat";
  const cutoffRatio = parseSafetyCutoffRatio(env);
  const utcDay = utcDayString(nowMs);
  const nextResetUtcIso = new Date(nextUtcMidnightMs(nowMs)).toISOString();
  const trainingProvidersAllowed = studioAiTrainingFreeProvidersAllowed(env, input.allowTrainingProviders);

  const exhaustedByokSet = new Set<UserByokProviderId>(input.exhaustedByokProviders ?? []);
  const exhaustedCloudSet = new Set<CreditCascadeCloudPoolId>();
  for (const token of input.exhaustedProviders ?? []) {
    if (token.startsWith("byok:")) {
      exhaustedByokSet.add(token.slice(5) as UserByokProviderId);
    } else {
      exhaustedCloudSet.add(token as CreditCascadeCloudPoolId);
    }
  }

  const waterfall: CreditCascadeWaterfallStep[] = [];
  let selectedStep: CreditCascadeWaterfallStep | null = null;
  let nextFallbackStep: CreditCascadeWaterfallStep | null = null;

  const pushStep = (step: Omit<CreditCascadeWaterfallStep, "stepIndex">) => {
    const indexed: CreditCascadeWaterfallStep = {
      stepIndex: waterfall.length + 1,
      ...step,
    };
    waterfall.push(indexed);
    if (indexed.status === "selected" && !selectedStep) {
      selectedStep = indexed;
    } else if (indexed.status === "standby" && selectedStep && !nextFallbackStep) {
      nextFallbackStep = indexed;
    }
  };

  // Tier 1: User BYOK keys in user-configured order
  const byokDescriptors = normalizeByokDescriptors(input);
  for (const descriptor of byokDescriptors) {
    const catalog = USER_BYOK_CATALOG[descriptor.provider];
    const safetyCutoffPct = descriptor.safetyCutoffPct ?? DEFAULT_BYOK_SAFETY_CUTOFF_PCT;
    const dailyBudgetUsedPct = descriptor.dailyBudgetUsedPct ?? 0;
    const rateLimitRpm = descriptor.rateLimitRpm ?? DEFAULT_BYOK_RATE_LIMIT_RPM;

    if (!descriptor.configured) {
      pushStep({
        tier: "tier1-user-byok",
        providerId: descriptor.provider,
        labelKo: catalog.labelKo,
        executionSide: "client-byok",
        status: "skipped",
        model: catalog.defaultModel,
        qualityTier: "user-byok",
        dataUsage: catalog.dataTerms.dataUsage,
        dataTermsLabel: catalog.dataTerms.dataTermsLabel,
        reasonCode: "byok_not_configured",
        reasonKo: "사용자 개인 키가 비활성 상태라 다음 경로로 넘어가요.",
        blockedUntilUtc: null,
        budgetGuard: { safetyCutoffPct, dailyBudgetUsedPct, rateLimitRpm },
      });
      continue;
    }

    if (!catalog.supportedTasks.includes(taskKind)) {
      pushStep({
        tier: "tier1-user-byok",
        providerId: descriptor.provider,
        labelKo: catalog.labelKo,
        executionSide: "client-byok",
        status: "skipped",
        model: catalog.defaultModel,
        qualityTier: "user-byok",
        dataUsage: catalog.dataTerms.dataUsage,
        dataTermsLabel: catalog.dataTerms.dataTermsLabel,
        reasonCode: "task_not_supported",
        reasonKo: "요청한 작업 유형을 이 개인 API 키 경로가 지원하지 않아요.",
        blockedUntilUtc: null,
        budgetGuard: { safetyCutoffPct, dailyBudgetUsedPct, rateLimitRpm },
      });
      continue;
    }

    const budgetExhausted = dailyBudgetUsedPct >= safetyCutoffPct;
    const isByokExhausted = Boolean(descriptor.exhausted) || exhaustedByokSet.has(descriptor.provider) || budgetExhausted;
    if (isByokExhausted) {
      pushStep({
        tier: "tier1-user-byok",
        providerId: descriptor.provider,
        labelKo: catalog.labelKo,
        executionSide: "client-byok",
        status: "exhausted",
        model: catalog.defaultModel,
        qualityTier: "user-byok",
        dataUsage: catalog.dataTerms.dataUsage,
        dataTermsLabel: catalog.dataTerms.dataTermsLabel,
        reasonCode: budgetExhausted ? "byok_budget_guard_cutoff" : "byok_quota_exhausted",
        reasonKo: budgetExhausted
          ? `개인 키 일일 예산 가드(${safetyCutoffPct}%)에 도달해 다음 경로로 안전 전환해요.`
          : "개인 API 키 할당량이 소진되어 다음 키 또는 클라우드 무료 풀로 전환해요.",
        blockedUntilUtc: nextResetUtcIso,
        budgetGuard: { safetyCutoffPct, dailyBudgetUsedPct, rateLimitRpm },
      });
      continue;
    }

    const status: CreditCascadeStepStatus = selectedStep ? "standby" : "selected";
    pushStep({
      tier: "tier1-user-byok",
      providerId: descriptor.provider,
      labelKo: catalog.labelKo,
      executionSide: "client-byok",
      status,
      model: catalog.defaultModel,
      qualityTier: "user-byok",
      dataUsage: catalog.dataTerms.dataUsage,
      dataTermsLabel: catalog.dataTerms.dataTermsLabel,
      reasonCode: status === "selected" ? "tier1_byok_primary" : "tier1_byok_standby",
      reasonKo:
        status === "selected"
          ? "사용자 개인 API 키를 최우선 순위로 선택했어요(예산·속도 가드 적용)."
          : "앞선 개인 키가 소진되면 바로 이어받을 대기 키예요.",
      blockedUntilUtc: null,
      budgetGuard: { safetyCutoffPct, dailyBudgetUsedPct, rateLimitRpm },
    });
  }

  // Tier 2: Free / Credit-Capped Cloud Pool in priority order
  const allSpecs = resolveCreditCascadeCloudPools(env);
  const specById = new Map(allSpecs.map((spec) => [spec.id, spec]));
  const orderedCloudIds: CreditCascadeCloudPoolId[] = input.preferredServiceOrder?.length
    ? [
        ...input.preferredServiceOrder.filter((id) => specById.has(id)),
        ...CREDIT_CASCADE_CLOUD_POOL_ORDER.filter((id) => !input.preferredServiceOrder?.includes(id)),
      ]
    : [...CREDIT_CASCADE_CLOUD_POOL_ORDER];

  let anyCloudConfiguredForTask = false;
  let anyCloudExhaustedForTask = false;
  let anyCloudBlockedByPolicyForTask = false;

  for (const poolId of orderedCloudIds) {
    const spec = specById.get(poolId);
    if (!spec) continue;
    const runtime = normalizedRuntimeSnapshot(options.runtimeStates?.get(poolId), nowMs);
    const poolStatus = evaluatePoolStatus(spec, runtime, cutoffRatio, trainingProvidersAllowed, nowMs);
    const taskModelInfo = spec.taskModels[taskKind];
    const resolvedModel = taskModelInfo?.model ?? spec.model;

    if (!spec.supportedTasks.includes(taskKind)) {
      pushStep({
        tier: "tier2-cloud-pool",
        providerId: spec.id,
        labelKo: spec.labelKo,
        executionSide: "server-cloud-pool",
        status: "skipped",
        model: resolvedModel,
        qualityTier: spec.qualityTier,
        dataUsage: poolStatus.dataUsage,
        dataTermsLabel: poolStatus.dataTermsLabel,
        reasonCode: "task_not_supported",
        reasonKo: cloudBlockReasonKo("task_not_supported"),
        blockedUntilUtc: null,
        budgetGuard: {
          safetyCutoffPct: Math.round(cutoffRatio * 100),
          utilizationPct: poolStatus.utilizationPct,
        },
      });
      continue;
    }

    if (spec.configured) {
      anyCloudConfiguredForTask = true;
    }

    if (spec.configured && taskModelInfo && !taskModelInfo.allowed) {
      anyCloudBlockedByPolicyForTask = true;
      const reasonCode = spec.modelBlockReason ?? "paid_model_blocked";
      pushStep({
        tier: "tier2-cloud-pool",
        providerId: spec.id,
        labelKo: spec.labelKo,
        executionSide: "server-cloud-pool",
        status: "blocked",
        model: resolvedModel,
        qualityTier: spec.qualityTier,
        dataUsage: poolStatus.dataUsage,
        dataTermsLabel: poolStatus.dataTermsLabel,
        reasonCode,
        reasonKo: cloudBlockReasonKo(reasonCode),
        blockedUntilUtc: null,
        budgetGuard: {
          safetyCutoffPct: Math.round(cutoffRatio * 100),
          utilizationPct: poolStatus.utilizationPct,
        },
      });
      continue;
    }

    const callerExhausted = exhaustedCloudSet.has(poolId);
    if (poolStatus.exhausted || callerExhausted) {
      anyCloudExhaustedForTask = true;
      const reasonCode = poolStatus.exhaustionReason ?? "caller_reported_exhausted";
      pushStep({
        tier: "tier2-cloud-pool",
        providerId: spec.id,
        labelKo: spec.labelKo,
        executionSide: "server-cloud-pool",
        status: "exhausted",
        model: resolvedModel,
        qualityTier: spec.qualityTier,
        dataUsage: poolStatus.dataUsage,
        dataTermsLabel: poolStatus.dataTermsLabel,
        reasonCode,
        reasonKo: exhaustionReasonKo(reasonCode),
        blockedUntilUtc: poolStatus.blockedUntilUtc ?? nextResetUtcIso,
        budgetGuard: {
          safetyCutoffPct: Math.round(cutoffRatio * 100),
          utilizationPct: poolStatus.utilizationPct,
        },
      });
      continue;
    }

    if (poolStatus.blocked && poolStatus.blockReason) {
      const isPolicyBlock =
        poolStatus.blockReason === "paid_model_blocked"
        || poolStatus.blockReason === "retired_model_blocked"
        || poolStatus.blockReason === "free_billing_unconfirmed"
        || poolStatus.blockReason === "training_consent_required";
      if (isPolicyBlock) anyCloudBlockedByPolicyForTask = true;
      pushStep({
        tier: "tier2-cloud-pool",
        providerId: spec.id,
        labelKo: spec.labelKo,
        executionSide: "server-cloud-pool",
        status: isPolicyBlock ? "blocked" : "skipped",
        model: resolvedModel,
        qualityTier: spec.qualityTier,
        dataUsage: poolStatus.dataUsage,
        dataTermsLabel: poolStatus.dataTermsLabel,
        reasonCode: poolStatus.blockReason,
        reasonKo: cloudBlockReasonKo(poolStatus.blockReason),
        blockedUntilUtc: poolStatus.blockedUntilUtc,
        budgetGuard: {
          safetyCutoffPct: Math.round(cutoffRatio * 100),
          utilizationPct: poolStatus.utilizationPct,
        },
      });
      continue;
    }

    const status: CreditCascadeStepStatus = selectedStep ? "standby" : "selected";
    pushStep({
      tier: "tier2-cloud-pool",
      providerId: spec.id,
      labelKo: spec.labelKo,
      executionSide: "server-cloud-pool",
      status,
      model: resolvedModel,
      qualityTier: spec.qualityTier,
      dataUsage: poolStatus.dataUsage,
      dataTermsLabel: poolStatus.dataTermsLabel,
      reasonCode: status === "selected" ? "tier2_cloud_pool_active" : "tier2_cloud_pool_standby",
      reasonKo:
        status === "selected"
          ? "초과 과금 없는 무료·크레딧 상한 클라우드 풀 중 최상위 가용 모델로 선택했어요."
          : "현재 경로가 소진되면 자동으로 이어받을 다음 고품질 클라우드 풀이에요.",
      blockedUntilUtc: null,
      budgetGuard: {
        safetyCutoffPct: Math.round(cutoffRatio * 100),
        utilizationPct: poolStatus.utilizationPct,
      },
    });
  }

  // Tier 3: Client-Direct Local AI / Local GPU Safe Handoff
  const tier3Activated = selectedStep === null;
  const localReasonCode: LocalGpuHandoffReasonCode = !tier3Activated
    ? "standby_safety_net"
    : anyCloudExhaustedForTask
      ? "all_cloud_pools_exhausted"
      : anyCloudBlockedByPolicyForTask
        ? "cloud_pools_blocked_by_policy"
        : anyCloudConfiguredForTask
          ? "cloud_pools_task_unsupported"
          : "all_cloud_pools_unconfigured";

  const localGpuHandoff = buildLocalGpuHandoffPlan(
    taskKind,
    input.localGpu,
    localReasonCode,
    tier3Activated,
  );

  for (const target of localGpuHandoff.targets) {
    pushStep({
      tier: "tier3-local-gpu",
      providerId: target.id,
      labelKo: target.labelKo,
      executionSide: "client-direct",
      status: target.status,
      model: target.recommendedModelKo,
      qualityTier: target.lane,
      lane: target.lane,
      dataUsage: "no-training",
      dataTermsLabel: "사용자 기기 안에서 직접 실행되며 외부 서버로 원고를 보내지 않아요",
      reasonCode: target.reasonCode,
      reasonKo: target.reasonKo,
      blockedUntilUtc: null,
    });
  }

  const finalSelected = selectedStep ?? waterfall[waterfall.length - 1];
  return {
    taskKind,
    activeTier: finalSelected.tier,
    selectedRoute: finalSelected,
    nextFallback: nextFallbackStep,
    waterfall,
    localGpuHandoff,
    trainingProvidersAllowed,
    invariants: {
      paidOverageBlocked: true,
      serverLocalhostProhibited: true,
      failClosed: true,
      zeroOverageGuaranteed: true,
      guaranteedZeroOverageKrwLabel: "₩0",
      safetyCutoffRatio: cutoffRatio,
    },
    utcDay,
    nextResetUtcIso,
  };
}
