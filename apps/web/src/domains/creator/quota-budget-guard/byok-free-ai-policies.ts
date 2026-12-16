/**
 * BYOK 최우선 AI 워터폴 정적 정책 테이블(티어 카탈로그, 작업별 최소 기밀도·허용 티어, FinOps 플랜별 한도).
 */

import {
  ACTIVITY_POINT_POLICIES,
  MEMBERSHIP_ECONOMY_POLICY,
  MEMBERSHIP_PLAN_POLICIES,
  type MembershipPlanId,
} from "@toonstudio/contracts/membership-wallet";

import { ONPOD_MONTHLY_CREDIT_CAP_KRW } from "./zero-overage-quota-guard";

export const AI_HARD_CUTOFF_PERCENT = 95;
export const CLOUDFLARE_WORKERS_AI_DAILY_NEURONS = 10_000;
export const ONPOD_H100_HOURLY_KRW = 4_965;
export const ONPOD_H100_MONTHLY_BUDGET_CAP_KRW = ONPOD_MONTHLY_CREDIT_CAP_KRW;
/** 단일 유저 월 전체 Onpod 풀 최대 점유율 상한(5% Anti-Monopoly Cap). */
export const ONPOD_L2_SINGLE_USER_MONTHLY_SHARE_CAP_RATIO = 0.05;
export const ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW = Math.floor(
  ONPOD_H100_MONTHLY_BUDGET_CAP_KRW * ONPOD_L2_SINGLE_USER_MONTHLY_SHARE_CAP_RATIO,
);

/**
 * 사업자 등록 전 모드(`packages/contracts/src/membership-wallet.ts` `MEMBERSHIP_ECONOMY_POLICY` 정본 연동).
 * Onpod 예외 버스트 소진 크레딧 명칭을 "월 기본 크레딧"으로 통일하고,
 * 현금 구매 불가·매월 리셋·커뮤니티 제한 적립·일/월 어뷰징 상한·향후 어드민 전환 가능 정책을 노출한다.
 */
export const ONPOD_PRE_BUSINESS_ECONOMY_POLICY = Object.freeze({
  creditDisplayNameKo: "월 기본 크레딧",
  mode: MEMBERSHIP_ECONOMY_POLICY.mode,
  paymentsEnabled: MEMBERSHIP_ECONOMY_POLICY.paymentsEnabled,
  creditPurchasesEnabled: MEMBERSHIP_ECONOMY_POLICY.creditPurchasesEnabled,
  studioCreditsEnabled: MEMBERSHIP_ECONOMY_POLICY.studioCreditsEnabled,
  membershipCreditsEnabled: MEMBERSHIP_ECONOMY_POLICY.membershipCreditsEnabled,
  fairUseLimitsApplyDuringBeta: MEMBERSHIP_ECONOMY_POLICY.fairUseLimitsApplyDuringBeta,
  monthlyResetEnabled: true,
  adminPaidSwitchSupported: true,
  monthlyIncludedCreditsByPlan: Object.freeze({
    free: Number(MEMBERSHIP_PLAN_POLICIES.free.entitlements["credit.monthlyIncluded"]),
    creator: Number(MEMBERSHIP_PLAN_POLICIES.creator.entitlements["credit.monthlyIncluded"]),
    pro: Number(MEMBERSHIP_PLAN_POLICIES.pro.entitlements["credit.monthlyIncluded"]),
    team: Number(MEMBERSHIP_PLAN_POLICIES.team.entitlements["credit.monthlyIncluded"]),
  } satisfies Record<MembershipPlanId, number>),
  dailyCreditLimitByPlan: Object.freeze({
    free: Number(MEMBERSHIP_PLAN_POLICIES.free.entitlements["credit.dailyLimit"]),
    creator: Number(MEMBERSHIP_PLAN_POLICIES.creator.entitlements["credit.dailyLimit"]),
    pro: Number(MEMBERSHIP_PLAN_POLICIES.pro.entitlements["credit.dailyLimit"]),
    team: Number(MEMBERSHIP_PLAN_POLICIES.team.entitlements["credit.dailyLimit"]),
  } satisfies Record<MembershipPlanId, number>),
  communityEarnCaps: Object.freeze({
    postPoints: ACTIVITY_POINT_POLICIES["community.post.created"].points,
    postDailyGrantLimit: ACTIVITY_POINT_POLICIES["community.post.created"].dailyGrantLimit,
    postCooldownSeconds: ACTIVITY_POINT_POLICIES["community.post.created"].cooldownSeconds,
    commentPoints: ACTIVITY_POINT_POLICIES["community.comment.created"].points,
    commentDailyGrantLimit: ACTIVITY_POINT_POLICIES["community.comment.created"].dailyGrantLimit,
    commentCooldownSeconds: ACTIVITY_POINT_POLICIES["community.comment.created"].cooldownSeconds,
  }),
  summaryKo:
    "사업자 등록 전 모드(paymentsEnabled: false, creditPurchasesEnabled: false)로 운영됩니다. Onpod 예외 버스트는 매월 리셋되는 월 기본 크레딧만 차감하며 현금 구매는 불가합니다. 커뮤니티 게시글·댓글 활동으로 제한 적립할 수 있고 어뷰징 방지 일/월 상한이 적용되며, 향후 어드민 패널에서 유료 구독·충전으로 즉시 전환할 수 있습니다.",
});

