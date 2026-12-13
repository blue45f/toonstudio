import { resolveClaudeCreativeAssistModel } from "./studio-claude-creative-assist";
import { resolveStudioAiPremiumConfig } from "../studio-ai-premium-config";
import {
  DEFAULT_OPENAI_MODEL,
  resolveStudioOpenAiCreativeConfig,
  type EnvLike,
} from "./studio-openai-guardrails";
import { STUDIO_OPENAI_MODE_DESCRIPTORS } from "./studio-openai-prompt-catalog";
import type { ZeroBillFreeQuotaStatusReport } from "../studio-free-ai-zero-bill-router";

export function buildStudioCreativeAssistStatus(
  env: EnvLike,
  freeQuota: ZeroBillFreeQuotaStatusReport,
) {
  const config = resolveStudioOpenAiCreativeConfig(env);
  const premium = resolveStudioAiPremiumConfig(env);
  const claudePrimaryActive = premium.configured && premium.automatic;
  const effectiveConfigured = claudePrimaryActive || config.configured;
  const effectiveProvider = claudePrimaryActive ? ("anthropic" as const) : ("openai" as const);
  const effectiveModel = claudePrimaryActive
    ? resolveClaudeCreativeAssistModel(env)
    : config.configured || config.modelConfigurationError === "retired"
      ? config.model
      : DEFAULT_OPENAI_MODEL;

  return {
    configured: effectiveConfigured,
    provider: effectiveProvider,
    model: effectiveModel,
    modelConfigurationError: claudePrimaryActive ? null : config.modelConfigurationError,
    keyLocation: "server-env-only" as const,
    storeData: false as const,
    piiMasking: true as const,
    // 계정의 잔액·자동 충전 설정을 조회하지 않으므로 과금 차단 여부는 미확인이다.
    autoBillingDisabled: null,
    modes: STUDIO_OPENAI_MODE_DESCRIPTORS,
    freeQuotaSummary: {
      guaranteedZeroCostLabel: freeQuota.guaranteedZeroCostLabel,
      providerBilledUsd: freeQuota.providerBilledUsd,
      paidBillingBlocked: freeQuota.paidBillingBlocked,
      safetyCutoffRatio: freeQuota.safetyCutoffRatio,
      activeCloudCount: freeQuota.summary.activeCloudCount,
      localFallbackReady: freeQuota.summary.localFallbackReady,
    },
    limits: {
      burstPerMinute: config.limits.burstPerMinute,
      hourlyRequests: config.limits.hourlyRequests,
      dailyRequests: config.limits.dailyRequests,
      maxInputChars: 6_000,
    },
    setupNoticeKo: claudePrimaryActive
      ? `서버에 Claude 기본 연결(${effectiveModel})이 설정되어 있어 우선 호출하며, 실패 시 무료 AI 풀과 로컬 코치로 자동 전환해요.`
      : config.modelConfigurationError === "retired"
        ? `설정된 OpenAI 모델(${config.model})은 서비스가 종료되어 호출을 차단했어요. 지원 모델을 확인해 서버 설정을 변경해야 해요.`
        : config.configured
          ? "서버 로컬 환경변수(OPENAI_API_KEY)가 설정되어 있어요. 응답 저장 비활성화(store: false)로 요청하며, 계정 잔액과 자동 충전 설정은 별도로 확인해야 해요."
          : "현재 서버 로컬 환경변수에 ANTHROPIC_API_KEY 또는 OPENAI_API_KEY가 설정되어 있지 않아요. 키 없이도 기획·편집·내보내기와 로컬 창작 코치는 그대로 작동해요.",
  };
}
