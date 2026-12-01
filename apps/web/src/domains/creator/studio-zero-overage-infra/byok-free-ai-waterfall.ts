/**
 * BYOK 최우선 · 기능별 품질 순위 무료 AI 워터폴 라우터.
 *
 * 우선순위:
 *  0. 사용자 개인 API 키(BYOK) — 플랫폼 쿼터 차감 0, 모든 비밀 등급 허용
 *  1. L0 온디바이스 WebGPU / WebNN / WASM64 — 무제한 ₩0, 미공개 원고 안전
 *  2. L1-A 비공개 원고 안전 무료 — Cloudflare Workers AI(10,000 Neurons/일) -> Groq Free -> OpenRouter `:free`(`data_collection: "deny"` 강제)
 *  3. L1-B 공개·비민감 전용 — Google Gemini Free Tier(미공개 원고·비공개 화풍 원천 금지)
 *  4. L1-C 계정 보유 크레딧
 *  5. L2 최하위 온디맨드 — Onpod 인천 H100(₩4,965/hr, 보유 ₩1,000,000 크레딧 풀 전용:
 *     ① 4K Blender/Cycles 배치 ② 작가 비공개 화풍 LoRA 파인튜닝 ③ 초고해상도 Depth/Normal 리라이팅)
 */

export const AI_HARD_CUTOFF_PERCENT = 95;
export const CLOUDFLARE_WORKERS_AI_DAILY_NEURONS = 10_000;
export const ONPOD_H100_HOURLY_KRW = 4_965;
export const ONPOD_H100_MONTHLY_BUDGET_CAP_KRW = 150_000;

export const AI_FREE_EXHAUSTED_NOTICE_KO =
  "현재 공용 무료 AI 한도가 모두 소진되어 추가 요금 발생을 막기 위해 자동 차단했습니다. 개인 API 키(BYOK)를 연결하거나 온디바이스 WebGPU 모드로 계속 작업할 수 있습니다.";

export type AiDataConfidentiality =
  | "unpublished-manuscript"
  | "private-workspace"
  | "public-only";

export type AiFeatureTask =
  | "lineart-assist"
  | "story-outline"
  | "dialogue-polish"
  | "public-tag-summary"
  | "public-translation"
  | "blender-4k-cycles-batch"
  | "private-style-lora-finetune"
  | "ultra-res-depth-relight-batch";

export type AiWaterfallTierId =
  | "byok"
  | "l0-ondevice"
  | "l1a-cloudflare-workers-ai"
  | "l1a-groq-free"
  | "l1a-openrouter-free"
  | "l1b-gemini-free-public-only"
  | "l1c-account-credit"
  | "l2-onpod-incheon-h100";

export type AiWaterfallLayerCode = "P0-BYOK" | "L0" | "L1-A" | "L1-B" | "L1-C" | "L2";

export interface AiWaterfallTierSpec {
  readonly id: AiWaterfallTierId;
  readonly priority: 0 | 1 | 2 | 3 | 4 | 5;
  readonly layer: AiWaterfallLayerCode;
  readonly nameKo: string;
  readonly trainingOptOutGuaranteed: boolean;
  readonly allowedConfidentialities: readonly AiDataConfidentiality[];
  readonly quotaSummaryKo: string;
  readonly costPerRequestKrw: number;
}

function freezeConfidentialities(
  items: readonly AiDataConfidentiality[],
): readonly AiDataConfidentiality[] {
  return Object.freeze([...items]);
}

type L1aTierId =
  | "l1a-cloudflare-workers-ai"
  | "l1a-groq-free"
  | "l1a-openrouter-free";

function freezeL1aRank(items: readonly L1aTierId[]): readonly L1aTierId[] {
  return Object.freeze([...items]);
}

