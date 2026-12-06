import { Injectable } from "@nestjs/common";

import {
  nextUtcMidnightMs,
  parseSafetyCutoffRatio,
  utcDayString,
} from "./openai-assist/studio-free-ai-provider-catalog";
import type { EnvLike } from "./openai-assist/studio-openai-guardrails";
import { studioAiTrainingFreeProvidersAllowed } from "./studio-ai-privacy-guard";
import {
  classifyCreditExhaustionFailure,
  nextUtcMonthStartMs,
  resolveCreditCascadeCloudPools,
  USER_BYOK_CATALOG,
} from "./studio-credit-cascade-catalog";
import {
  buildLocalGpuHandoffPlan,
  recommendLocalGpuTier,
} from "./studio-credit-cascade-local-gpu";
import {
  evaluatePoolStatus,
  normalizedRuntimeSnapshot,
  planCreditCascadeRoute,
} from "./studio-credit-cascade-planner";
import {
  CREDIT_CASCADE_CLOUD_POOL_ORDER,
  CREDIT_CASCADE_EXHAUSTION_REASONS,
  CREDIT_CASCADE_TASK_KINDS,
  CREDIT_CASCADE_TIERS,
  DEFAULT_BYOK_RATE_LIMIT_RPM,
  DEFAULT_BYOK_SAFETY_CUTOFF_PCT,
  LOCAL_GPU_FALLBACK_ORDER,
  LOCAL_GPU_LANES,
  StudioCreditCascadePlanDto,
  StudioCreditCascadePlanSchema,
  USER_BYOK_PROVIDER_IDS,
  validateCreditCascadePlanInput,
  type CloudPoolQualityTier,
  type CloudPoolRuntimeState,
  type CreditCascadeCloudPoolId,
  type CreditCascadeCloudPoolSpec,
  type CreditCascadeCloudPoolStatus,
  type CreditCascadeExecutionSide,
  type CreditCascadeExhaustionReason,
  type CreditCascadeInvariants,
  type CreditCascadePlanInput,
  type CreditCascadePlanOptions,
  type CreditCascadePlanResult,
  type CreditCascadeStatusReport,
  type CreditCascadeStepStatus,
  type CreditCascadeTaskKind,
  type CreditCascadeTier,
  type CreditCascadeWaterfallStep,
  type ExhaustedProviderToken,
  type LocalGpuCapabilitiesInput,
  type LocalGpuHandoffReasonCode,
  type LocalGpuHandoffTarget,
  type LocalGpuLane,
  type LocalGpuQuantizationRecommendation,
  type LocalGpuTargetId,
  type LocalGpuVramTier,
  type Tier3LocalGpuHandoffPlan,
  type UserByokDescriptorInput,
  type UserByokProviderId,
} from "./studio-credit-cascade-types";

export {
  buildLocalGpuHandoffPlan,
  classifyCreditExhaustionFailure,
  CREDIT_CASCADE_CLOUD_POOL_ORDER,
  CREDIT_CASCADE_EXHAUSTION_REASONS,
  CREDIT_CASCADE_TASK_KINDS,
  CREDIT_CASCADE_TIERS,
  LOCAL_GPU_FALLBACK_ORDER,
  LOCAL_GPU_LANES,
  planCreditCascadeRoute,
  recommendLocalGpuTier,
  resolveCreditCascadeCloudPools,
  StudioCreditCascadePlanDto,
  StudioCreditCascadePlanSchema,
  USER_BYOK_PROVIDER_IDS,
  validateCreditCascadePlanInput,
  type CloudPoolQualityTier,
  type CloudPoolRuntimeState,
  type CreditCascadeCloudPoolId,
  type CreditCascadeCloudPoolSpec,
  type CreditCascadeCloudPoolStatus,
  type CreditCascadeExecutionSide,
  type CreditCascadeExhaustionReason,
  type CreditCascadeInvariants,
  type CreditCascadePlanInput,
  type CreditCascadePlanOptions,
  type CreditCascadePlanResult,
  type CreditCascadeStatusReport,
  type CreditCascadeStepStatus,
  type CreditCascadeTaskKind,
  type CreditCascadeTier,
  type CreditCascadeWaterfallStep,
  type ExhaustedProviderToken,
  type LocalGpuCapabilitiesInput,
  type LocalGpuHandoffReasonCode,
  type LocalGpuHandoffTarget,
  type LocalGpuLane,
  type LocalGpuQuantizationRecommendation,
  type LocalGpuTargetId,
  type LocalGpuVramTier,
  type Tier3LocalGpuHandoffPlan,
  type UserByokDescriptorInput,
  type UserByokProviderId,
};

