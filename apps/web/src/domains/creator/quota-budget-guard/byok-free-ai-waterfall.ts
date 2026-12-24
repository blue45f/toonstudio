/**
 * BYOK 최우선 · 기능별 품질 순위 무료 AI 워터폴 & FinOps 안전핀 라우터.
 *
 * - 로컬 WebGPU · 내 집 PC 암호화 WebRTC P2P GPU · BYOK · 상업용 무료 AI 풀 = 월 기본 크레딧 차감 0.
 * - 사업자 등록 전 모드(`MEMBERSHIP_ECONOMY_POLICY`: `paymentsEnabled: false`, `creditPurchasesEnabled: false`) 기준:
 *   매월 리셋되는 월 기본 크레딧만 예외 차감(현금 구매 불가 · 커뮤니티 제한 적립 · 일/월 어뷰징 상한 · 향후 어드민 전환).
 * - Onpod L2 예외 버스트 호출 시에만:
 *   1) 비로그인 게스트 차단 + 월 기본 크레딧 잔여량 및 플랜 일일 크레딧 상한 검증
 *   2) 플랜별(free/creator/pro/team) 일/월 한도 + 단일 유저 월 전체 Onpod 풀 5% 독점 방지 상한
 *   3) `{ jobId, maxKrw, expiresAtMs }` 승인 토큰 + 단일 원장 + ₩1,000,000 전체 풀 + `maxRuntimeSeconds`
 *   4) 차단 시 카드 청구 없이 홈 P2P(0 크레딧)·로컬 WebGPU·BYOK 대안 안내 반환
 */

import {
  AI_FREE_EXHAUSTED_NOTICE_KO,
  AI_HARD_CUTOFF_PERCENT,
  AI_TASK_POLICY_TABLE,
  AI_WATERFALL_TIERS,
  BYOK_PROVIDER_CATALOG,
  CLOUDFLARE_WORKERS_AI_DAILY_NEURONS,
  ONPOD_H100_HOURLY_KRW,
  ONPOD_H100_MONTHLY_BUDGET_CAP_KRW,
  ONPOD_L2_PLAN_LIMITS,
  ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW,
  ONPOD_L2_SINGLE_USER_MONTHLY_SHARE_CAP_RATIO,
  ONPOD_L2_WALLET_OR_MONOPOLY_BLOCKED_NOTICE_KO,
  ONPOD_PRE_BUSINESS_ECONOMY_POLICY,
  type AiDataConfidentiality,
  type AiFeatureTask,
  type AiWaterfallLayerCode,
  type AiWaterfallTierId,
  type AiWaterfallTierSpec,
  type ByokProviderId,
  type ByokProviderMetadata,
  type OnpodL2PlanLimit,
  type UserMembershipPlan,
} from "./byok-free-ai-policies";
import {
  ONPOD_TOTAL_CREDIT_POOL_KRW,
  evaluateProviderQuotaGuard,
  toSafeNonNegative,
} from "./zero-overage-quota-guard";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export {
  AI_FREE_EXHAUSTED_NOTICE_KO,
  AI_HARD_CUTOFF_PERCENT,
  AI_TASK_POLICY_TABLE,
  AI_WATERFALL_TIERS,
  BYOK_PROVIDER_CATALOG,
  CLOUDFLARE_WORKERS_AI_DAILY_NEURONS,
  ONPOD_H100_HOURLY_KRW,
  ONPOD_H100_MONTHLY_BUDGET_CAP_KRW,
  ONPOD_L2_PLAN_LIMITS,
  ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW,
  ONPOD_L2_SINGLE_USER_MONTHLY_SHARE_CAP_RATIO,
  ONPOD_L2_WALLET_OR_MONOPOLY_BLOCKED_NOTICE_KO,
  ONPOD_PRE_BUSINESS_ECONOMY_POLICY,
  type AiDataConfidentiality,
  type AiFeatureTask,
  type AiWaterfallLayerCode,
  type AiWaterfallTierId,
  type AiWaterfallTierSpec,
  type ByokProviderId,
  type ByokProviderMetadata,
  type OnpodL2PlanLimit,
  type UserMembershipPlan,
};