export const AI_WATERFALL_TIERS: readonly AiWaterfallTierSpec[] = Object.freeze([
  Object.freeze({
    id: "byok",
    priority: 0,
    layer: "P0-BYOK",
    nameKo: "사용자 개인 API 키 (BYOK)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities([
      "unpublished-manuscript",
      "private-workspace",
      "public-only",
    ]),
    quotaSummaryKo: "플랫폼 쿼터 차감 0 · 사용자 본인 키로 직접 호출",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l0-ondevice",
    priority: 1,
    layer: "L0",
    nameKo: "온디바이스 WebGPU / WebNN / WASM64",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities([
      "unpublished-manuscript",
      "private-workspace",
      "public-only",
    ]),
    quotaSummaryKo: "무제한 ₩0 · 원본 데이터가 브라우저 밖으로 나가지 않음",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1a-cloudflare-workers-ai",
    priority: 2,
    layer: "L1-A",
    nameKo: "Cloudflare Workers AI (무료 10,000 Neurons/일)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities([
      "unpublished-manuscript",
      "private-workspace",
      "public-only",
    ]),
    quotaSummaryKo: "일 10,000 Neurons 무료 · 95%(9,500) 도달 시 자동 차단",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1a-groq-free",
    priority: 2,
    layer: "L1-A",
    nameKo: "Groq Free (학습 미사용 약관)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities([
      "unpublished-manuscript",
      "private-workspace",
      "public-only",
    ]),
    quotaSummaryKo: "초저지연 텍스트 추론 무료 티어 · 일일 한도 95% 자동 차단",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1a-openrouter-free",
    priority: 2,
    layer: "L1-A",
    nameKo: "OpenRouter :free (data_collection: deny 강제)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities([
      "unpublished-manuscript",
      "private-workspace",
      "public-only",
    ]),
    quotaSummaryKo: "data_collection: deny 헤더 강제 검증 · 일일 한도 95% 자동 차단",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1b-gemini-free-public-only",
    priority: 3,
    layer: "L1-B",
    nameKo: "Google Gemini Free Tier (공개·비민감 전용)",
    trainingOptOutGuaranteed: false,
    allowedConfidentialities: freezeConfidentialities(["public-only"]),
    quotaSummaryKo: "공개 카탈로그 요약·태그·공개 번역 전용(미공개 원고 원천 차단) · 95% 자동 차단",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1c-account-credit",
    priority: 4,
    layer: "L1-C",
    nameKo: "계정 보유 크레딧 풀",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities([
      "unpublished-manuscript",
      "private-workspace",
      "public-only",
    ]),
    quotaSummaryKo: "선불 잔액 한도 내에서만 차감(음수 잔액·초과 과금 차단)",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l2-onpod-incheon-h100",
    priority: 5,
    layer: "L2",
    nameKo: "Onpod 인천 H100 크레딧 버스트 (₩4,965/hr)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities([
      "unpublished-manuscript",
      "private-workspace",
      "public-only",
    ]),
    quotaSummaryKo: "4K Cycles 배치 · 비공개 화풍 LoRA · 초고해상도 Depth 리라이팅 3종 한정 + 일회성 승인",
    costPerRequestKrw: ONPOD_H100_HOURLY_KRW,
  }),
]);

/** 기능별 L1-A 내부 품질 우선순위. */
const FEATURE_L1A_QUALITY_RANK: Readonly<Record<AiFeatureTask, readonly L1aTierId[]>> = Object.freeze({
  "lineart-assist": freezeL1aRank([
    "l1a-cloudflare-workers-ai",
    "l1a-openrouter-free",
    "l1a-groq-free",
  ]),
  "story-outline": freezeL1aRank([
    "l1a-groq-free",
    "l1a-openrouter-free",
    "l1a-cloudflare-workers-ai",
  ]),
  "dialogue-polish": freezeL1aRank([
    "l1a-groq-free",
    "l1a-cloudflare-workers-ai",
    "l1a-openrouter-free",
  ]),
  "public-tag-summary": freezeL1aRank([
    "l1a-cloudflare-workers-ai",
    "l1a-groq-free",
    "l1a-openrouter-free",
  ]),
  "public-translation": freezeL1aRank([
    "l1a-groq-free",
    "l1a-openrouter-free",
    "l1a-cloudflare-workers-ai",
  ]),
  "blender-4k-cycles-batch": freezeL1aRank([
    "l1a-cloudflare-workers-ai",
    "l1a-openrouter-free",
    "l1a-groq-free",
  ]),
  "private-style-lora-finetune": freezeL1aRank([
    "l1a-cloudflare-workers-ai",
    "l1a-openrouter-free",
    "l1a-groq-free",
  ]),
  "ultra-res-depth-relight-batch": freezeL1aRank([
    "l1a-cloudflare-workers-ai",
    "l1a-openrouter-free",
    "l1a-groq-free",
  ]),
});

const H100_ELIGIBLE_BURST_TASKS = new Set<AiFeatureTask>([
  "blender-4k-cycles-batch",
  "private-style-lora-finetune",
  "ultra-res-depth-relight-batch",
]);