export const AI_FREE_EXHAUSTED_NOTICE_KO =
  "현재 공용 무료 AI 한도가 모두 소진되어 추가 요금 발생을 막기 위해 자동 차단했습니다. 개인 API 키(BYOK)를 연결하거나 온디바이스 WebGPU 모드로 계속 작업할 수 있습니다.";

export const ONPOD_L2_WALLET_OR_MONOPOLY_BLOCKED_NOTICE_KO =
  "Onpod GPU 안전핀 호출 한도 또는 월 기본 크레딧 잔여량이 부족해 카드 초과 결제 없이 자동 차단했습니다(사업자 등록 전 모드: 매월 리셋 · 현금 구매 불가). 내 집 PC P2P 연결(0 크레딧) · 로컬 WebGPU · 개인 API 키(BYOK)로 계속 작업할 수 있습니다.";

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
  | "l0-home-p2p-gpu"
  | "l1a-cloudflare-workers-ai"
  | "l1a-groq-free"
  | "l1a-openrouter-free"
  | "l1b-gemini-free-public-only"
  | "l1c-account-credit"
  | "l2-onpod-incheon-h100";

export type AiWaterfallLayerCode = "P0-BYOK" | "L0" | "L0-HOME-P2P" | "L1-A" | "L1-B" | "L1-C" | "L2";

export type UserMembershipPlan = "guest" | "free" | "creator" | "pro" | "team";

export interface OnpodL2PlanLimit {
  readonly allowed: boolean;
  readonly dailyCapKrw: number;
  readonly monthlyCapKrw: number;
}

export const ONPOD_L2_PLAN_LIMITS: Readonly<Record<UserMembershipPlan, OnpodL2PlanLimit>> =
  Object.freeze({
    guest: Object.freeze({ allowed: false, dailyCapKrw: 0, monthlyCapKrw: 0 }),
    free: Object.freeze({ allowed: true, dailyCapKrw: 2_500, monthlyCapKrw: 5_000 }),
    creator: Object.freeze({ allowed: true, dailyCapKrw: 5_000, monthlyCapKrw: ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW }),
    pro: Object.freeze({ allowed: true, dailyCapKrw: ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW, monthlyCapKrw: ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW }),
    team: Object.freeze({ allowed: true, dailyCapKrw: ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW, monthlyCapKrw: ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW }),
  });

export type ByokProviderId =
  | "openai-api"
  | "anthropic-api"
  | "cloudflare-workers-ai-byok"
  | "groq-byok"
  | "openrouter-byok-deny"
  | "gemini-paid-api"
  | "gemini-free-key";

export interface ByokProviderMetadata {
  readonly id: ByokProviderId;
  readonly labelKo: string;
  readonly trainingOptOutGuaranteed: boolean;
}

export const BYOK_PROVIDER_CATALOG: Readonly<Record<ByokProviderId, ByokProviderMetadata>> =
  Object.freeze({
    "openai-api": Object.freeze({ id: "openai-api", labelKo: "OpenAI API 키", trainingOptOutGuaranteed: true }),
    "anthropic-api": Object.freeze({ id: "anthropic-api", labelKo: "Anthropic API 키", trainingOptOutGuaranteed: true }),
    "cloudflare-workers-ai-byok": Object.freeze({ id: "cloudflare-workers-ai-byok", labelKo: "Cloudflare Workers AI 개인 키", trainingOptOutGuaranteed: true }),
    "groq-byok": Object.freeze({ id: "groq-byok", labelKo: "Groq 개인 API 키", trainingOptOutGuaranteed: true }),
    "openrouter-byok-deny": Object.freeze({ id: "openrouter-byok-deny", labelKo: "OpenRouter 개인 키(deny)", trainingOptOutGuaranteed: true }),
    "gemini-paid-api": Object.freeze({ id: "gemini-paid-api", labelKo: "Google Gemini 유료 API 키", trainingOptOutGuaranteed: true }),
    "gemini-free-key": Object.freeze({ id: "gemini-free-key", labelKo: "Google Gemini 무료 API 키", trainingOptOutGuaranteed: false }),
  });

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