const TIER_SPEC_BY_ID: ReadonlyMap<AiWaterfallTierId, AiWaterfallTierSpec> = new Map(
  AI_WATERFALL_TIERS.map((tier) => [tier.id, tier]),
);

const CONFIDENTIALITY_RANK: Readonly<Record<AiDataConfidentiality, number>> = Object.freeze({
  "public-only": 0,
  "private-workspace": 1,
  "unpublished-manuscript": 2,
});

function strictestConfidentiality(
  declared: AiDataConfidentiality,
  minimum: AiDataConfidentiality,
): AiDataConfidentiality {
  const declaredRank = CONFIDENTIALITY_RANK[declared] ?? 2;
  const minimumRank = CONFIDENTIALITY_RANK[minimum] ?? 2;
  return declaredRank >= minimumRank ? declared : minimum;
}

function isValidByokProviderId(value: unknown): value is ByokProviderId {
  return typeof value === "string" && Object.hasOwn(BYOK_PROVIDER_CATALOG, value);
}

function tierAllowsConfidentiality(
  tierId: AiWaterfallTierId,
  confidentiality: AiDataConfidentiality,
): boolean {
  const spec = TIER_SPEC_BY_ID.get(tierId);
  return Boolean(spec && spec.allowedConfidentialities.includes(confidentiality));
}

export interface OpenRouterPrivacyBodyFragment {
  readonly provider: {
    readonly data_collection: "deny";
  };
}

/** OpenRouter 게이트웨이 송신 전 요청 본문 `provider.data_collection === "deny"` 존재를 강제 검증한다. */
export function assertOpenRouterRequestBodyPrivacy(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const provider = (body as { readonly provider?: unknown }).provider;
  if (!provider || typeof provider !== "object") return false;
  return (provider as { readonly data_collection?: unknown }).data_collection === "deny";
}

export interface OnpodH100ApprovalToken {
  readonly jobId: string;
  readonly maxKrw: number;
  readonly expiresAtMs: number;
}

export interface OnpodL2UserWalletGuardInput {
  readonly authenticated: boolean;
  readonly plan: UserMembershipPlan;
  readonly userWalletCreditsAvailable: number;
  readonly requiredWalletCredits: number;
  readonly userDailyWalletCreditsUsed?: number;
  readonly userDailyOnpodSpentKrw: number;
  readonly userMonthlyOnpodSpentKrw: number;
}

export interface AiWaterfallRoutingRequest {
  readonly task: AiFeatureTask;
  readonly confidentiality: AiDataConfidentiality;
  readonly jobId?: string;
  readonly nowMs?: number;
  readonly byokConfigured: boolean;
  readonly byokProvider?: ByokProviderId;
  readonly onDeviceWebGpuReady: boolean;
  readonly homeP2pDesktopGpuPaired?: boolean;
  readonly preferOnDevice?: boolean;
  readonly workersAiUsedNeurons: number;
  readonly groqFreeUtilizationPercent: number;
  readonly openRouterFreeUtilizationPercent: number;
  readonly openRouterDataCollectionDeny: boolean;
  readonly geminiFreeUtilizationPercent: number;
  readonly accountCreditRemainingKrw: number;
  readonly estimatedCreditCostKrw?: number;
  readonly onpodH100MonthlySpentKrw: number;
  readonly onpodCreditPoolRemainingKrw?: number;
  readonly onpodH100EstimatedJobKrw?: number;
  readonly onpodH100ApprovalToken?: OnpodH100ApprovalToken | null;
  readonly consumedApprovalJobIds?: ReadonlySet<string>;
  readonly userWalletGuard?: OnpodL2UserWalletGuardInput;
}