export interface AiWaterfallRoutingRequest {
  readonly task: AiFeatureTask;
  readonly confidentiality: AiDataConfidentiality;
  readonly byokConfigured: boolean;
  readonly byokProviderLabel?: string;
  readonly onDeviceWebGpuReady: boolean;
  readonly preferOnDevice?: boolean;
  readonly workersAiUsedNeurons: number;
  readonly groqFreeUtilizationPercent: number;
  readonly openRouterFreeUtilizationPercent: number;
  readonly openRouterDataCollectionDeny: boolean;
  readonly geminiFreeUtilizationPercent: number;
  readonly accountCreditRemainingKrw: number;
  readonly estimatedCreditCostKrw?: number;
  readonly onpodH100MonthlySpentKrw: number;
  readonly onpodH100EstimatedJobKrw?: number;
  readonly onpodH100OneTimeApproved?: boolean;
}

export interface AiWaterfallSkipReason {
  readonly tierId: AiWaterfallTierId;
  readonly reasonCode:
    | "BYOK_NOT_CONFIGURED"
    | "ONDEVICE_UNAVAILABLE"
    | "QUOTA_EXHAUSTED_95_PERCENT"
    | "OPENROUTER_DATA_COLLECTION_NOT_DENIED"
    | "UNPUBLISHED_MANUSCRIPT_BLOCKED_ON_GEMINI_FREE"
    | "ACCOUNT_CREDIT_INSUFFICIENT"
    | "H100_TASK_NOT_BURST_ELIGIBLE"
    | "H100_ONE_TIME_APPROVAL_REQUIRED"
    | "H100_BUDGET_CAP_REACHED";
  readonly detailKo: string;
}

export interface AiWaterfallDecision {
  readonly status: "routed" | "hard-blocked";
  readonly selectedTier: AiWaterfallTierId | null;
  readonly selectedLayer: AiWaterfallLayerCode | null;
  readonly platformQuotaDebit: number;
  readonly overageChargeKrw: 0;
  readonly privacyProtected: boolean;
  readonly requestHeaders: Readonly<Record<string, string>>;
  readonly skippedTiers: readonly AiWaterfallSkipReason[];
  readonly userNoticeKo: string;
}

