/**
 * 3단계 AI 크레딧 자동 소진 · 추가 과금 차단 · 로컬 GPU 전환 정책 상태 머신.
 *
 * 실행 우선순위:
 *   1순위(Tier 1): 사용자가 직접 등록한 API 키(BYOK: Google Gemini · Anthropic Claude · OpenAI GPT · OpenRouter)
 *   2순위(Tier 2): 클라우드 무료·크레딧 고품질 풀 자동 소진(90% 안전 차단선 도달 시 유료 초과 과금 ₩0 차단 후 다음 풀로 회전)
 *   3순위(Tier 3): 로컬 AI · 로컬 GPU 안전 전환(브라우저 WebGPU · Ollama/llama.cpp/LM Studio · ComfyUI · 로컬 결정론 코치)
 */

import {
  CREDIT_CASCADE_SERVICES,
  CREDIT_CASCADE_STORAGE_KEY,
  DEFAULT_CREDIT_CASCADE_ORDER,
  DEFAULT_SAFETY_CUTOFF_PERCENT,
  EXHAUSTION_REASON_LABELS_KO,
  LOCAL_GPU_TIER_PROFILES,
  LOCAL_GPU_VRAM_GUIDES,
  MAX_SAFETY_CUTOFF_PERCENT,
  MIN_SAFETY_CUTOFF_PERCENT,
  type BrowserWebGpuProbe,
  type CascadeAdvancementResult,
  type CascadeExhaustionReason,
  type CreateCreditCascadeStateInput,
  type CreditCascadeExecutionPlan,
  type CreditCascadePersistedPreferences,
  type CreditCascadeServiceId,
  type CreditCascadeServiceSpec,
  type CreditCascadeState,
  type CreditCascadeTierNumber,
  type CreditCascadeTierSummary,
  type CreditCascadeTransitionEvent,
  type CreditServicePoolState,
  type LocalGpuRuntimeId,
  type LocalGpuTierProfile,
  type LocalGpuVramGuide,
  type LocalGpuVramTierId,
  type UserByokCascadeBinding,
} from "./credit-cascade-catalog";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export {
  CREDIT_CASCADE_SERVICES,
  CREDIT_CASCADE_STORAGE_KEY,
  DEFAULT_CREDIT_CASCADE_ORDER,
  DEFAULT_SAFETY_CUTOFF_PERCENT,
  EXHAUSTION_REASON_LABELS_KO,
  LOCAL_GPU_TIER_PROFILES,
  LOCAL_GPU_VRAM_GUIDES,
  MAX_SAFETY_CUTOFF_PERCENT,
  MIN_SAFETY_CUTOFF_PERCENT,
  type BrowserWebGpuProbe,
  type CascadeAdvancementResult,
  type CascadeExhaustionReason,
  type CreateCreditCascadeStateInput,
  type CreditCascadeExecutionPlan,
  type CreditCascadePersistedPreferences,
  type CreditCascadeServiceId,
  type CreditCascadeServiceSpec,
  type CreditCascadeState,
  type CreditCascadeTierNumber,
  type CreditCascadeTierSummary,
  type CreditCascadeTransitionEvent,
  type CreditServicePoolState,
  type LocalGpuRuntimeId,
  type LocalGpuTierProfile,
  type LocalGpuVramGuide,
  type LocalGpuVramTierId,
  type UserByokCascadeBinding,
};

const VALID_SERVICE_ID_SET: ReadonlySet<string> = new Set(DEFAULT_CREDIT_CASCADE_ORDER);
const VALID_VRAM_TIERS: ReadonlySet<string> = new Set<LocalGpuVramTierId>(["8gb", "12gb", "24gb-plus"]);

export function clampSafetyCutoffPercent(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SAFETY_CUTOFF_PERCENT;
  return Math.round(Math.min(MAX_SAFETY_CUTOFF_PERCENT, Math.max(MIN_SAFETY_CUTOFF_PERCENT, value)));
}

function clampUsedPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(100, Math.max(0, value)));
}