/**
 * 3단계 크레딧 소진 워터폴 라우터 (NestJS Injectable).
 *
 * - Tier 1 (사용자 BYOK 개인 키 우선)
 * - Tier 2 (무료·크레딧 상한 클라우드 풀 고품질 자동 페일오버, ₩0 Fail-Closed)
 * - Tier 3 (클라이언트 직접 로컬 AI / 로컬 GPU 안전 핸드오프, 서버 localhost 호출 금지)
 */
@Injectable()
export class StudioCreditCascadeRouter {
  private readonly runtimeStates = new Map<CreditCascadeCloudPoolId, CloudPoolRuntimeState>();

  private getMutableState(
    providerId: CreditCascadeCloudPoolId,
    nowMs: number,
  ): CloudPoolRuntimeState {
    const normalized = normalizedRuntimeSnapshot(this.runtimeStates.get(providerId), nowMs);
    this.runtimeStates.set(providerId, normalized);
    return normalized;
  }

  /**
   * 402/429·insufficient_quota·billing_hard_limit·90% 안전선 도달 시
   * 다음 UTC 자정(한국 시간 오전 9시)까지 해당 클라우드 풀을 자동 차단한다.
   */
  markExhaustedUntilUtcMidnight(
    providerId: CreditCascadeCloudPoolId,
    reason: CreditCascadeExhaustionReason,
    nowMs = Date.now(),
  ): {
    readonly providerId: CreditCascadeCloudPoolId;
    readonly reason: CreditCascadeExhaustionReason;
    readonly blockedUntilUtc: string;
  } {
    const state = this.getMutableState(providerId, nowMs);
    const resetMs = nextUtcMidnightMs(nowMs);
    state.blockedUntilMs = resetMs;
    state.exhaustionReason = reason;
    return {
      providerId,
      reason,
      blockedUntilUtc: new Date(resetMs).toISOString(),
    };
  }

  /** 업스트림 거절 응답을 분류해 소진 사유에 해당하면 UTC 자정까지 자동 차단한다. */
  recordUpstreamFailure(
    providerId: CreditCascadeCloudPoolId,
    httpStatus: number,
    errorBodyOrCode = "",
    nowMs = Date.now(),
  ): {
    readonly exhausted: boolean;
    readonly reason: CreditCascadeExhaustionReason | null;
    readonly blockedUntilUtc: string | null;
  } {
    const reason = classifyCreditExhaustionFailure(httpStatus, errorBodyOrCode);
    if (!reason) {
      return { exhausted: false, reason: null, blockedUntilUtc: null };
    }
    const marked = this.markExhaustedUntilUtcMidnight(providerId, reason, nowMs);
    return {
      exhausted: true,
      reason: marked.reason,
      blockedUntilUtc: marked.blockedUntilUtc,
    };
  }