export const AI_WATERFALL_TIERS: readonly AiWaterfallTierSpec[] = Object.freeze([
  Object.freeze({
    id: "byok",
    priority: 0,
    layer: "P0-BYOK",
    nameKo: "사용자 개인 API 키 (BYOK)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities(["unpublished-manuscript", "private-workspace", "public-only"]),
    quotaSummaryKo: "월 기본 크레딧 차감 0 · 플랫폼 쿼터 차감 0 · 사용자 본인 키 직접 호출",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l0-ondevice",
    priority: 1,
    layer: "L0",
    nameKo: "온디바이스 WebGPU / WebNN / WASM64",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities(["unpublished-manuscript", "private-workspace", "public-only"]),
    quotaSummaryKo: "월 기본 크레딧 차감 0 · 무제한 ₩0 · 외부 전송 0B",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l0-home-p2p-gpu",
    priority: 1,
    layer: "L0-HOME-P2P",
    nameKo: "내 집 PC 암호화 WebRTC P2P (CPU+GPU 오프로드)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities(["unpublished-manuscript", "private-workspace", "public-only"]),
    quotaSummaryKo: "월 기본 크레딧 차감 0 · 10초 QR/동일계정 자동 페어링 · DTLS 종단간 암호화",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1a-cloudflare-workers-ai",
    priority: 2,
    layer: "L1-A",
    nameKo: "Cloudflare Workers AI (무료 10,000 Neurons/일)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities(["unpublished-manuscript", "private-workspace", "public-only"]),
    quotaSummaryKo: "월 기본 크레딧 차감 0 · 일 10,000 Neurons 무료 · 95% 차단",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1a-groq-free",
    priority: 2,
    layer: "L1-A",
    nameKo: "Groq Free (학습 미사용 약관)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities(["unpublished-manuscript", "private-workspace", "public-only"]),
    quotaSummaryKo: "월 기본 크레딧 차감 0 · 일일 한도 95% 차단",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1a-openrouter-free",
    priority: 2,
    layer: "L1-A",
    nameKo: "OpenRouter :free (provider.data_collection: deny 강제)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities(["unpublished-manuscript", "private-workspace", "public-only"]),
    quotaSummaryKo: "월 기본 크레딧 차감 0 · 본문 provider.data_collection: deny 필수",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1b-gemini-free-public-only",
    priority: 3,
    layer: "L1-B",
    nameKo: "Google Gemini Free Tier (공개·비민감 전용)",
    trainingOptOutGuaranteed: false,
    allowedConfidentialities: freezeConfidentialities(["public-only"]),
    quotaSummaryKo: "월 기본 크레딧 차감 0 · 공개 카탈로그 전용(미공개 원고 원천 차단)",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l1c-account-credit",
    priority: 4,
    layer: "L1-C",
    nameKo: "월 기본 크레딧 계정 풀",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities(["unpublished-manuscript", "private-workspace", "public-only"]),
    quotaSummaryKo: "매월 리셋 월 기본 크레딧 한도 내 차감(사업자 등록 전 모드: 현금 구매 불가)",
    costPerRequestKrw: 0,
  }),
  Object.freeze({
    id: "l2-onpod-incheon-h100",
    priority: 5,
    layer: "L2",
    nameKo: "Onpod 인천 H100 크레딧 버스트 (₩4,965/hr)",
    trainingOptOutGuaranteed: true,
    allowedConfidentialities: freezeConfidentialities(["unpublished-manuscript", "private-workspace", "public-only"]),
    quotaSummaryKo: "월 기본 크레딧 차감(매월 리셋·현금 구매 불가) + 플랜별 일/월 한도 + 단일 유저 월 5% 독점 방지 + 일회성 승인 토큰",
    costPerRequestKrw: ONPOD_H100_HOURLY_KRW,
  }),
]);