export function routeAiWaterfallRequest(
  request: AiWaterfallRoutingRequest,
): AiWaterfallDecision {
  const skipped: AiWaterfallSkipReason[] = [];

  // Priority 0: 사용자 개인 API 키(BYOK) 최우선 (플랫폼 쿼터 차감 0)
  if (request.byokConfigured) {
    const provider = request.byokProviderLabel?.trim() || "개인 API 키";
    return {
      status: "routed",
      selectedTier: "byok",
      selectedLayer: "P0-BYOK",
      platformQuotaDebit: 0,
      overageChargeKrw: 0,
      privacyProtected: true,
      requestHeaders: {
        "x-toonstudio-ai-tier": "byok",
        "x-toonstudio-platform-quota-debit": "0",
      },
      skippedTiers: skipped,
      userNoticeKo: `사용자 ${provider}(BYOK)로 직접 연결했습니다. 공용 플랫폼 쿼터는 차감되지 않습니다.`,
    };
  }
  skipped.push({
    tierId: "byok",
    reasonCode: "BYOK_NOT_CONFIGURED",
    detailKo: "연결된 사용자 BYOK 키가 없어 온디바이스 및 무료 워터폴로 이동합니다.",
  });

  // Priority 1 (L0): 온디바이스 WebGPU / WebNN / WASM64
  const canRunOnDevice =
    request.onDeviceWebGpuReady
    && request.preferOnDevice !== false
    && !H100_ELIGIBLE_BURST_TASKS.has(request.task);
  if (canRunOnDevice) {
    return {
      status: "routed",
      selectedTier: "l0-ondevice",
      selectedLayer: "L0",
      platformQuotaDebit: 0,
      overageChargeKrw: 0,
      privacyProtected: true,
      requestHeaders: {
        "x-toonstudio-ai-tier": "l0-ondevice",
        "x-toonstudio-platform-quota-debit": "0",
      },
      skippedTiers: skipped,
      userNoticeKo: "온디바이스 WebGPU/WebNN 엔진으로 실행합니다. 원고 데이터가 외부 서버로 전송되지 않습니다.",
    };
  }
  skipped.push({
    tierId: "l0-ondevice",
    reasonCode: "ONDEVICE_UNAVAILABLE",
    detailKo: H100_ELIGIBLE_BURST_TASKS.has(request.task)
      ? "초고부하 4K 배치·LoRA 파인튜닝·멀티컷 리라이팅은 로컬 WebGPU 한도를 넘어 클라우드 레인으로 이동합니다."
      : "현재 기기에서 온디바이스 WebGPU/WebNN 실행이 비활성이거나 클라우드 추론을 요청했습니다.",
  });

  // Priority 2 (L1-A): 기능별 품질 순위 기반 비공개 원고 안전 무료 공급자
  const workersAiPercent =
    (Math.max(0, request.workersAiUsedNeurons) / CLOUDFLARE_WORKERS_AI_DAILY_NEURONS) * 100;

  for (const tierId of FEATURE_L1A_QUALITY_RANK[request.task]) {
    if (tierId === "l1a-cloudflare-workers-ai") {
      if (workersAiPercent < AI_HARD_CUTOFF_PERCENT) {
        return {
          status: "routed",
          selectedTier: tierId,
          selectedLayer: "L1-A",
          platformQuotaDebit: 1,
          overageChargeKrw: 0,
          privacyProtected: true,
          requestHeaders: {
            "x-toonstudio-ai-tier": tierId,
            "x-toonstudio-ai-confidentiality": request.confidentiality,
          },
          skippedTiers: skipped,
          userNoticeKo: "Cloudflare Workers AI 무료 구간(10,000 Neurons/일)에서 비공개 안전 모드로 처리합니다.",
        };
      }
      skipped.push({
        tierId,
        reasonCode: "QUOTA_EXHAUSTED_95_PERCENT",
        detailKo: `Cloudflare Workers AI 일일 사용량(${workersAiPercent.toFixed(1)}%)이 95% 안전 상한에 도달했습니다.`,
      });
      continue;
    }

    if (tierId === "l1a-groq-free") {
      if (request.groqFreeUtilizationPercent < AI_HARD_CUTOFF_PERCENT) {
        return {
          status: "routed",
          selectedTier: tierId,
          selectedLayer: "L1-A",
          platformQuotaDebit: 1,
          overageChargeKrw: 0,
          privacyProtected: true,
          requestHeaders: {
            "x-toonstudio-ai-tier": tierId,
            "x-toonstudio-ai-confidentiality": request.confidentiality,
          },
          skippedTiers: skipped,
          userNoticeKo: "Groq Free(학습 미사용 정책) 레인에서 비공개 안전 모드로 처리합니다.",
        };
      }
      skipped.push({
        tierId,
        reasonCode: "QUOTA_EXHAUSTED_95_PERCENT",
        detailKo: `Groq Free 사용량(${request.groqFreeUtilizationPercent.toFixed(1)}%)이 95% 안전 상한에 도달했습니다.`,
      });
      continue;
    }

    if (tierId === "l1a-openrouter-free") {
      if (!request.openRouterDataCollectionDeny) {
        skipped.push({
          tierId,
          reasonCode: "OPENROUTER_DATA_COLLECTION_NOT_DENIED",
          detailKo: "OpenRouter :free 호출에는 data_collection: deny 옵션 강제가 필수이므로 차단했습니다.",
        });
        continue;
      }
      if (request.openRouterFreeUtilizationPercent < AI_HARD_CUTOFF_PERCENT) {
        return {
          status: "routed",
          selectedTier: tierId,
          selectedLayer: "L1-A",
          platformQuotaDebit: 1,
          overageChargeKrw: 0,
          privacyProtected: true,
          requestHeaders: {
            "x-toonstudio-ai-tier": tierId,
            "x-openrouter-data-collection": "deny",
          },
          skippedTiers: skipped,
          userNoticeKo: "OpenRouter :free(data_collection: deny 강제) 레인에서 안전하게 처리합니다.",
        };
      }
      skipped.push({
        tierId,
        reasonCode: "QUOTA_EXHAUSTED_95_PERCENT",
        detailKo: `OpenRouter :free 사용량(${request.openRouterFreeUtilizationPercent.toFixed(1)}%)이 95% 안전 상한에 도달했습니다.`,
      });
    }
  }

  // Priority 3 (L1-B): Google Gemini Free Tier — 공개·비민감 전용(미공개 원고·비공개 화풍 원천 차단)
  if (request.confidentiality !== "public-only") {
    skipped.push({
      tierId: "l1b-gemini-free-public-only",
      reasonCode: "UNPUBLISHED_MANUSCRIPT_BLOCKED_ON_GEMINI_FREE",
      detailKo:
        "미공개 원고·비공개 화풍 데이터는 무료 티어 학습·검토 약관 방어를 위해 Gemini Free Tier로 라우팅하지 않습니다.",
    });
  } else if (request.geminiFreeUtilizationPercent < AI_HARD_CUTOFF_PERCENT) {
    return {
      status: "routed",
      selectedTier: "l1b-gemini-free-public-only",
      selectedLayer: "L1-B",
      platformQuotaDebit: 1,
      overageChargeKrw: 0,
      privacyProtected: true,
      requestHeaders: {
        "x-toonstudio-ai-tier": "l1b-gemini-free-public-only",
        "x-toonstudio-ai-confidentiality": "public-only",
      },
      skippedTiers: skipped,
      userNoticeKo: "공개 카탈로그·공개 번역 전용 Gemini Free Tier로 처리합니다.",
    };
  } else {
    skipped.push({
      tierId: "l1b-gemini-free-public-only",
      reasonCode: "QUOTA_EXHAUSTED_95_PERCENT",
      detailKo: `Gemini Free Tier 사용량(${request.geminiFreeUtilizationPercent.toFixed(1)}%)이 95% 안전 상한에 도달했습니다.`,
    });
  }

  // Priority 4 (L1-C): 계정 보유 크레딧
  const estimatedCreditCost = Math.max(1, request.estimatedCreditCostKrw ?? 10);
  if (request.accountCreditRemainingKrw >= estimatedCreditCost) {
    return {
      status: "routed",
      selectedTier: "l1c-account-credit",
      selectedLayer: "L1-C",
      platformQuotaDebit: estimatedCreditCost,
      overageChargeKrw: 0,
      privacyProtected: true,
      requestHeaders: {
        "x-toonstudio-ai-tier": "l1c-account-credit",
      },
      skippedTiers: skipped,
      userNoticeKo: "보유한 계정 선불 크레딧 범위 내에서 처리합니다. 추가 청구는 발생하지 않습니다.",
    };
  }
  skipped.push({
    tierId: "l1c-account-credit",
    reasonCode: "ACCOUNT_CREDIT_INSUFFICIENT",
    detailKo: "사용 가능한 선불 계정 크레딧이 부족합니다.",
  });

  // Priority 5 (L2): Onpod 인천 H100 (₩4,965/hr) — 보유 ₩1,000,000 크레딧 버스트 3종 한정
  const estimatedH100Krw = Math.max(100, request.onpodH100EstimatedJobKrw ?? 500);
  const projectedH100Percent =
    ((Math.max(0, request.onpodH100MonthlySpentKrw) + estimatedH100Krw)
      / ONPOD_H100_MONTHLY_BUDGET_CAP_KRW)
    * 100;

  if (!H100_ELIGIBLE_BURST_TASKS.has(request.task)) {
    skipped.push({
      tierId: "l2-onpod-incheon-h100",
      reasonCode: "H100_TASK_NOT_BURST_ELIGIBLE",
      detailKo:
        "보유 ₩1,000,000 크레딧 풀(Onpod H100)은 4K Cycles 배치, 비공개 화풍 LoRA, 초고해상도 Depth 리라이팅 3종 버스트에만 허용됩니다.",
    });
  } else if (!request.onpodH100OneTimeApproved) {
    skipped.push({
      tierId: "l2-onpod-incheon-h100",
      reasonCode: "H100_ONE_TIME_APPROVAL_REQUIRED",
      detailKo: "온디맨드 H100 크레딧 버스트 호출 전 사용자 일회성 예산 승인이 필요합니다.",
    });
  } else if (projectedH100Percent >= AI_HARD_CUTOFF_PERCENT) {
    skipped.push({
      tierId: "l2-onpod-incheon-h100",
      reasonCode: "H100_BUDGET_CAP_REACHED",
      detailKo: `월간 H100 크레딧 예산 사용률(${projectedH100Percent.toFixed(1)}%)이 95% 상한에 도달했습니다.`,
    });
  } else {
    return {
      status: "routed",
      selectedTier: "l2-onpod-incheon-h100",
      selectedLayer: "L2",
      platformQuotaDebit: estimatedH100Krw,
      overageChargeKrw: 0,
      privacyProtected: true,
      requestHeaders: {
        "x-toonstudio-ai-tier": "l2-onpod-incheon-h100",
        "x-toonstudio-h100-approved": "true",
      },
      skippedTiers: skipped,
      userNoticeKo: "일회성 승인된 크레딧 버스트 범위 안에서 Onpod 인천 H100 작업을 실행합니다.",
    };
  }

  return {
    status: "hard-blocked",
    selectedTier: null,
    selectedLayer: null,
    platformQuotaDebit: 0,
    overageChargeKrw: 0,
    privacyProtected: true,
    requestHeaders: {
      "x-toonstudio-ai-tier": "hard-blocked",
      "x-toonstudio-overage-krw": "0",
    },
    skippedTiers: skipped,
    userNoticeKo: AI_FREE_EXHAUSTED_NOTICE_KO,
  };
}