  /** 사용량(요청·토큰·Neurons)을 누적하고 안전선(기본 90%)에 닿으면 자동으로 소진 차단한다. */
  recordPoolUsage(
    providerId: CreditCascadeCloudPoolId,
    usage: {
      readonly requests?: number;
      readonly tokens?: number;
      readonly neurons?: number;
    },
    env: EnvLike = process.env,
    nowMs = Date.now(),
  ): {
    readonly safetyCutoffTriggered: boolean;
    readonly blockedUntilUtc: string | null;
  } {
    const state = this.getMutableState(providerId, nowMs);
    const reqDelta = Number.isSafeInteger(usage.requests) && (usage.requests ?? 0) >= 0 ? (usage.requests ?? 0) : 1;
    const tokDelta = Number.isSafeInteger(usage.tokens) && (usage.tokens ?? 0) >= 0 ? (usage.tokens ?? 0) : 0;
    const neuronDelta = Number.isSafeInteger(usage.neurons) && (usage.neurons ?? 0) >= 0 ? (usage.neurons ?? 0) : 0;

    state.usedRequests += reqDelta;
    state.usedTokens += tokDelta;
    state.usedNeurons += neuronDelta;
    state.usedMonthlyRequests += reqDelta;
    state.usedMonthlyTokens += tokDelta;

    const spec = resolveCreditCascadeCloudPools(env).find((item) => item.id === providerId);
    if (!spec) return { safetyCutoffTriggered: false, blockedUntilUtc: null };

    const cutoff = parseSafetyCutoffRatio(env);
    const safeReq = Math.max(1, Math.floor(spec.dailyRequestCap * cutoff));
    const safeTok = Math.max(1, Math.floor(spec.dailyTokenCap * cutoff));
    const safeNeurons =
      spec.dailyNeuronCap !== null ? Math.max(1, Math.floor(spec.dailyNeuronCap * cutoff)) : null;
    const safeMonthlyReq =
      spec.monthlyRequestCap !== null ? Math.max(1, Math.floor(spec.monthlyRequestCap * cutoff)) : null;
    const safeMonthlyTok =
      spec.monthlyTokenCap !== null ? Math.max(1, Math.floor(spec.monthlyTokenCap * cutoff)) : null;

    const monthlyHit =
      (safeMonthlyReq !== null && state.usedMonthlyRequests >= safeMonthlyReq)
      || (safeMonthlyTok !== null && state.usedMonthlyTokens >= safeMonthlyTok);
    const dailyHit =
      state.usedRequests >= safeReq
      || state.usedTokens >= safeTok
      || (safeNeurons !== null && state.usedNeurons >= safeNeurons);

    if (monthlyHit) {
      const resetMs = nextUtcMonthStartMs(nowMs);
      state.blockedUntilMs = resetMs;
      state.exhaustionReason = "safety_cutoff";
      return { safetyCutoffTriggered: true, blockedUntilUtc: new Date(resetMs).toISOString() };
    }
    if (dailyHit) {
      const marked = this.markExhaustedUntilUtcMidnight(providerId, "safety_cutoff", nowMs);
      return { safetyCutoffTriggered: true, blockedUntilUtc: marked.blockedUntilUtc };
    }
    return { safetyCutoffTriggered: false, blockedUntilUtc: null };
  }

  isPoolExhausted(
    providerId: CreditCascadeCloudPoolId,
    nowMs = Date.now(),
  ): {
    readonly exhausted: boolean;
    readonly reason: CreditCascadeExhaustionReason | null;
    readonly blockedUntilUtc: string | null;
  } {
    const state = this.getMutableState(providerId, nowMs);
    const activeBlock =
      state.blockedUntilMs !== null && state.blockedUntilMs > nowMs && state.exhaustionReason !== null;
    return {
      exhausted: activeBlock,
      reason: activeBlock ? state.exhaustionReason : null,
      blockedUntilUtc: activeBlock && state.blockedUntilMs !== null
        ? new Date(state.blockedUntilMs).toISOString()
        : null,
    };
  }

