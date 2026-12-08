import {
  CROSS_MCP_PIPELINE_IDS,
  CROSS_MCP_PIPELINE_PRESETS,
  CROSS_MCP_PIPELINE_SCHEMA_VERSION,
  INTENT_TO_CROSS_MCP_PIPELINE,
  resolveCrossMcpPipelineSteps,
  type CrossMcpPipelineId,
  type CrossMcpPipelineOptions,
  type CrossMcpPipelinePreset,
  type CrossMcpProviderId,
  type CrossMcpStageStep,
} from "./studio-3d-cross-mcp-pipelines";
import {
  build3dAssetRightsBomAttestation,
  computeRightsBomHmacSha256Hex,
  computeSha256Hex,
  RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION,
  verify3dAssetRightsBomAttestation,
  type RightsBom3dAttestation,
  type RightsBom3dAttestationInput,
  type RightsBom3dAttestationSigningOptions,
  type RightsBom3dAttestationVerifyOptions,
  type RightsBom3dLicenseTier,
  type RightsBom3dProviderId,
} from "./studio-3d-rights-bom-attestation";
import { MESHY_3D_PROVIDER_ID } from "./studio-meshy-provider";
import { TRIPO_3D_PROVIDER_ID } from "./studio-tripo3d-provider";

export {
  build3dAssetRightsBomAttestation,
  computeRightsBomHmacSha256Hex,
  computeSha256Hex,
  CROSS_MCP_PIPELINE_IDS,
  CROSS_MCP_PIPELINE_PRESETS,
  CROSS_MCP_PIPELINE_SCHEMA_VERSION,
  INTENT_TO_CROSS_MCP_PIPELINE,
  resolveCrossMcpPipelineSteps,
  RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION,
  verify3dAssetRightsBomAttestation,
  type CrossMcpPipelineId,
  type CrossMcpPipelineOptions,
  type CrossMcpPipelinePreset,
  type CrossMcpProviderId,
  type CrossMcpStageStep,
  type RightsBom3dAttestation,
  type RightsBom3dAttestationInput,
  type RightsBom3dAttestationSigningOptions,
  type RightsBom3dAttestationVerifyOptions,
  type RightsBom3dLicenseTier,
  type RightsBom3dProviderId,
};

export const SMART_3D_BROKER_SCHEMA_VERSION = "toonstudio.smart-3d-broker/1" as const;
export const DEFAULT_SINGLE_USER_MONOPOLY_CAP_RATIO = 0.05;

export const STUDIO_3D_SMART_INTENTS = [
  "part-prop-background",
  "character-rig-vrm",
  "skin-retexture",
  "uv-white-paint",
  "merch-3d-prototype",
  "quad-hero-architecture",
  "simple-parametric-furniture",
] as const;

export type Studio3dSmartIntent = (typeof STUDIO_3D_SMART_INTENTS)[number];

export type Smart3dRouteTarget =
  | "r2-semantic-cache"
  | "local-parametric"
  | typeof MESHY_3D_PROVIDER_ID
  | typeof TRIPO_3D_PROVIDER_ID
  | "blocked";

export type Smart3dBillingMode =
  | "zero-cost-cache"
  | "zero-cost-local"
  | "byok"
  | "server-monthly-credit"
  | "blocked";

export interface Smart3dCloudProviderAvailability {
  readonly available: boolean;
  readonly creditsExhausted?: boolean;
  readonly estimatedCredits?: number;
}

export interface Smart3dRouteInput {
  readonly intent: Studio3dSmartIntent;
  readonly r2SemanticCacheHit: boolean;
  readonly cachedAssetKey?: string;
  readonly byok?: {
    readonly meshy?: boolean;
    readonly tripo?: boolean;
  };
  readonly monthlyBaseCreditsRemaining: number;
  readonly monthlyPoolTotalCredits: number;
  readonly userMonthlyConsumedCredits: number;
  readonly maxSingleUserShareRatio?: number;
  readonly providers: {
    readonly meshy: Smart3dCloudProviderAvailability;
    readonly tripo: Smart3dCloudProviderAvailability;
    readonly localParametric: { readonly available: boolean };
  };
  readonly estimatedCreditsOverride?: number;
}