export function isCreditCascadeServiceId(value: unknown): value is CreditCascadeServiceId {
  return typeof value === "string" && VALID_SERVICE_ID_SET.has(value);
}

export function normalizeCreditCascadeOrder(
  order?: readonly unknown[] | null,
): readonly CreditCascadeServiceId[] {
  const result: CreditCascadeServiceId[] = [];
  const seen = new Set<CreditCascadeServiceId>();
  if (Array.isArray(order)) {
    for (const item of order) {
      if (isCreditCascadeServiceId(item) && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
  }
  for (const fallbackId of DEFAULT_CREDIT_CASCADE_ORDER) {
    if (!seen.has(fallbackId)) {
      seen.add(fallbackId);
      result.push(fallbackId);
    }
  }
  return Object.freeze(result);
}

export function reorderCreditService(
  order: readonly CreditCascadeServiceId[],
  serviceId: CreditCascadeServiceId,
  direction: "up" | "down",
): readonly CreditCascadeServiceId[] {
  const normalized = [...normalizeCreditCascadeOrder(order)];
  const currentIndex = normalized.indexOf(serviceId);
  if (currentIndex < 0) return Object.freeze(normalized);
  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= normalized.length) {
    return Object.freeze(normalized);
  }
  const current = normalized[currentIndex];
  const neighbor = normalized[targetIndex];
  if (!current || !neighbor) return Object.freeze(normalized);
  normalized[currentIndex] = neighbor;
  normalized[targetIndex] = current;
  return Object.freeze(normalized);
}

/**
 * SSR·jsdom 환경에서도 예외 없이 안전하게 브라우저 WebGPU 지원 여부를 점검한다.
 */
export function detectBrowserWebGpuSupport(
  navigatorCandidate?: { readonly gpu?: unknown } | null,
): BrowserWebGpuProbe {
  const nav = navigatorCandidate !== undefined
    ? navigatorCandidate
    : typeof globalThis !== "undefined" && "navigator" in globalThis
      ? (globalThis.navigator as { readonly gpu?: unknown } | undefined)
      : null;

  const hasGpu = Boolean(nav && typeof nav === "object" && "gpu" in nav && nav.gpu != null);
  if (hasGpu) {
    return Object.freeze({
      supported: true,
      statusLabelKo: "WebGPU 사용 가능",
      detailKo: "이 브라우저에서 WebGPU 어댑터를 감지했어요. 클라우드 한도 소진 시 기기 GPU로 바로 이어갈 수 있어요.",
      probeSource: "navigator.gpu",
    });
  }
  return Object.freeze({
    supported: false,
    statusLabelKo: "WebGPU 미감지 (로컬 서버 · 코치 대기)",
    detailKo: "현재 브라우저 환경에서는 WebGPU가 감지되지 않았어요. Ollama·ComfyUI 로컬 연결 또는 결정론 로컬 코치(₩0)로 전환해요.",
    probeSource: "unavailable",
  });
}

export function isTier2ServiceAvailable(
  pool: CreditServicePoolState,
  blockPaidOverage: boolean,
): boolean {
  if (!pool.enabled || pool.exhausted) return false;
  if (blockPaidOverage && pool.usedPercent >= pool.safetyCutoffPercent) return false;
  return pool.usedPercent < 100;
}

export function createCreditCascadeState(
  input: CreateCreditCascadeStateInput = {},
): CreditCascadeState {
  const tier2Order = normalizeCreditCascadeOrder(input.tier2Order);
  const exhaustedSet = new Set<CreditCascadeServiceId>(
    (input.exhaustedServices ?? []).filter(isCreditCascadeServiceId),
  );
  const disabledSet = new Set<CreditCascadeServiceId>(
    (input.disabledServices ?? []).filter(isCreditCascadeServiceId),
  );

  const pools = {} as Record<CreditCascadeServiceId, CreditServicePoolState>;
  for (const serviceId of DEFAULT_CREDIT_CASCADE_ORDER) {
    const spec = CREDIT_CASCADE_SERVICES[serviceId];
    const safetyCutoffPercent = clampSafetyCutoffPercent(
      input.safetyCutoffs?.[serviceId] ?? spec.defaultSafetyCutoffPercent,
    );
    const exhausted = exhaustedSet.has(serviceId);
    const rawUsed = input.usedPercents?.[serviceId];
    const usedPercent = exhausted
      ? Math.max(safetyCutoffPercent, clampUsedPercent(rawUsed ?? safetyCutoffPercent))
      : clampUsedPercent(rawUsed ?? 0);
    pools[serviceId] = Object.freeze({
      serviceId,
      enabled: !disabledSet.has(serviceId),
      usedPercent,
      safetyCutoffPercent,
      exhausted,
      exhaustedReason: exhausted ? "quota_exhausted" : null,
      exhaustedAtIso: null,
    });
  }

  const preferredVramTier: LocalGpuVramTierId = input.preferredVramTier && VALID_VRAM_TIERS.has(input.preferredVramTier)
    ? input.preferredVramTier
    : "12gb";

  return Object.freeze({
    tier1UserByok: input.tier1UserByok ? Object.freeze({ ...input.tier1UserByok }) : null,
    tier2Order,
    tier2Pools: Object.freeze(pools),
    blockPaidOverage: input.blockPaidOverage ?? true,
    webGpu: input.webGpu ?? detectBrowserWebGpuSupport(),
    localOllamaConnected: input.localOllamaConnected ?? false,
    localComfyUiConnected: input.localComfyUiConnected ?? false,
    preferredVramTier,
    lastTransition: input.lastTransition ?? null,
  });
}

function selectBestLocalGpuProfile(state: CreditCascadeState): LocalGpuTierProfile {
  if (state.localOllamaConnected) return LOCAL_GPU_TIER_PROFILES["ollama-local-gpu"];
  if (state.localComfyUiConnected) return LOCAL_GPU_TIER_PROFILES["comfyui-local-gpu"];
  if (state.webGpu.supported) return LOCAL_GPU_TIER_PROFILES["webgpu-browser"];
  return LOCAL_GPU_TIER_PROFILES["deterministic-local"];
}

/**
 * 3단계 실행 계획 산출:
 *   1순위: 사용자 API 키(BYOK) 연결 상태이면 최우선 실행
 *   2순위: 지정된 우선순위 순서대로 안전 차단선(기본 90%) 미만인 첫 번째 무료·크레딧 풀 선택
 *   3순위: 1·2순위 모두 미연결/소진이면 추가 과금 없이 로컬 AI · 로컬 GPU로 안전 전환
 */
export function resolveThreeTierExecutionPlan(
  state: CreditCascadeState,
): CreditCascadeExecutionPlan {
  const orderedIds = normalizeCreditCascadeOrder(state.tier2Order);
  const availableTier2Ids = orderedIds.filter((serviceId) => {
    const pool = state.tier2Pools[serviceId];
    return Boolean(pool && isTier2ServiceAvailable(pool, state.blockPaidOverage));
  });
  const totalTier2Count = orderedIds.length;
  const availableTier2Count = availableTier2Ids.length;
  const bestLocalProfile = selectBestLocalGpuProfile(state);

  const tier1Active = Boolean(state.tier1UserByok?.configured && !state.tier1UserByok.exhausted);
  const tier1ConfiguredExhausted = Boolean(state.tier1UserByok?.configured && state.tier1UserByok.exhausted);

  if (tier1Active && state.tier1UserByok) {
    const firstTier2Id = availableTier2Ids[0];
    const nextFallbackLabelKo = firstTier2Id
      ? `2순위 ${CREDIT_CASCADE_SERVICES[firstTier2Id].labelKo} (${CREDIT_CASCADE_SERVICES[firstTier2Id].bestQualityModel})`
      : `3순위 ${bestLocalProfile.shortLabelKo}`;

    const tierSummaries: readonly [CreditCascadeTierSummary, CreditCascadeTierSummary, CreditCascadeTierSummary] = Object.freeze([
      Object.freeze({
        tier: 1 as const,
        titleKo: "1순위 사용자 키",
        status: "active" as const,
        statusLabelKo: "현재 실행 중",
        detailKo: `${state.tier1UserByok.providerLabelKo} · ${state.tier1UserByok.modelId}`,
      }),
      Object.freeze({
        tier: 2 as const,
        titleKo: "2순위 무료·크레딧 자동 소진",
        status: availableTier2Count > 0 ? ("standby" as const) : ("exhausted" as const),
        statusLabelKo: availableTier2Count > 0 ? `대기 ${availableTier2Count}/${totalTier2Count}` : "모두 소진됨",
        detailKo: firstTier2Id
          ? `다음 예비: ${CREDIT_CASCADE_SERVICES[firstTier2Id].shortLabelKo} (차단선 ${state.tier2Pools[firstTier2Id].safetyCutoffPercent}%)`
          : "모든 무료·크레딧 풀이 안전 차단선에 도달했어요.",
      }),
      Object.freeze({
        tier: 3 as const,
        titleKo: "3순위 로컬 AI·GPU 전환",
        status: "standby" as const,
        statusLabelKo: "₩0 안전 대기",
        detailKo: bestLocalProfile.shortLabelKo,
      }),
    ]);

    return Object.freeze({
      activeTier: 1,
      tierLabelKo: "1순위 · 사용자 API 키(BYOK)",
      activeServiceId: null,
      activeLocalProfile: null,
      activeProviderLabelKo: state.tier1UserByok.providerLabelKo,
      activeModelId: state.tier1UserByok.modelId,
      zeroPaidOverageEnforced: state.blockPaidOverage,
      safetyCutoffPercent: null,
      headlineKo: `1순위 내 키(${state.tier1UserByok.providerLabelKo})를 최우선으로 실행해요`,
      sublineKo: resolveJosa(`내 키 한도 도달 시 ${nextFallbackLabelKo}(으)로 끊김 없이 이어가요.`),
      nextFallbackLabelKo,
      availableTier2Count,
      totalTier2Count,
      allCloudExhausted: false,
      tierSummaries,
    });
  }

  const activeTier2Id = availableTier2Ids[0] ?? null;
  if (activeTier2Id) {
    const spec = CREDIT_CASCADE_SERVICES[activeTier2Id];
    const pool = state.tier2Pools[activeTier2Id];
    const secondTier2Id = availableTier2Ids[1] ?? null;
    const nextFallbackLabelKo = secondTier2Id
      ? `2순위 ${CREDIT_CASCADE_SERVICES[secondTier2Id].labelKo}`
      : `3순위 ${bestLocalProfile.shortLabelKo} (₩0)`;

    const tierSummaries: readonly [CreditCascadeTierSummary, CreditCascadeTierSummary, CreditCascadeTierSummary] = Object.freeze([
      Object.freeze({
        tier: 1 as const,
        titleKo: "1순위 사용자 키",
        status: tier1ConfiguredExhausted ? ("exhausted" as const) : ("not-configured" as const),
        statusLabelKo: tier1ConfiguredExhausted ? "한도 도달" : "미연결",
        detailKo: tier1ConfiguredExhausted
          ? "연결한 내 키가 한도에 도달해 2순위로 자동 전환했어요."
          : "개인 키를 연결하면 가장 먼저 실행해요.",
      }),
      Object.freeze({
        tier: 2 as const,
        titleKo: "2순위 무료·크레딧 자동 소진",
        status: "active" as const,
        statusLabelKo: `실행 중 (${availableTier2Count}/${totalTier2Count})`,
        detailKo: `${spec.shortLabelKo} · 차단선 ${pool.safetyCutoffPercent}%`,
      }),
      Object.freeze({
        tier: 3 as const,
        titleKo: "3순위 로컬 AI·GPU 전환",
        status: "standby" as const,
        statusLabelKo: "₩0 자동 대기",
        detailKo: bestLocalProfile.shortLabelKo,
      }),
    ]);

    return Object.freeze({
      activeTier: 2,
      tierLabelKo: "2순위 · 무료·크레딧 고품질 자동 소진",
      activeServiceId: activeTier2Id,
      activeLocalProfile: null,
      activeProviderLabelKo: spec.labelKo,
      activeModelId: spec.bestQualityModel,
      zeroPaidOverageEnforced: state.blockPaidOverage,
      safetyCutoffPercent: pool.safetyCutoffPercent,
      headlineKo: `2순위 ${spec.labelKo} 고품질 풀로 실행 중`,
      sublineKo: resolveJosa(`안전 차단선 ${pool.safetyCutoffPercent}% 도달 시 유료 초과 과금(₩0)을 막고 ${nextFallbackLabelKo}(으)로 자동 전환해요.`),
      nextFallbackLabelKo,
      availableTier2Count,
      totalTier2Count,
      allCloudExhausted: false,
      tierSummaries,
    });
  }

  const tierSummaries: readonly [CreditCascadeTierSummary, CreditCascadeTierSummary, CreditCascadeTierSummary] = Object.freeze([
    Object.freeze({
      tier: 1 as const,
      titleKo: "1순위 사용자 키",
      status: tier1ConfiguredExhausted ? ("exhausted" as const) : ("not-configured" as const),
      statusLabelKo: tier1ConfiguredExhausted ? "한도 도달" : "미연결",
      detailKo: "개인 API 키를 연결하면 즉시 1순위로 복귀해요.",
    }),
    Object.freeze({
      tier: 2 as const,
      titleKo: "2순위 무료·크레딧 자동 소진",
      status: "exhausted" as const,
      statusLabelKo: `0/${totalTier2Count} 소진`,
      detailKo: "추가 과금 차단 정책으로 유료 전환을 멈췄어요.",
    }),
    Object.freeze({
      tier: 3 as const,
      titleKo: "3순위 로컬 AI·GPU 전환",
      status: "active" as const,
      statusLabelKo: "₩0 로컬 실행 중",
      detailKo: `${bestLocalProfile.shortLabelKo} · ${bestLocalProfile.recommendedModel}`,
    }),
  ]);

  return Object.freeze({
    activeTier: 3,
    tierLabelKo: "3순위 · 로컬 AI·GPU 안전 전환",
    activeServiceId: null,
    activeLocalProfile: bestLocalProfile,
    activeProviderLabelKo: bestLocalProfile.labelKo,
    activeModelId: bestLocalProfile.recommendedModel,
    zeroPaidOverageEnforced: true,
    safetyCutoffPercent: null,
    headlineKo: resolveJosa(`클라우드 한도 보호 · 3순위 ${bestLocalProfile.shortLabelKo}(으)로 안전 전환했어요`),
    sublineKo: "1·2순위 무료·크레딧 풀이 모두 차단선에 도달해 추가 결제를 막고 기기 내 ₩0 경로로 이어가요.",
    nextFallbackLabelKo: LOCAL_GPU_TIER_PROFILES["deterministic-local"].shortLabelKo,
    availableTier2Count: 0,
    totalTier2Count,
    allCloudExhausted: true,
    tierSummaries,
  });
}

/**
 * 특정 2순위 서비스의 한도 소진(402/429/할당량 소진/안전 차단선 도달)을 기록하고
 * 추가 과금을 차단한 채 다음 우선순위 LLM 풀 또는 3순위 로컬 GPU로 자동 회전한다.
 */
export function advanceCascadeOnExhaustion(
  state: CreditCascadeState,
  serviceId: CreditCascadeServiceId,
  reason: CascadeExhaustionReason,
  nowIso: string = new Date().toISOString(),
): CascadeAdvancementResult {
  const existingPool = state.tier2Pools[serviceId];
  const spec = CREDIT_CASCADE_SERVICES[serviceId];
  const cutoff = existingPool?.safetyCutoffPercent ?? spec.defaultSafetyCutoffPercent;
  const updatedPool: CreditServicePoolState = Object.freeze({
    serviceId,
    enabled: existingPool?.enabled ?? true,
    usedPercent: Math.max(existingPool?.usedPercent ?? 0, cutoff),
    safetyCutoffPercent: cutoff,
    exhausted: true,
    exhaustedReason: reason,
    exhaustedAtIso: nowIso,
  });

  const nextPools: Readonly<Record<CreditCascadeServiceId, CreditServicePoolState>> = Object.freeze({
    ...state.tier2Pools,
    [serviceId]: updatedPool,
  });

  const provisionalState: CreditCascadeState = Object.freeze({
    ...state,
    blockPaidOverage: true,
    tier2Pools: nextPools,
  });

  const nextPlan = resolveThreeTierExecutionPlan(provisionalState);
  const reasonLabelKo = EXHAUSTION_REASON_LABELS_KO[reason];
  const nextTargetLabelKo = nextPlan.activeTier === 3 && nextPlan.activeLocalProfile
    ? `3순위 ${nextPlan.activeLocalProfile.shortLabelKo}`
    : `${nextPlan.activeTier}순위 ${nextPlan.activeProviderLabelKo}`;

  const transition: CreditCascadeTransitionEvent = Object.freeze({
    fromServiceId: serviceId,
    fromLabelKo: spec.labelKo,
    reason,
    reasonLabelKo,
    nextTier: nextPlan.activeTier,
    nextTargetLabelKo,
    blockedPaidOverage: true,
    summaryKo: resolveJosa(`${spec.labelKo} ${reasonLabelKo} → 추가 과금(₩0) 차단 후 ${nextTargetLabelKo}(으)로 자동 전환했어요.`),
    timestampIso: nowIso,
  });

  const nextState: CreditCascadeState = Object.freeze({
    ...provisionalState,
    lastTransition: transition,
  });

  return Object.freeze({
    nextState,
    nextPlan,
    transitionedToTier3: nextPlan.activeTier === 3,
    transition,
  });
}

export function resetCreditCascadeExhaustion(
  state: CreditCascadeState,
  serviceId?: CreditCascadeServiceId,
): CreditCascadeState {
  const nextPools = { ...state.tier2Pools };
  const targetIds = serviceId ? [serviceId] : DEFAULT_CREDIT_CASCADE_ORDER;
  for (const id of targetIds) {
    const current = state.tier2Pools[id];
    nextPools[id] = Object.freeze({
      ...current,
      usedPercent: 0,
      exhausted: false,
      exhaustedReason: null,
      exhaustedAtIso: null,
    });
  }
  return Object.freeze({
    ...state,
    tier2Pools: Object.freeze(nextPools),
    lastTransition: null,
  });
}

export function setCreditServiceSafetyCutoff(
  state: CreditCascadeState,
  serviceId: CreditCascadeServiceId,
  cutoffPercent: number,
): CreditCascadeState {
  const current = state.tier2Pools[serviceId];
  const clamped = clampSafetyCutoffPercent(cutoffPercent);
  const reachedCutoff = state.blockPaidOverage && current.usedPercent >= clamped;
  const updatedPool: CreditServicePoolState = Object.freeze({
    ...current,
    safetyCutoffPercent: clamped,
    exhausted: current.exhausted || reachedCutoff,
    exhaustedReason: current.exhaustedReason ?? (reachedCutoff ? "safety_cutoff" : null),
  });
  return Object.freeze({
    ...state,
    tier2Pools: Object.freeze({
      ...state.tier2Pools,
      [serviceId]: updatedPool,
    }),
  });
}

export function extractCreditCascadePreferences(
  state: CreditCascadeState,
): CreditCascadePersistedPreferences {
  const safetyCutoffs = {} as Record<CreditCascadeServiceId, number>;
  const exhaustedServices: CreditCascadeServiceId[] = [];
  for (const serviceId of DEFAULT_CREDIT_CASCADE_ORDER) {
    const pool = state.tier2Pools[serviceId];
    safetyCutoffs[serviceId] = clampSafetyCutoffPercent(pool.safetyCutoffPercent);
    if (pool.exhausted) exhaustedServices.push(serviceId);
  }
  return Object.freeze({
    tier2Order: normalizeCreditCascadeOrder(state.tier2Order),
    safetyCutoffs: Object.freeze(safetyCutoffs),
    exhaustedServices: Object.freeze(exhaustedServices),
    preferredVramTier: state.preferredVramTier,
  });
}

export function createDefaultCreditCascadePreferences(): CreditCascadePersistedPreferences {
  const safetyCutoffs = {} as Record<CreditCascadeServiceId, number>;
  for (const serviceId of DEFAULT_CREDIT_CASCADE_ORDER) {
    safetyCutoffs[serviceId] = CREDIT_CASCADE_SERVICES[serviceId].defaultSafetyCutoffPercent;
  }
  return Object.freeze({
    tier2Order: DEFAULT_CREDIT_CASCADE_ORDER,
    safetyCutoffs: Object.freeze(safetyCutoffs),
    exhaustedServices: Object.freeze([]),
    preferredVramTier: "12gb",
  });
}

function defaultStorage(): Storage | null {
  try {
    return typeof globalThis !== "undefined" && "localStorage" in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

export function loadCreditCascadePreferences(
  storage?: Pick<Storage, "getItem"> | null,
): CreditCascadePersistedPreferences {
  const fallback = createDefaultCreditCascadePreferences();
  const targetStorage = storage === undefined ? defaultStorage() : storage;
  if (!targetStorage) return fallback;
  try {
    const raw = targetStorage.getItem(CREDIT_CASCADE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fallback;
    const record = parsed as Record<string, unknown>;
    const tier2Order = normalizeCreditCascadeOrder(
      Array.isArray(record.tier2Order) ? record.tier2Order : null,
    );
    const rawCutoffs = record.safetyCutoffs && typeof record.safetyCutoffs === "object" && !Array.isArray(record.safetyCutoffs)
      ? (record.safetyCutoffs as Record<string, unknown>)
      : {};
    const safetyCutoffs = {} as Record<CreditCascadeServiceId, number>;
    for (const serviceId of DEFAULT_CREDIT_CASCADE_ORDER) {
      const candidate = rawCutoffs[serviceId];
      safetyCutoffs[serviceId] = typeof candidate === "number"
        ? clampSafetyCutoffPercent(candidate)
        : CREDIT_CASCADE_SERVICES[serviceId].defaultSafetyCutoffPercent;
    }
    const exhaustedServices = Array.isArray(record.exhaustedServices)
      ? [...new Set(record.exhaustedServices.filter(isCreditCascadeServiceId))]
      : [];
    const preferredVramTier: LocalGpuVramTierId =
      typeof record.preferredVramTier === "string" && VALID_VRAM_TIERS.has(record.preferredVramTier)
        ? (record.preferredVramTier as LocalGpuVramTierId)
        : "12gb";

    return Object.freeze({
      tier2Order,
      safetyCutoffs: Object.freeze(safetyCutoffs),
      exhaustedServices: Object.freeze(exhaustedServices),
      preferredVramTier,
    });
  } catch {
    return fallback;
  }
}

export function saveCreditCascadePreferences(
  prefs: CreditCascadePersistedPreferences,
  storage?: Pick<Storage, "setItem"> | null,
): boolean {
  const targetStorage = storage === undefined ? defaultStorage() : storage;
  if (!targetStorage) return false;
  try {
    const sanitized: CreditCascadePersistedPreferences = {
      tier2Order: normalizeCreditCascadeOrder(prefs.tier2Order),
      safetyCutoffs: Object.fromEntries(
        DEFAULT_CREDIT_CASCADE_ORDER.map((serviceId) => [
          serviceId,
          clampSafetyCutoffPercent(prefs.safetyCutoffs[serviceId] ?? DEFAULT_SAFETY_CUTOFF_PERCENT),
        ]),
      ) as Record<CreditCascadeServiceId, number>,
      exhaustedServices: [...new Set(prefs.exhaustedServices.filter(isCreditCascadeServiceId))],
      preferredVramTier: VALID_VRAM_TIERS.has(prefs.preferredVramTier) ? prefs.preferredVramTier : "12gb",
    };
    targetStorage.setItem(CREDIT_CASCADE_STORAGE_KEY, JSON.stringify(sanitized));
    return true;
  } catch {
    return false;
  }
}