  getCreditCascadeStatus(
    options: {
      readonly env?: EnvLike;
      readonly nowMs?: number;
      readonly allowTrainingProviders?: boolean;
      readonly localGpu?: LocalGpuCapabilitiesInput;
    } = {},
  ): CreditCascadeStatusReport {
    const env = options.env ?? process.env;
    const nowMs = options.nowMs ?? Date.now();
    const cutoffRatio = parseSafetyCutoffRatio(env);
    const utcDay = utcDayString(nowMs);
    const nextResetUtcIso = new Date(nextUtcMidnightMs(nowMs)).toISOString();
    const trainingProvidersAllowed = studioAiTrainingFreeProvidersAllowed(
      env,
      options.allowTrainingProviders,
    );

    const specs = resolveCreditCascadeCloudPools(env);
    const pools = specs.map((spec) =>
      evaluatePoolStatus(
        spec,
        normalizedRuntimeSnapshot(this.runtimeStates.get(spec.id), nowMs),
        cutoffRatio,
        trainingProvidersAllowed,
        nowMs,
      ),
    );

    const configuredPools = pools.filter((pool) => pool.configured);
    const activePools = pools.filter((pool) => pool.active);
    const exhaustedPools = pools.filter((pool) => pool.exhausted);
    const blockedPools = configuredPools.filter((pool) => pool.blocked);

    const nextRecommendedTier: CreditCascadeTier =
      activePools.length > 0 ? "tier2-cloud-pool" : "tier3-local-gpu";

    const localReason: LocalGpuHandoffReasonCode =
      activePools.length > 0
        ? "standby_safety_net"
        : exhaustedPools.length > 0
          ? "all_cloud_pools_exhausted"
          : blockedPools.length > 0
            ? "cloud_pools_blocked_by_policy"
            : "all_cloud_pools_unconfigured";

    return {
      paidOverageBlocked: true,
      serverLocalhostProhibited: true,
      failClosed: true,
      zeroOverageGuaranteed: true,
      guaranteedZeroOverageKrwLabel: "₩0",
      safetyCutoffRatio: cutoffRatio,
      utcDay,
      nextResetUtcIso,
      trainingProvidersAllowed,
      tier1Byok: {
        priority: 1,
        secretKeysAcceptedOnServer: false,
        defaultSafetyCutoffPct: DEFAULT_BYOK_SAFETY_CUTOFF_PCT,
        defaultRateLimitRpm: DEFAULT_BYOK_RATE_LIMIT_RPM,
        supportedProviders: USER_BYOK_PROVIDER_IDS.map((id) => ({
          id,
          labelKo: USER_BYOK_CATALOG[id].labelKo,
          supportedTasks: USER_BYOK_CATALOG[id].supportedTasks,
          dataUsage: USER_BYOK_CATALOG[id].dataTerms.dataUsage,
          dataTermsLabel: USER_BYOK_CATALOG[id].dataTerms.dataTermsLabel,
        })),
      },
      tier2CloudPool: {
        priority: 2,
        defaultOrder: CREDIT_CASCADE_CLOUD_POOL_ORDER,
        configuredCount: configuredPools.length,
        activeCount: activePools.length,
        exhaustedCount: exhaustedPools.length,
        blockedCount: blockedPools.length,
        activePoolIds: activePools.map((pool) => pool.id),
        pools,
      },
      tier3LocalGpu: {
        priority: 3,
        executionSide: "client-direct",
        serverLocalhostProhibited: true,
        fallbackOrder: LOCAL_GPU_FALLBACK_ORDER,
        lanes: LOCAL_GPU_LANES,
        defaultHandoff: buildLocalGpuHandoffPlan(
          "chat",
          options.localGpu,
          localReason,
          activePools.length === 0,
        ),
      },
      nextRecommendedTier,
    };
  }

  planCreditCascadeRoute(
    input: CreditCascadePlanInput = {},
    options: {
      readonly env?: EnvLike;
      readonly nowMs?: number;
    } = {},
  ): CreditCascadePlanResult {
    return planCreditCascadeRoute(input, {
      env: options.env ?? process.env,
      nowMs: options.nowMs ?? Date.now(),
      runtimeStates: this.runtimeStates,
    });
  }
}