export interface Smart3dRoutePlan {
  readonly schemaVersion: typeof SMART_3D_BROKER_SCHEMA_VERSION;
  readonly intent: Studio3dSmartIntent;
  readonly allowed: boolean;
  readonly target: Smart3dRouteTarget;
  readonly providerId: typeof MESHY_3D_PROVIDER_ID | typeof TRIPO_3D_PROVIDER_ID | "local-parametric" | null;
  readonly billingMode: Smart3dBillingMode;
  readonly estimatedCredits: number;
  readonly serverCreditsCharged: number;
  readonly monopolyCapLimitCredits: number;
  readonly userRemainingUnderMonopolyCap: number;
  readonly monopolyCapTriggered: boolean;
  readonly fallbackUsed: boolean;
  readonly recommendedModel: string | null;
  readonly recommendedCrossMcpPipelineId?: CrossMcpPipelineId | null;
  readonly attemptedOrder: readonly string[];
  readonly cachedAssetKey: string | null;
  readonly reasonKo: string;
}

export interface CrossMcpPipelinePlanInput {
  readonly pipelineId: CrossMcpPipelineId;
  readonly r2SemanticCacheHit: boolean;
  readonly cachedAssetKey?: string;
  readonly byok?: {
    readonly meshy?: boolean;
    readonly tripo?: boolean;
  };
  readonly monthlyBaseCreditsRemaining: number;
  readonly monthlyPoolTotalCredits: number;
  readonly userMonthlyConsumedCredits: number;
  readonly maxSingleUserShareRatio?: number;
  readonly providers: {
    readonly meshy: Smart3dCloudProviderAvailability;
    readonly tripo: Smart3dCloudProviderAvailability;
    readonly localParametric: { readonly available: boolean };
  };
  readonly options?: CrossMcpPipelineOptions;
}

export interface CrossMcpPlannedStep extends CrossMcpStageStep {
  readonly billingMode: Smart3dBillingMode;
  readonly serverCreditsCharged: number;
}

export interface CrossMcpPipelinePlan {
  readonly schemaVersion: typeof CROSS_MCP_PIPELINE_SCHEMA_VERSION;
  readonly pipelineId: CrossMcpPipelineId;
  readonly titleKo: string;
  readonly intent: Studio3dSmartIntent;
  readonly allowed: boolean;
  readonly status: "cached" | "planned" | "fallback-local" | "blocked";
  readonly billingMode: Smart3dBillingMode;
  readonly steps: readonly CrossMcpPlannedStep[];
  readonly zeroCreditStepsCount: number;
  readonly totalEstimatedCredits: number;
  readonly serverCreditsCharged: number;
  readonly monopolyCapLimitCredits: number;
  readonly userRemainingUnderMonopolyCap: number;
  readonly monopolyCapTriggered: boolean;
  readonly fallbackUsed: boolean;
  readonly cachedAssetKey: string | null;
  readonly reasonKo: string;
}

const DEFAULT_INTENT_CREDITS: Readonly<
  Record<Studio3dSmartIntent, { readonly meshy: number; readonly tripo: number; readonly meshyModel: string; readonly tripoModel: string }>
> = Object.freeze({
  "part-prop-background": { meshy: 5, tripo: 15, meshyModel: "smart-topology", tripoModel: "P1-20260311" },
  "character-rig-vrm": { meshy: 25, tripo: 25, meshyModel: "meshy-6", tripoModel: "v3.1-20260211" },
  "skin-retexture": { meshy: 10, tripo: 10, meshyModel: "meshy-6-retexture", tripoModel: "v3.5-20260815" },
  "uv-white-paint": { meshy: 5, tripo: 10, meshyModel: "uv-unwrap", tripoModel: "v3.1-20260211" },
  "merch-3d-prototype": { meshy: 36, tripo: 36, meshyModel: "creative-lab", tripoModel: "v3.1-20260211" },
  "quad-hero-architecture": { meshy: 20, tripo: 20, meshyModel: "meshy-7", tripoModel: "P2-20260801" },
  "simple-parametric-furniture": { meshy: 0, tripo: 0, meshyModel: "local-parametric", tripoModel: "local-parametric" },
});