export type L1aTierId = "l1a-cloudflare-workers-ai" | "l1a-groq-free" | "l1a-openrouter-free";

export interface AiTaskPolicy {
  readonly minConfidentiality: AiDataConfidentiality;
  readonly allowedTiers: readonly AiWaterfallTierId[];
  readonly l1aQualityRank: readonly L1aTierId[];
}

export const AI_TASK_POLICY_TABLE: Readonly<Record<AiFeatureTask, AiTaskPolicy>> = Object.freeze({
  "lineart-assist": Object.freeze({
    minConfidentiality: "unpublished-manuscript",
    allowedTiers: Object.freeze(["byok", "l0-ondevice", "l0-home-p2p-gpu", "l1a-cloudflare-workers-ai", "l1a-openrouter-free", "l1a-groq-free", "l1c-account-credit"] as AiWaterfallTierId[]),
    l1aQualityRank: Object.freeze(["l1a-cloudflare-workers-ai", "l1a-openrouter-free", "l1a-groq-free"] as L1aTierId[]),
  }),
  "story-outline": Object.freeze({
    minConfidentiality: "unpublished-manuscript",
    allowedTiers: Object.freeze(["byok", "l0-ondevice", "l0-home-p2p-gpu", "l1a-groq-free", "l1a-openrouter-free", "l1a-cloudflare-workers-ai", "l1c-account-credit"] as AiWaterfallTierId[]),
    l1aQualityRank: Object.freeze(["l1a-groq-free", "l1a-openrouter-free", "l1a-cloudflare-workers-ai"] as L1aTierId[]),
  }),
  "dialogue-polish": Object.freeze({
    minConfidentiality: "unpublished-manuscript",
    allowedTiers: Object.freeze(["byok", "l0-ondevice", "l0-home-p2p-gpu", "l1a-groq-free", "l1a-cloudflare-workers-ai", "l1a-openrouter-free", "l1c-account-credit"] as AiWaterfallTierId[]),
    l1aQualityRank: Object.freeze(["l1a-groq-free", "l1a-cloudflare-workers-ai", "l1a-openrouter-free"] as L1aTierId[]),
  }),
  "public-tag-summary": Object.freeze({
    minConfidentiality: "public-only",
    allowedTiers: Object.freeze(["byok", "l0-ondevice", "l0-home-p2p-gpu", "l1a-cloudflare-workers-ai", "l1a-groq-free", "l1a-openrouter-free", "l1b-gemini-free-public-only", "l1c-account-credit"] as AiWaterfallTierId[]),
    l1aQualityRank: Object.freeze(["l1a-cloudflare-workers-ai", "l1a-groq-free", "l1a-openrouter-free"] as L1aTierId[]),
  }),
  "public-translation": Object.freeze({
    minConfidentiality: "public-only",
    allowedTiers: Object.freeze(["byok", "l0-ondevice", "l0-home-p2p-gpu", "l1a-groq-free", "l1a-openrouter-free", "l1a-cloudflare-workers-ai", "l1b-gemini-free-public-only", "l1c-account-credit"] as AiWaterfallTierId[]),
    l1aQualityRank: Object.freeze(["l1a-groq-free", "l1a-openrouter-free", "l1a-cloudflare-workers-ai"] as L1aTierId[]),
  }),
  "blender-4k-cycles-batch": Object.freeze({
    minConfidentiality: "unpublished-manuscript",
    allowedTiers: Object.freeze(["l0-home-p2p-gpu", "byok", "l1c-account-credit", "l2-onpod-incheon-h100"] as AiWaterfallTierId[]),
    l1aQualityRank: Object.freeze([] as L1aTierId[]),
  }),
  "private-style-lora-finetune": Object.freeze({
    minConfidentiality: "unpublished-manuscript",
    allowedTiers: Object.freeze(["l0-home-p2p-gpu", "byok", "l1c-account-credit", "l2-onpod-incheon-h100"] as AiWaterfallTierId[]),
    l1aQualityRank: Object.freeze([] as L1aTierId[]),
  }),
  "ultra-res-depth-relight-batch": Object.freeze({
    minConfidentiality: "unpublished-manuscript",
    allowedTiers: Object.freeze(["l0-home-p2p-gpu", "byok", "l1c-account-credit", "l2-onpod-incheon-h100"] as AiWaterfallTierId[]),
    l1aQualityRank: Object.freeze([] as L1aTierId[]),
  }),
});