export interface AiWaterfallSkipReason {
  readonly tierId: AiWaterfallTierId;
  readonly reasonCode:
    | "BYOK_NOT_CONFIGURED"
    | "BYOK_PROVIDER_INVALID"
    | "ONDEVICE_UNAVAILABLE"
    | "HOME_P2P_UNPAIRED"
    | "TASK_TIER_NOT_ALLOWED"
    | "QUOTA_EXHAUSTED_95_PERCENT"
    | "INVALID_QUOTA_TELEMETRY"
    | "OPENROUTER_DATA_COLLECTION_NOT_DENIED"
    | "CONFIDENTIALITY_BLOCKED_ON_TIER"
    | "ACCOUNT_CREDIT_INSUFFICIENT"
    | "H100_TASK_NOT_BURST_ELIGIBLE"
    | "H100_GUEST_BLOCKED"
    | "H100_USER_WALLET_CREDITS_INSUFFICIENT"
    | "H100_ANTI_MONOPOLY_OR_PLAN_CAP_REACHED"
    | "H100_INVALID_BUDGET_INPUT"
    | "H100_APPROVAL_TOKEN_INVALID_OR_EXPIRED"
    | "H100_APPROVAL_TOKEN_REPLAYED"
    | "H100_POOL_INSUFFICIENT"
    | "H100_BUDGET_CAP_REACHED";
  readonly detailKo: string;
}

export interface AiWaterfallDecision {
  readonly status: "routed" | "hard-blocked";
  readonly selectedTier: AiWaterfallTierId | null;
  readonly selectedLayer: AiWaterfallLayerCode | null;
  readonly effectiveConfidentiality: AiDataConfidentiality;
  readonly platformQuotaDebit: number;
  readonly userWalletCreditDebit: number;
  readonly overageChargeKrw: 0;
  readonly privacyProtected: boolean;
  readonly maxRuntimeSeconds: number | null;
  readonly requestHeaders: Readonly<Record<string, string>>;
  readonly requestBodyFragment?: OpenRouterPrivacyBodyFragment;
  readonly skippedTiers: readonly AiWaterfallSkipReason[];
  readonly userNoticeKo: string;
}