function assertNonNegativeFinite(value: number, fieldName: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${fieldName}는 0 이상의 유한한 숫자여야 합니다(Fail-Closed).`);
  }
  return value;
}

function assertShareRatio(value: number | undefined): number {
  const ratio = value === undefined ? DEFAULT_SINGLE_USER_MONOPOLY_CAP_RATIO : value;
  if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1) {
    throw new RangeError("maxSingleUserShareRatio는 0 초과 1 이하의 유한한 숫자여야 합니다(Fail-Closed).");
  }
  return ratio;
}

export function planSmart3dGenerationRoute(input: Smart3dRouteInput): Smart3dRoutePlan {
  if (!(STUDIO_3D_SMART_INTENTS as readonly string[]).includes(input.intent)) {
    throw new RangeError(`지원하지 않는 3D 작업 의도입니다: ${String(input.intent)}`);
  }
  const monthlyRemaining = assertNonNegativeFinite(input.monthlyBaseCreditsRemaining, "monthlyBaseCreditsRemaining");
  const poolTotal = assertNonNegativeFinite(input.monthlyPoolTotalCredits, "monthlyPoolTotalCredits");
  const userConsumed = assertNonNegativeFinite(input.userMonthlyConsumedCredits, "userMonthlyConsumedCredits");
  const shareRatio = assertShareRatio(input.maxSingleUserShareRatio);
  const overrideCredits =
    input.estimatedCreditsOverride !== undefined
      ? assertNonNegativeFinite(input.estimatedCreditsOverride, "estimatedCreditsOverride")
      : undefined;

  const defaults = DEFAULT_INTENT_CREDITS[input.intent];
  const meshyCost =
    overrideCredits ??
    (input.providers.meshy.estimatedCredits !== undefined
      ? assertNonNegativeFinite(input.providers.meshy.estimatedCredits, "providers.meshy.estimatedCredits")
      : defaults.meshy);
  const tripoCost =
    overrideCredits ??
    (input.providers.tripo.estimatedCredits !== undefined
      ? assertNonNegativeFinite(input.providers.tripo.estimatedCredits, "providers.tripo.estimatedCredits")
      : defaults.tripo);

  const monopolyCapLimitCredits = Math.floor(poolTotal * shareRatio);
  const userRemainingUnderMonopolyCap = Math.max(0, monopolyCapLimitCredits - userConsumed);
  const effectiveServerBudget = Math.min(monthlyRemaining, userRemainingUnderMonopolyCap);
  const attemptedOrder: string[] = [];

  // 1순위: R2 공용·시맨틱 캐시 히트 (0 cr)
  attemptedOrder.push("r2-semantic-cache");
  if (input.r2SemanticCacheHit) {
    return Object.freeze({
      schemaVersion: SMART_3D_BROKER_SCHEMA_VERSION,
      intent: input.intent,
      allowed: true,
      target: "r2-semantic-cache",
      providerId: null,
      billingMode: "zero-cost-cache",
      estimatedCredits: 0,
      serverCreditsCharged: 0,
      monopolyCapLimitCredits,
      userRemainingUnderMonopolyCap,
      monopolyCapTriggered: false,
      fallbackUsed: false,
      recommendedModel: "r2-shared-catalog",
      attemptedOrder: Object.freeze(attemptedOrder),
      cachedAssetKey: input.cachedAssetKey?.trim() || null,
      reasonKo: "R2 공용 시맨틱 캐시가 적중해 외부 3D 호출 없이 0크레딧으로 즉시 제공합니다.",
    });
  }

  // 2순위: 단순 파라메트릭 가구·기본 골조 → 로컬 파라메트릭 Blender (0 cr)
  if (input.intent === "simple-parametric-furniture") {
    attemptedOrder.push("local-parametric");
    if (input.providers.localParametric.available) {
      return Object.freeze({
        schemaVersion: SMART_3D_BROKER_SCHEMA_VERSION,
        intent: input.intent,
        allowed: true,
        target: "local-parametric",
        providerId: "local-parametric",
        billingMode: "zero-cost-local",
        estimatedCredits: 0,
        serverCreditsCharged: 0,
        monopolyCapLimitCredits,
        userRemainingUnderMonopolyCap,
        monopolyCapTriggered: false,
        fallbackUsed: false,
        recommendedModel: "blender-parametric",
        attemptedOrder: Object.freeze(attemptedOrder),
        cachedAssetKey: null,
        reasonKo: "단순 가구·기본 골조 작업으로 로컬 파라메트릭 Blender(0크레딧)에 바로 배정했습니다.",
      });
    }
    return Object.freeze({
      schemaVersion: SMART_3D_BROKER_SCHEMA_VERSION,
      intent: input.intent,
      allowed: false,
      target: "blocked",
      providerId: null,
      billingMode: "blocked",
      estimatedCredits: 0,
      serverCreditsCharged: 0,
      monopolyCapLimitCredits,
      userRemainingUnderMonopolyCap,
      monopolyCapTriggered: false,
      fallbackUsed: false,
      recommendedModel: null,
      attemptedOrder: Object.freeze(attemptedOrder),
      cachedAssetKey: null,
      reasonKo: "로컬 파라메트릭 Blender 엔진을 사용할 수 없어 단순 가구 생성을 차단했습니다(Fail-Closed).",
    });
  }

  let monopolyCapTriggered = false;

  const tryCloud = (
    providerKey: "meshy" | "tripo",
    isFallback: boolean,
  ): Smart3dRoutePlan | null => {
    const providerId = providerKey === "meshy" ? MESHY_3D_PROVIDER_ID : TRIPO_3D_PROVIDER_ID;
    const state = providerKey === "meshy" ? input.providers.meshy : input.providers.tripo;
    const hasByok = providerKey === "meshy" ? Boolean(input.byok?.meshy) : Boolean(input.byok?.tripo);
    const cost = providerKey === "meshy" ? meshyCost : tripoCost;
    const model = providerKey === "meshy" ? defaults.meshyModel : defaults.tripoModel;
    attemptedOrder.push(providerId);

    if (!state.available || state.creditsExhausted) return null;

    if (hasByok) {
      return Object.freeze({
        schemaVersion: SMART_3D_BROKER_SCHEMA_VERSION,
        intent: input.intent,
        allowed: true,
        target: providerId,
        providerId,
        billingMode: "byok",
        estimatedCredits: cost,
        serverCreditsCharged: 0,
        monopolyCapLimitCredits,
        userRemainingUnderMonopolyCap,
        monopolyCapTriggered: false,
        fallbackUsed: isFallback,
        recommendedModel: model,
        attemptedOrder: Object.freeze([...attemptedOrder]),
        cachedAssetKey: null,
        reasonKo: isFallback
          ? `1순위 공급자를 사용할 수 없어 사용자 BYOK 키로 ${providerId} 대체 경로를 선택했습니다.`
          : `사용자 BYOK 키를 우선 적용해 ${providerId}(${model}) 경로로 배정했습니다.`,
      });
    }

    if (cost > userRemainingUnderMonopolyCap && cost <= monthlyRemaining) {
      monopolyCapTriggered = true;
      return null;
    }
    if (cost <= effectiveServerBudget) {
      return Object.freeze({
        schemaVersion: SMART_3D_BROKER_SCHEMA_VERSION,
        intent: input.intent,
        allowed: true,
        target: providerId,
        providerId,
        billingMode: "server-monthly-credit",
        estimatedCredits: cost,
        serverCreditsCharged: cost,
        monopolyCapLimitCredits,
        userRemainingUnderMonopolyCap,
        monopolyCapTriggered: false,
        fallbackUsed: isFallback,
        recommendedModel: model,
        attemptedOrder: Object.freeze([...attemptedOrder]),
        cachedAssetKey: null,
        reasonKo: isFallback
          ? `1순위 공급자 한도·장애로 서버 월 기본 크레딧(${cost}cr)을 사용해 ${providerId}로 대체했습니다.`
          : `서버 월 기본 크레딧(${cost}cr, 1인 5% 독점 방지 캡 이내)으로 ${providerId}(${model}) 경로에 배정했습니다.`,
      });
    }
    if (cost > userRemainingUnderMonopolyCap) monopolyCapTriggered = true;
    return null;
  };

  // 4순위 의도: 고정밀 네이티브 쿼드(P2) · 8K De-light 배경 → Tripo 우선 → Meshy 폴백 → 로컬 폴백
  if (input.intent === "quad-hero-architecture") {
    const tripoPlan = tryCloud("tripo", false);
    if (tripoPlan) return tripoPlan;
    const meshyFallback = tryCloud("meshy", true);
    if (meshyFallback) return meshyFallback;
  } else {
    // 3순위 의도: 캐릭터 리깅 · 스킨 재도장 · 굿즈 시제품 · 5cr 파츠 분할 · UV 화이트모델 → Meshy 우선
    const meshyPlan = tryCloud("meshy", false);
    if (meshyPlan) return meshyPlan;
    if (input.intent === "part-prop-background" || input.intent === "skin-retexture") {
      const tripoFallback = tryCloud("tripo", true);
      if (tripoFallback) return tripoFallback;
    }
  }

  // 0크레딧·402·5% 독점 캡 초과 시 로컬 파라메트릭 Blender(0 cr) 폴백
  attemptedOrder.push("local-parametric");
  if (input.providers.localParametric.available) {
    return Object.freeze({
      schemaVersion: SMART_3D_BROKER_SCHEMA_VERSION,
      intent: input.intent,
      allowed: true,
      target: "local-parametric",
      providerId: "local-parametric",
      billingMode: "zero-cost-local",
      estimatedCredits: 0,
      serverCreditsCharged: 0,
      monopolyCapLimitCredits,
      userRemainingUnderMonopolyCap,
      monopolyCapTriggered,
      fallbackUsed: true,
      recommendedModel: "blender-parametric",
      attemptedOrder: Object.freeze(attemptedOrder),
      cachedAssetKey: null,
      reasonKo: monopolyCapTriggered
        ? "1인 월 풀 5% 독점 방지 캡 또는 서버 잔액 한도에 도달해 0크레딧 로컬 파라메트릭 Blender로 안전 전환했습니다."
        : "클라우드 크레딧 잔액이 0원이거나 402 소진 상태여서 0크레딧 로컬 파라메트릭 Blender로 안전 전환했습니다.",
    });
  }

  return Object.freeze({
    schemaVersion: SMART_3D_BROKER_SCHEMA_VERSION,
    intent: input.intent,
    allowed: false,
    target: "blocked",
    providerId: null,
    billingMode: "blocked",
    estimatedCredits: 0,
    serverCreditsCharged: 0,
    monopolyCapLimitCredits,
    userRemainingUnderMonopolyCap,
    monopolyCapTriggered,
    fallbackUsed: false,
    recommendedModel: null,
    recommendedCrossMcpPipelineId: INTENT_TO_CROSS_MCP_PIPELINE[input.intent] ?? null,
    attemptedOrder: Object.freeze(attemptedOrder),
    cachedAssetKey: null,
    reasonKo: "가용 클라우드 크레딧·BYOK 키 및 로컬 파라메트릭 폴백 경로가 모두 없어 생성을 차단했습니다(Fail-Closed).",
  });
}

/**
 * Tripo Studio(0cr 전처리·파츠·모션·업스케일) × Meshy(멀티뷰·리깅·De-lit·UV·3MF) 2단계 교차 MCP
 * 파이프라인 실행 계획을 결정론적으로 산출한다.
 */
export function planCrossMcpTwoStagePipeline(
  input: CrossMcpPipelinePlanInput,
): CrossMcpPipelinePlan {
  if (!(CROSS_MCP_PIPELINE_IDS as readonly string[]).includes(input.pipelineId)) {
    throw new RangeError(`지원하지 않는 교차 MCP 2단계 파이프라인입니다: ${String(input.pipelineId)}`);
  }
  const preset = CROSS_MCP_PIPELINE_PRESETS[input.pipelineId];
  const monthlyRemaining = assertNonNegativeFinite(
    input.monthlyBaseCreditsRemaining,
    "monthlyBaseCreditsRemaining",
  );
  const poolTotal = assertNonNegativeFinite(
    input.monthlyPoolTotalCredits,
    "monthlyPoolTotalCredits",
  );
  const userConsumed = assertNonNegativeFinite(
    input.userMonthlyConsumedCredits,
    "userMonthlyConsumedCredits",
  );
  const shareRatio = assertShareRatio(input.maxSingleUserShareRatio);
  const monopolyCapLimitCredits = Math.floor(poolTotal * shareRatio);
  const userRemainingUnderMonopolyCap = Math.max(0, monopolyCapLimitCredits - userConsumed);
  const effectiveServerBudget = Math.min(monthlyRemaining, userRemainingUnderMonopolyCap);

  const resolvedSteps = resolveCrossMcpPipelineSteps(input.pipelineId, input.options);
  const zeroCreditStepsCount = resolvedSteps.filter((step) => step.zeroCredit).length;

  // 1순위: R2 시맨틱 캐시 히트 (0cr)
  if (input.r2SemanticCacheHit) {
    return Object.freeze({
      schemaVersion: CROSS_MCP_PIPELINE_SCHEMA_VERSION,
      pipelineId: input.pipelineId,
      titleKo: preset.titleKo,
      intent: preset.intent,
      allowed: true,
      status: "cached",
      billingMode: "zero-cost-cache",
      steps: Object.freeze([]),
      zeroCreditStepsCount,
      totalEstimatedCredits: 0,
      serverCreditsCharged: 0,
      monopolyCapLimitCredits,
      userRemainingUnderMonopolyCap,
      monopolyCapTriggered: false,
      fallbackUsed: false,
      cachedAssetKey: input.cachedAssetKey?.trim() || null,
      reasonKo: "R2 공용 시맨틱 캐시가 적중해 교차 MCP 2단계 호출 없이 0크레딧으로 즉시 제공합니다.",
    });
  }

  let providersReady = true;
  let serverCreditsNeeded = 0;
  let totalEstimatedCredits = 0;
  let anyByokUsed = false;
  let anyServerCharged = false;
  const plannedSteps: CrossMcpPlannedStep[] = [];

  for (const step of resolvedSteps) {
    const providerState =
      step.providerId === TRIPO_3D_PROVIDER_ID ? input.providers.tripo : input.providers.meshy;
    const hasByok =
      step.providerId === TRIPO_3D_PROVIDER_ID
        ? Boolean(input.byok?.tripo)
        : Boolean(input.byok?.meshy);

    // 0크레딧 단계는 엔드포인트가 가용하기만 하면 유료 크레딧 소진 상태에서도 실행할 수 있다.
    if (!providerState.available || (!step.zeroCredit && providerState.creditsExhausted)) {
      providersReady = false;
      break;
    }

    totalEstimatedCredits += step.estimatedCredits;
    if (step.zeroCredit) {
      plannedSteps.push(
        Object.freeze({
          ...step,
          billingMode: "zero-cost-local",
          serverCreditsCharged: 0,
        }),
      );
    } else if (hasByok) {
      anyByokUsed = true;
      plannedSteps.push(
        Object.freeze({
          ...step,
          billingMode: "byok",
          serverCreditsCharged: 0,
        }),
      );
    } else {
      anyServerCharged = true;
      serverCreditsNeeded += step.estimatedCredits;
      plannedSteps.push(
        Object.freeze({
          ...step,
          billingMode: "server-monthly-credit",
          serverCreditsCharged: step.estimatedCredits,
        }),
      );
    }
  }

  const monopolyCapTriggered =
    providersReady && serverCreditsNeeded > userRemainingUnderMonopolyCap;
  const budgetSatisfied = providersReady && serverCreditsNeeded <= effectiveServerBudget;

  if (budgetSatisfied) {
    const billingMode: Smart3dBillingMode = anyServerCharged
      ? "server-monthly-credit"
      : anyByokUsed
        ? "byok"
        : "zero-cost-local";
    return Object.freeze({
      schemaVersion: CROSS_MCP_PIPELINE_SCHEMA_VERSION,
      pipelineId: input.pipelineId,
      titleKo: preset.titleKo,
      intent: preset.intent,
      allowed: true,
      status: "planned",
      billingMode,
      steps: Object.freeze(plannedSteps),
      zeroCreditStepsCount,
      totalEstimatedCredits,
      serverCreditsCharged: serverCreditsNeeded,
      monopolyCapLimitCredits,
      userRemainingUnderMonopolyCap,
      monopolyCapTriggered: false,
      fallbackUsed: false,
      cachedAssetKey: null,
      reasonKo: `${preset.titleKo} 2단계 교차 MCP 경로를 확정했습니다(0크레딧 단계 ${zeroCreditStepsCount}건 포함, 서버 차감 ${serverCreditsNeeded}cr).`,
    });
  }

  // 예산 초과·독점 캡·공급자 소진 시 0크레딧 로컬 파라메트릭 Blender 폴백(가능 시) 또는 Fail-Closed 차단
  if (input.providers.localParametric.available) {
    return Object.freeze({
      schemaVersion: CROSS_MCP_PIPELINE_SCHEMA_VERSION,
      pipelineId: input.pipelineId,
      titleKo: preset.titleKo,
      intent: preset.intent,
      allowed: true,
      status: "fallback-local",
      billingMode: "zero-cost-local",
      steps: Object.freeze([]),
      zeroCreditStepsCount,
      totalEstimatedCredits: 0,
      serverCreditsCharged: 0,
      monopolyCapLimitCredits,
      userRemainingUnderMonopolyCap,
      monopolyCapTriggered,
      fallbackUsed: true,
      cachedAssetKey: null,
      reasonKo: monopolyCapTriggered
        ? "교차 MCP 2단계 파이프라인이 1인 5% 독점 방지 캡을 초과해 0크레딧 로컬 파라메트릭 Blender로 전환했습니다."
        : "클라우드 공급자 미가용·402 소진 또는 잔액 부족으로 0크레딧 로컬 파라메트릭 Blender로 전환했습니다.",
    });
  }

  return Object.freeze({
    schemaVersion: CROSS_MCP_PIPELINE_SCHEMA_VERSION,
    pipelineId: input.pipelineId,
    titleKo: preset.titleKo,
    intent: preset.intent,
    allowed: false,
    status: "blocked",
    billingMode: "blocked",
    steps: Object.freeze([]),
    zeroCreditStepsCount,
    totalEstimatedCredits: 0,
    serverCreditsCharged: 0,
    monopolyCapLimitCredits,
    userRemainingUnderMonopolyCap,
    monopolyCapTriggered,
    fallbackUsed: false,
    cachedAssetKey: null,
    reasonKo:
      "교차 MCP 2단계 파이프라인의 클라우드 조건과 로컬 폴백 경로를 모두 충족하지 못해 차단했습니다(Fail-Closed).",
  });
}