export function routeAiWaterfallRequest(
  request: AiWaterfallRoutingRequest,
): AiWaterfallDecision {
  const taskPolicy = AI_TASK_POLICY_TABLE[request.task];
  const effectiveConfidentiality = strictestConfidentiality(
    request.confidentiality,
    taskPolicy.minConfidentiality,
  );
  const skipped: AiWaterfallSkipReason[] = [];
  const taskAllows = (tierId: AiWaterfallTierId): boolean =>
    taskPolicy.allowedTiers.includes(tierId);

  const tryRouteOnDevice = (): AiWaterfallDecision | null => {
    if (!taskAllows("l0-ondevice")) {
      skipped.push({ tierId: "l0-ondevice", reasonCode: "TASK_TIER_NOT_ALLOWED", detailKo: "해당 작업은 로컬 WebGPU 실행 대상이 아닙니다." });
      return null;
    }
    if (request.onDeviceWebGpuReady && request.preferOnDevice !== false) {
      return {
        status: "routed",
        selectedTier: "l0-ondevice",
        selectedLayer: "L0",
        effectiveConfidentiality,
        platformQuotaDebit: 0,
        userWalletCreditDebit: 0,
        overageChargeKrw: 0,
        privacyProtected: true,
        maxRuntimeSeconds: null,
        requestHeaders: { "x-toonstudio-ai-tier": "l0-ondevice", "x-toonstudio-wallet-debit": "0" },
        skippedTiers: skipped,
        userNoticeKo: "온디바이스 WebGPU/WebNN 엔진으로 실행합니다. 월 기본 크레딧은 차감되지 않으며 원고가 외부로 전송되지 않습니다.",
      };
    }
    skipped.push({ tierId: "l0-ondevice", reasonCode: "ONDEVICE_UNAVAILABLE", detailKo: "온디바이스 WebGPU 실행이 비활성이거나 클라우드 추론을 요청했습니다." });
    return null;
  };

  const tryRouteHomeP2p = (): AiWaterfallDecision | null => {
    if (!taskAllows("l0-home-p2p-gpu")) return null;
    if (request.homeP2pDesktopGpuPaired) {
      return {
        status: "routed",
        selectedTier: "l0-home-p2p-gpu",
        selectedLayer: "L0-HOME-P2P",
        effectiveConfidentiality,
        platformQuotaDebit: 0,
        userWalletCreditDebit: 0,
        overageChargeKrw: 0,
        privacyProtected: true,
        maxRuntimeSeconds: null,
        requestHeaders: { "x-toonstudio-ai-tier": "l0-home-p2p-gpu", "x-toonstudio-wallet-debit": "0" },
        skippedTiers: skipped,
        userNoticeKo: "10초 QR·동일계정 페어링된 내 집 PC(암호화 WebRTC P2P CPU+GPU)로 오프로드했습니다. 월 기본 크레딧 차감은 0입니다.",
      };
    }
    skipped.push({ tierId: "l0-home-p2p-gpu", reasonCode: "HOME_P2P_UNPAIRED", detailKo: "페어링된 내 집 데스크톱 P2P 노드가 연결되어 있지 않습니다." });
    return null;
  };

  const tryRouteByok = (): AiWaterfallDecision | null => {
    if (!request.byokConfigured) {
      skipped.push({ tierId: "byok", reasonCode: "BYOK_NOT_CONFIGURED", detailKo: "연결된 사용자 BYOK 키가 없어 다음 레인으로 이동합니다." });
      return null;
    }
    if (!isValidByokProviderId(request.byokProvider)) {
      skipped.push({ tierId: "byok", reasonCode: "BYOK_PROVIDER_INVALID", detailKo: "허용된 BYOK 공급자 식별자가 아니므로 차단했습니다." });
      return null;
    }
    const meta = BYOK_PROVIDER_CATALOG[request.byokProvider];
    return {
      status: "routed",
      selectedTier: "byok",
      selectedLayer: "P0-BYOK",
      effectiveConfidentiality,
      platformQuotaDebit: 0,
      userWalletCreditDebit: 0,
      overageChargeKrw: 0,
      privacyProtected: meta.trainingOptOutGuaranteed,
      maxRuntimeSeconds: null,
      requestHeaders: {
        "x-toonstudio-ai-tier": "byok",
        "x-toonstudio-byok-provider": meta.id,
        "x-toonstudio-wallet-debit": "0",
      },
      requestBodyFragment: meta.id === "openrouter-byok-deny" ? { provider: { data_collection: "deny" } } : undefined,
      skippedTiers: skipped,
      userNoticeKo: meta.trainingOptOutGuaranteed
        ? resolveJosa(`사용자 ${meta.labelKo}(BYOK)(으)로 직접 연결했습니다. 월 기본 크레딧·공용 쿼터는 차감되지 않습니다.`)
        : resolveJosa(`사용자 ${meta.labelKo}(BYOK)(으)로 연결했습니다. 무료 키 약관상 학습 미사용이 보장되지 않으므로 비공개 원고 입력에 주의하세요.`),
    };
  };

  // P1-7: 명시적 preferOnDevice === true일 때 로컬 WebGPU -> 홈 P2P -> BYOK 순서로 존중
  if (request.preferOnDevice === true) {
    const local = tryRouteOnDevice();
    if (local) return local;
    const home = tryRouteHomeP2p();
    if (home) return home;
    const byok = tryRouteByok();
    if (byok) return byok;
  } else {
    const byok = tryRouteByok();
    if (byok) return byok;
    const local = tryRouteOnDevice();
    if (local) return local;
    const home = tryRouteHomeP2p();
    if (home) return home;
  }

  // Priority 2 (L1-A): 비공개 원고 안전 무료 풀 (월 기본 크레딧 차감 0, 버스트 작업은 L1-A 자동 스킵)
  const safeNeurons = toSafeNonNegative(request.workersAiUsedNeurons);
  const safeGroq = toSafeNonNegative(request.groqFreeUtilizationPercent);
  const safeOpenRouter = toSafeNonNegative(request.openRouterFreeUtilizationPercent);

  for (const tierId of taskPolicy.l1aQualityRank) {
    if (!taskAllows(tierId) || !tierAllowsConfidentiality(tierId, effectiveConfidentiality)) {
      skipped.push({ tierId, reasonCode: "TASK_TIER_NOT_ALLOWED", detailKo: "작업 정책 또는 기밀 등급상 허용되지 않은 L1-A 티어입니다." });
      continue;
    }
    if (tierId === "l1a-cloudflare-workers-ai") {
      const percent = safeNeurons === null ? null : (safeNeurons / CLOUDFLARE_WORKERS_AI_DAILY_NEURONS) * 100;
      if (percent !== null && percent < AI_HARD_CUTOFF_PERCENT) {
        return {
          status: "routed", selectedTier: tierId, selectedLayer: "L1-A", effectiveConfidentiality,
          platformQuotaDebit: 1, userWalletCreditDebit: 0, overageChargeKrw: 0, privacyProtected: true, maxRuntimeSeconds: null,
          requestHeaders: { "x-toonstudio-ai-tier": tierId, "x-toonstudio-ai-confidentiality": effectiveConfidentiality, "x-toonstudio-wallet-debit": "0" },
          skippedTiers: skipped,
          userNoticeKo: "Cloudflare Workers AI 무료 구간에서 월 기본 크레딧 차감 없이 비공개 안전 모드로 처리합니다.",
        };
      }
      skipped.push({ tierId, reasonCode: percent === null ? "INVALID_QUOTA_TELEMETRY" : "QUOTA_EXHAUSTED_95_PERCENT", detailKo: "Workers AI 사용량이 유효하지 않거나 95% 상한에 도달했습니다." });
    } else if (tierId === "l1a-groq-free") {
      if (safeGroq !== null && safeGroq < AI_HARD_CUTOFF_PERCENT) {
        return {
          status: "routed", selectedTier: tierId, selectedLayer: "L1-A", effectiveConfidentiality,
          platformQuotaDebit: 1, userWalletCreditDebit: 0, overageChargeKrw: 0, privacyProtected: true, maxRuntimeSeconds: null,
          requestHeaders: { "x-toonstudio-ai-tier": tierId, "x-toonstudio-ai-confidentiality": effectiveConfidentiality, "x-toonstudio-wallet-debit": "0" },
          skippedTiers: skipped,
          userNoticeKo: "Groq Free(학습 미사용 정책)에서 월 기본 크레딧 차감 없이 처리합니다.",
        };
      }
      skipped.push({ tierId, reasonCode: safeGroq === null ? "INVALID_QUOTA_TELEMETRY" : "QUOTA_EXHAUSTED_95_PERCENT", detailKo: "Groq Free 사용량이 유효하지 않거나 95% 상한에 도달했습니다." });
    } else if (tierId === "l1a-openrouter-free") {
      if (!request.openRouterDataCollectionDeny) {
        skipped.push({ tierId, reasonCode: "OPENROUTER_DATA_COLLECTION_NOT_DENIED", detailKo: "OpenRouter :free 호출에는 요청 본문 provider.data_collection: deny가 필수입니다." });
        continue;
      }
      if (safeOpenRouter !== null && safeOpenRouter < AI_HARD_CUTOFF_PERCENT) {
        return {
          status: "routed", selectedTier: tierId, selectedLayer: "L1-A", effectiveConfidentiality,
          platformQuotaDebit: 1, userWalletCreditDebit: 0, overageChargeKrw: 0, privacyProtected: true, maxRuntimeSeconds: null,
          requestHeaders: { "x-toonstudio-ai-tier": tierId, "x-toonstudio-ai-confidentiality": effectiveConfidentiality, "x-toonstudio-wallet-debit": "0" },
          requestBodyFragment: { provider: { data_collection: "deny" } },
          skippedTiers: skipped,
          userNoticeKo: "OpenRouter :free(본문 provider.data_collection: deny 강제)에서 월 기본 크레딧 차감 없이 처리합니다.",
        };
      }
      skipped.push({ tierId, reasonCode: safeOpenRouter === null ? "INVALID_QUOTA_TELEMETRY" : "QUOTA_EXHAUSTED_95_PERCENT", detailKo: "OpenRouter :free 사용량이 유효하지 않거나 95% 상한에 도달했습니다." });
    }
  }

  // Priority 3 (L1-B): Google Gemini Free Tier — 공개·비민감 전용 (월 기본 크레딧 차감 0)
  const safeGemini = toSafeNonNegative(request.geminiFreeUtilizationPercent);
  if (!taskAllows("l1b-gemini-free-public-only") || !tierAllowsConfidentiality("l1b-gemini-free-public-only", effectiveConfidentiality)) {
    skipped.push({ tierId: "l1b-gemini-free-public-only", reasonCode: "CONFIDENTIALITY_BLOCKED_ON_TIER", detailKo: "작업 최소 기밀도 또는 원고 등급상 Gemini Free Tier 라우팅이 금지됩니다." });
  } else if (safeGemini !== null && safeGemini < AI_HARD_CUTOFF_PERCENT) {
    return {
      status: "routed", selectedTier: "l1b-gemini-free-public-only", selectedLayer: "L1-B", effectiveConfidentiality,
      platformQuotaDebit: 1, userWalletCreditDebit: 0, overageChargeKrw: 0, privacyProtected: true, maxRuntimeSeconds: null,
      requestHeaders: { "x-toonstudio-ai-tier": "l1b-gemini-free-public-only", "x-toonstudio-ai-confidentiality": "public-only", "x-toonstudio-wallet-debit": "0" },
      skippedTiers: skipped,
      userNoticeKo: "공개 카탈로그·공개 번역 전용 Gemini Free Tier에서 월 기본 크레딧 차감 없이 처리합니다.",
    };
  } else {
    skipped.push({ tierId: "l1b-gemini-free-public-only", reasonCode: safeGemini === null ? "INVALID_QUOTA_TELEMETRY" : "QUOTA_EXHAUSTED_95_PERCENT", detailKo: "Gemini Free Tier 사용량이 유효하지 않거나 95% 상한에 도달했습니다." });
  }

  // Priority 4 (L1-C): 월 기본 크레딧 계정 풀(사업자 등록 전 모드: 매월 리셋 · 현금 구매 불가)
  const safeCredit = toSafeNonNegative(request.accountCreditRemainingKrw);
  const safeCreditCost = request.estimatedCreditCostKrw === undefined ? 10 : toSafeNonNegative(request.estimatedCreditCostKrw);
  if (taskAllows("l1c-account-credit") && safeCredit !== null && safeCreditCost !== null && safeCreditCost > 0 && safeCredit >= safeCreditCost) {
    return {
      status: "routed", selectedTier: "l1c-account-credit", selectedLayer: "L1-C", effectiveConfidentiality,
      platformQuotaDebit: safeCreditCost, userWalletCreditDebit: safeCreditCost, overageChargeKrw: 0, privacyProtected: true, maxRuntimeSeconds: null,
      requestHeaders: { "x-toonstudio-ai-tier": "l1c-account-credit" },
      skippedTiers: skipped,
      userNoticeKo: "매월 리셋되는 월 기본 크레딧 범위 내에서 처리합니다. 추가 요금은 발생하지 않습니다.",
    };
  }
  skipped.push({ tierId: "l1c-account-credit", reasonCode: "ACCOUNT_CREDIT_INSUFFICIENT", detailKo: "사용 가능한 월 기본 크레딧이 부족합니다." });

  // Priority 5 (L2): Onpod 인천 H100 크레딧 안전핀 — P0-2 + FinOps(wallet_account + 플랜 + 5% 독점방지)
  let blockedByL2FinOps = false;
  if (!taskAllows("l2-onpod-incheon-h100")) {
    skipped.push({ tierId: "l2-onpod-incheon-h100", reasonCode: "H100_TASK_NOT_BURST_ELIGIBLE", detailKo: "Onpod H100은 4K Cycles 배치, 비공개 LoRA, 초고해상도 Depth 리라이팅 3종 버스트 전용입니다." });
  } else {
    const wallet = request.userWalletGuard;
    const safeMonthlySpent = toSafeNonNegative(request.onpodH100MonthlySpentKrw);
    const safeEstimatedKrw = toSafeNonNegative(request.onpodH100EstimatedJobKrw);
    const safePoolRemaining = toSafeNonNegative(request.onpodCreditPoolRemainingKrw);
    const safeNowMs = toSafeNonNegative(request.nowMs);
    const token = request.onpodH100ApprovalToken;

    if (!wallet || !wallet.authenticated || wallet.plan === "guest" || !ONPOD_L2_PLAN_LIMITS[wallet.plan]?.allowed) {
      blockedByL2FinOps = true;
      skipped.push({ tierId: "l2-onpod-incheon-h100", reasonCode: "H100_GUEST_BLOCKED", detailKo: "비로그인 게스트는 Onpod GPU 안전핀을 호출할 수 없습니다." });
    } else if (
      safeMonthlySpent === null || safeEstimatedKrw === null || !(safeEstimatedKrw > 0)
      || safePoolRemaining === null || safeNowMs === null
    ) {
      blockedByL2FinOps = true;
      skipped.push({ tierId: "l2-onpod-incheon-h100", reasonCode: "H100_INVALID_BUDGET_INPUT", detailKo: "H100 예산·풀 잔액·현재 시각 입력이 유효하지 않습니다." });
    } else {
      const safeWalletCredits = toSafeNonNegative(wallet.userWalletCreditsAvailable);
      const safeRequiredCredits = toSafeNonNegative(wallet.requiredWalletCredits);
      const safeUserDailyCreditsUsed =
        wallet.userDailyWalletCreditsUsed === undefined ? 0 : toSafeNonNegative(wallet.userDailyWalletCreditsUsed);
      const safeUserDaily = toSafeNonNegative(wallet.userDailyOnpodSpentKrw);
      const safeUserMonthly = toSafeNonNegative(wallet.userMonthlyOnpodSpentKrw);
      const planLimit = ONPOD_L2_PLAN_LIMITS[wallet.plan];
      const planDailyCreditLimit =
        ONPOD_PRE_BUSINESS_ECONOMY_POLICY.dailyCreditLimitByPlan[
          wallet.plan as Exclude<UserMembershipPlan, "guest">
        ];
      const antiMonopolyCapKrw = Math.min(planLimit.monthlyCapKrw, ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW);

      if (
        safeWalletCredits === null
        || safeRequiredCredits === null
        || safeUserDailyCreditsUsed === null
        || !(safeRequiredCredits > 0)
        || !(safeWalletCredits >= safeRequiredCredits)
      ) {
        blockedByL2FinOps = true;
        skipped.push({ tierId: "l2-onpod-incheon-h100", reasonCode: "H100_USER_WALLET_CREDITS_INSUFFICIENT", detailKo: "월 기본 크레딧 잔여량이 부족해 Onpod GPU 호출을 차단했습니다(사업자 등록 전 모드: 매월 리셋 · 현금 구매 불가)." });
      } else if (
        safeUserDaily === null
        || safeUserMonthly === null
        || !(safeUserDailyCreditsUsed + safeRequiredCredits <= planDailyCreditLimit)
        || !(safeUserDaily + safeEstimatedKrw <= planLimit.dailyCapKrw)
        || !(safeUserMonthly + safeEstimatedKrw <= antiMonopolyCapKrw)
      ) {
        blockedByL2FinOps = true;
        skipped.push({ tierId: "l2-onpod-incheon-h100", reasonCode: "H100_ANTI_MONOPOLY_OR_PLAN_CAP_REACHED", detailKo: `플랜 일/월 어뷰징 방지 한도(일 ${planDailyCreditLimit} 크레딧) 또는 단일 유저 월 5% 독점 방지 상한(₩${antiMonopolyCapKrw.toLocaleString("en-US")})에 도달했습니다.` });
      } else if (
        !token || !request.jobId?.trim() || token.jobId !== request.jobId
        || toSafeNonNegative(token.maxKrw) === null || !(safeEstimatedKrw <= token.maxKrw)
        || !Number.isFinite(token.expiresAtMs) || !(safeNowMs <= token.expiresAtMs)
      ) {
        blockedByL2FinOps = true;
        skipped.push({ tierId: "l2-onpod-incheon-h100", reasonCode: "H100_APPROVAL_TOKEN_INVALID_OR_EXPIRED", detailKo: "유효한 일회성 승인 토큰({ jobId, maxKrw, expiresAtMs })이 필요합니다." });
      } else if (request.consumedApprovalJobIds?.has(token.jobId)) {
        blockedByL2FinOps = true;
        skipped.push({ tierId: "l2-onpod-incheon-h100", reasonCode: "H100_APPROVAL_TOKEN_REPLAYED", detailKo: "이미 사용된 일회성 H100 승인 토큰 재사용을 차단했습니다." });
      } else if (!(safePoolRemaining <= ONPOD_TOTAL_CREDIT_POOL_KRW) || !(safeEstimatedKrw <= safePoolRemaining)) {
        blockedByL2FinOps = true;
        skipped.push({ tierId: "l2-onpod-incheon-h100", reasonCode: "H100_POOL_INSUFFICIENT", detailKo: "보유 ₩1,000,000 Onpod 크레딧 풀 잔액이 부족합니다." });
      } else {
        const monthlyGuard = evaluateProviderQuotaGuard({
          providerId: "onpod-monthly-credit-krw",
          currentUsed: safeMonthlySpent,
          requestedDelta: safeEstimatedKrw,
        });
        if (monthlyGuard.decision === "hard-block") {
          blockedByL2FinOps = true;
          skipped.push({ tierId: "l2-onpod-incheon-h100", reasonCode: "H100_BUDGET_CAP_REACHED", detailKo: monthlyGuard.reasonKo });
        } else {
          const monthlyHeadroom = Math.max(0, monthlyGuard.hardBlockLimit - safeMonthlySpent);
          const userHeadroom = Math.max(0, antiMonopolyCapKrw - safeUserMonthly);
          const boundedBudgetKrw = Math.min(token.maxKrw, safePoolRemaining, monthlyHeadroom, userHeadroom);
          const maxRuntimeSeconds = Math.max(1, Math.floor((boundedBudgetKrw / ONPOD_H100_HOURLY_KRW) * 3600));
          return {
            status: "routed",
            selectedTier: "l2-onpod-incheon-h100",
            selectedLayer: "L2",
            effectiveConfidentiality,
            platformQuotaDebit: safeEstimatedKrw,
            userWalletCreditDebit: safeRequiredCredits,
            overageChargeKrw: 0,
            privacyProtected: true,
            maxRuntimeSeconds,
            requestHeaders: {
              "x-toonstudio-ai-tier": "l2-onpod-incheon-h100",
              "x-toonstudio-h100-job-id": token.jobId,
              "x-toonstudio-h100-max-runtime-sec": String(maxRuntimeSeconds),
              "x-toonstudio-wallet-debit": String(safeRequiredCredits),
              "x-toonstudio-payments-enabled": String(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.paymentsEnabled),
              "x-toonstudio-credit-purchases-enabled": String(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.creditPurchasesEnabled),
            },
            skippedTiers: skipped,
            userNoticeKo: `월 기본 크레딧(${safeRequiredCredits}) 차감 및 5% 독점 방지 한도 내(최대 ${maxRuntimeSeconds}초, 사업자 등록 전 모드: 현금 구매 불가)에서 Onpod 인천 H100 작업을 실행합니다.`,
          };
        }
      }
    }
  }

  return {
    status: "hard-blocked",
    selectedTier: null,
    selectedLayer: null,
    effectiveConfidentiality,
    platformQuotaDebit: 0,
    userWalletCreditDebit: 0,
    overageChargeKrw: 0,
    privacyProtected: true,
    maxRuntimeSeconds: null,
    requestHeaders: { "x-toonstudio-ai-tier": "hard-blocked", "x-toonstudio-overage-krw": "0" },
    skippedTiers: skipped,
    userNoticeKo: blockedByL2FinOps ? ONPOD_L2_WALLET_OR_MONOPOLY_BLOCKED_NOTICE_KO : AI_FREE_EXHAUSTED_NOTICE_KO,
  };
}
