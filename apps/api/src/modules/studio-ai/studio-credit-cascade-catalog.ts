import { isOpenRouterFreeModel } from "@toonstudio/contracts/studio-openrouter-free";

import {
  isOpenAiFreeShareModel,
  isOpenAiRetiredModel,
  type EnvLike,
} from "./openai-assist/studio-openai-guardrails";
import {
  isCloudflareEmbeddingModel,
  isCloudflareImageModel,
  isGeminiEmbeddingModel,
  isGeminiVisionModel,
  isGroqTranscriptionModel,
  isGroqVisionModel,
  STUDIO_AI_CLOUDFLARE_DEFAULT_EMBEDDING_MODEL,
  STUDIO_AI_CLOUDFLARE_DEFAULT_IMAGE_MODEL,
  STUDIO_AI_GEMINI_DEFAULT_EMBEDDING_MODEL,
  STUDIO_AI_GEMINI_DEFAULT_VISION_MODEL,
  STUDIO_AI_GROQ_DEFAULT_TRANSCRIPTION_MODEL,
  STUDIO_AI_GROQ_DEFAULT_VISION_MODEL,
} from "./studio-ai-capabilities";
import {
  DEFAULT_STUDIO_AI_PREMIUM_MODEL,
  isStudioAiPremiumModelId,
  resolveStudioAiPremiumConfig,
} from "./studio-ai-premium-config";
import {
  isStudioAiManuscriptSafeFreeProvider,
  STUDIO_AI_PREMIUM_DATA_TERMS,
  type StudioAiProviderDataTerms,
} from "./studio-ai-privacy-guard";
import {
  isCloudflareWorkersAiFreeModel,
  isQwenBeijingFreeQuotaModel,
  isSiliconFlowFreeTextModel,
  isZaiFreeModel,
  studioAiFreePoolEnabled,
  studioAiProviderDataTerms,
} from "./studio-ai-provider";
import type {
  CloudPoolQualityTier,
  CreditCascadeCloudPoolId,
  CreditCascadeCloudPoolSpec,
  CreditCascadeExhaustionReason,
  CreditCascadeTaskKind,
  UserByokProviderId,
} from "./studio-credit-cascade-types";

const CLOUDFLARE_DAILY_NEURONS_CAP = 10_000;
const CLOUDFLARE_ACCOUNT_ID_PATTERN = /^[0-9a-f]{32}$/u;
const QWEN_WORKSPACE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{5,127}$/iu;
const MAX_ERROR_SCAN_CHARS = 8_192;

const GEMINI_FREE_CHAT_MODELS = new Set([
  "gemini-3.8-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemma-4-31b-it",
  "gemma-4-26b-a4b-it",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
]);
const GROQ_FREE_CHAT_MODELS = new Set([
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "qwen/qwen3-32b",
]);
const SAMBANOVA_FREE_CHAT_MODELS = new Set([
  "deepseek-v3.1",
  "deepseek-v3-0324",
  "meta-llama-3.3-70b-instruct",
  "qwen3-32b",
]);
const MISTRAL_FREE_CHAT_MODELS = new Set([
  "mistral-small-latest",
  "open-mistral-nemo",
  "ministral-8b-latest",
  "pixtral-12b-2409",
]);
const DEFAULT_ANTHROPIC_CREDIT_ALLOWED_MODELS = new Set([
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
]);

const OPENAI_FREE_SHARE_DATA_TERMS: StudioAiProviderDataTerms = {
  dataUsage: "training",
  dataTermsLabel: "무료 데이터 공유 조건으로 입력·출력이 OpenAI 모델 개선에 활용될 수 있어요",
};

export const USER_BYOK_CATALOG: Readonly<
  Record<
    UserByokProviderId,
    {
      readonly labelKo: string;
      readonly defaultModel: string;
      readonly supportedTasks: readonly CreditCascadeTaskKind[];
      readonly dataTerms: StudioAiProviderDataTerms;
    }
  >
> = {
  gemini: {
    labelKo: "Google Gemini 개인 키 (BYOK)",
    defaultModel: "gemini-3.8-flash",
    supportedTasks: ["chat", "vision", "embedding", "creative-assist", "comic-director"],
    dataTerms: {
      dataUsage: "varies",
      dataTermsLabel: "사용자 개인 Google AI 계정 요금제 약관을 따르며 키는 서버에 저장하지 않아요",
    },
  },
  anthropic: {
    labelKo: "Anthropic Claude 개인 키 (BYOK)",
    defaultModel: "claude-sonnet-5-5",
    supportedTasks: ["chat", "vision", "creative-assist", "comic-director"],
    dataTerms: {
      dataUsage: "no-training",
      dataTermsLabel: "개인 상용 API 약관상 입력·출력을 모델 학습에 쓰지 않아요",
    },
  },
  openai: {
    labelKo: "OpenAI GPT 개인 키 (BYOK)",
    defaultModel: "gpt-4o-mini",
    supportedTasks: [
      "chat",
      "vision",
      "embedding",
      "transcription",
      "image-generation",
      "creative-assist",
      "comic-director",
    ],
    dataTerms: {
      dataUsage: "no-training",
      dataTermsLabel: "개인 API 키 약관을 따르며 별도 데이터 공유 동의 없이는 학습에 쓰지 않아요",
    },
  },
  openrouter: {
    labelKo: "OpenRouter 개인 키 (BYOK)",
    defaultModel: "openrouter/auto",
    supportedTasks: ["chat", "vision", "creative-assist", "comic-director"],
    dataTerms: {
      dataUsage: "varies",
      dataTermsLabel: "OpenRouter에서 고른 하위 모델 제공자의 개인정보 약관을 따라요",
    },
  },
};

function readFirstEnv(env: EnvLike, keys: readonly string[]): string {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return "";
}

function parseClampedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function isFreeBillingConfirmed(env: EnvLike, vendor: string): boolean {
  const name = `STUDIO_AI_FREE_${vendor}_CONFIRMED`;
  return readFirstEnv(env, [name, `ONPOD_API_ENV_${name}`]).toLowerCase() === "true";
}

export function utcMonthString(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 7);
}

export function nextUtcMonthStartMs(nowMs: number): number {
  const date = new Date(nowMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function isGeminiFreeChatModel(model: string): boolean {
  return GEMINI_FREE_CHAT_MODELS.has(model.trim().toLowerCase());
}

function isGroqFreeChatModel(model: string): boolean {
  return GROQ_FREE_CHAT_MODELS.has(model.trim().toLowerCase());
}

function isSambaNovaFreeChatModel(model: string): boolean {
  return SAMBANOVA_FREE_CHAT_MODELS.has(model.trim().toLowerCase());
}

function isMistralFreeChatModel(model: string): boolean {
  return MISTRAL_FREE_CHAT_MODELS.has(model.trim().toLowerCase());
}

/**
 * 업스트림 HTTP 상태와 오류 본문을 검사해 UTC 자정까지 차단해야 하는 소진 사유를 분류한다.
 * 일시적 5xx나 네트워크 오류는 null을 반환해 정상 풀을 오탐 차단하지 않는다.
 */
export function classifyCreditExhaustionFailure(
  httpStatus: number,
  errorBodyOrCode = "",
): CreditCascadeExhaustionReason | null {
  if (httpStatus === 402) return "http_402";
  const scanned = errorBodyOrCode.slice(0, MAX_ERROR_SCAN_CHARS);
  if (
    /billing_hard_limit|spend_limit_exceeded|enforced_spend_limit_reached|credit_balance_exhausted|credit balance is too low/iu.test(
      scanned,
    )
  ) {
    return "billing_hard_limit";
  }
  if (
    /insufficient_quota|quota_exceeded|resource_exhausted|AllocationQuota\.FreeTierOnly|(?:\bcode["']?\s*[:=]\s*["']?5035\b)/iu.test(
      scanned,
    )
  ) {
    return "insufficient_quota";
  }
  if (httpStatus === 429) return "http_429";
  return null;
}

const STANDARD_TEXT_TASKS: readonly CreditCascadeTaskKind[] = [
  "chat",
  "creative-assist",
  "comic-director",
];

function buildStandardFreeTextPoolSpec(params: {
  readonly id: Extract<
    CreditCascadeCloudPoolId,
    "qwen" | "sambanova" | "zai" | "mistral" | "openrouter" | "siliconflow"
  >;
  readonly vendorEnvKey: string;
  readonly labelKo: string;
  readonly qualityRank: number;
  readonly qualityTier: CloudPoolQualityTier;
  readonly configured: boolean;
  readonly poolEnabled: boolean;
  readonly env: EnvLike;
  readonly model: string;
  readonly allowed: boolean;
  readonly dailyRequestCap: number;
  readonly dailyTokenCap: number;
}): CreditCascadeCloudPoolSpec {
  return {
    id: params.id,
    labelKo: params.labelKo,
    qualityRank: params.qualityRank,
    qualityTier: params.qualityTier,
    billingMode: "free-tier",
    configured: params.configured,
    poolEnabled: params.poolEnabled,
    freeBillingConfirmed: isFreeBillingConfirmed(params.env, params.vendorEnvKey),
    automaticEnabled: true,
    model: params.model,
    taskModels: {
      chat: { model: params.model, allowed: params.allowed },
      "creative-assist": { model: params.model, allowed: params.allowed },
      "comic-director": { model: params.model, allowed: params.allowed },
    },
    modelAllowed: params.allowed,
    modelBlockReason: params.allowed ? null : "paid_model_blocked",
    supportedTasks: STANDARD_TEXT_TASKS,
    manuscriptSafe: isStudioAiManuscriptSafeFreeProvider(params.id),
    dataTerms: studioAiProviderDataTerms(params.id),
    dailyRequestCap: params.dailyRequestCap,
    dailyTokenCap: params.dailyTokenCap,
    dailyNeuronCap: null,
    monthlyRequestCap: null,
    monthlyTokenCap: null,
  };
}

/**
 * Tier 2 클라우드 풀 11종 설정을 환경변수에서 해석한다.
 * 반환 객체에는 비밀 키나 계정 토큰 문자열을 절대 싣지 않는다.
 */
export function resolveCreditCascadeCloudPools(
  env: EnvLike = process.env,
): readonly CreditCascadeCloudPoolSpec[] {
  const poolEnabled = studioAiFreePoolEnabled(env);

  const geminiHasKey = readFirstEnv(env, [
    "STUDIO_AI_FREE_GEMINI_API_KEY",
    "ONPOD_API_ENV_STUDIO_AI_FREE_GEMINI_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_AI_API_KEY",
  ]).length > 0;
  const geminiChatModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_GEMINI_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_GEMINI_MODEL",
    "STUDIO_FREE_AI_GEMINI_MODEL",
    "GEMINI_MODEL",
  ]) || "gemini-3.8-flash";
  const geminiVisionModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_GEMINI_VISION_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_GEMINI_VISION_MODEL",
  ]) || STUDIO_AI_GEMINI_DEFAULT_VISION_MODEL;
  const geminiEmbeddingModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_GEMINI_EMBEDDING_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_GEMINI_EMBEDDING_MODEL",
  ]) || STUDIO_AI_GEMINI_DEFAULT_EMBEDDING_MODEL;
  const geminiChatAllowed = isGeminiFreeChatModel(geminiChatModel);

  const premium = resolveStudioAiPremiumConfig(env);
  const rawAnthropicModel = readFirstEnv(env, [
    "STUDIO_AI_ANTHROPIC_MODEL",
    "ANTHROPIC_MODEL",
    "CLAUDE_MODEL",
  ]).toLowerCase();
  const rawAnthropicAllowlist = env.STUDIO_AI_PREMIUM_ALLOWED_MODELS?.trim() ?? "";
  const explicitAnthropicAllowlist = rawAnthropicAllowlist
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(isStudioAiPremiumModelId);
  const anthropicAllowlist = rawAnthropicAllowlist.length > 0
    ? new Set(explicitAnthropicAllowlist)
    : DEFAULT_ANTHROPIC_CREDIT_ALLOWED_MODELS;
  const anthropicModel = rawAnthropicModel || DEFAULT_STUDIO_AI_PREMIUM_MODEL;
  const anthropicModelAllowed =
    isStudioAiPremiumModelId(anthropicModel) && anthropicAllowlist.has(anthropicModel);

  const openaiHasKey = readFirstEnv(env, [
    "STUDIO_AI_FREE_OPENAI_API_KEY",
    "ONPOD_API_ENV_STUDIO_AI_FREE_OPENAI_API_KEY",
    "OPENAI_API_KEY",
  ]).length > 0;
  const openaiModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_OPENAI_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_OPENAI_MODEL",
    "OPENAI_MODEL",
  ]) || "gpt-4o-mini";
  const openaiRetired = isOpenAiRetiredModel(openaiModel);
  const openaiAllowed = !openaiRetired && isOpenAiFreeShareModel(openaiModel);
  const openaiDefaultTokenCap = openaiModel.toLowerCase() === "gpt-4o" ? 250_000 : 2_500_000;

  const cfAccount = readFirstEnv(env, [
    "STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID",
    "ONPOD_API_ENV_STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_ACCOUNT_ID",
  ]).toLowerCase();
  const cfHasToken = readFirstEnv(env, [
    "STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN",
    "ONPOD_API_ENV_STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_WORKERS_AI_API_TOKEN",
  ]).length > 0;
  const cfChatModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_CLOUDFLARE_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_CLOUDFLARE_MODEL",
  ]) || "@cf/google/gemma-4-26b-a4b-it";
  const cfImageModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_CLOUDFLARE_IMAGE_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_CLOUDFLARE_IMAGE_MODEL",
  ]) || STUDIO_AI_CLOUDFLARE_DEFAULT_IMAGE_MODEL;
  const cfEmbeddingModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_CLOUDFLARE_EMBEDDING_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_CLOUDFLARE_EMBEDDING_MODEL",
  ]) || STUDIO_AI_CLOUDFLARE_DEFAULT_EMBEDDING_MODEL;
  const cfChatAllowed = isCloudflareWorkersAiFreeModel(cfChatModel);

  const groqHasKey = readFirstEnv(env, [
    "STUDIO_AI_FREE_GROQ_API_KEY",
    "ONPOD_API_ENV_STUDIO_AI_FREE_GROQ_API_KEY",
  ]).length > 0;
  const groqChatModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_GROQ_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_GROQ_MODEL",
  ]) || "openai/gpt-oss-120b";
  const groqVisionModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_GROQ_VISION_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_GROQ_VISION_MODEL",
  ]) || STUDIO_AI_GROQ_DEFAULT_VISION_MODEL;
  const groqTranscriptionModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_GROQ_TRANSCRIPTION_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_GROQ_TRANSCRIPTION_MODEL",
  ]) || STUDIO_AI_GROQ_DEFAULT_TRANSCRIPTION_MODEL;
  const groqChatAllowed = isGroqFreeChatModel(groqChatModel);

  const qwenWorkspace = readFirstEnv(env, [
    "STUDIO_AI_FREE_QWEN_WORKSPACE_ID",
    "ONPOD_API_ENV_STUDIO_AI_FREE_QWEN_WORKSPACE_ID",
  ]);
  const qwenHasKey = readFirstEnv(env, [
    "STUDIO_AI_FREE_QWEN_API_KEY",
    "ONPOD_API_ENV_STUDIO_AI_FREE_QWEN_API_KEY",
  ]).length > 0;
  const qwenModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_QWEN_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_QWEN_MODEL",
  ]) || "qwen3.7-plus";

  const sambanovaHasKey = readFirstEnv(env, [
    "STUDIO_AI_FREE_SAMBANOVA_API_KEY",
    "ONPOD_API_ENV_STUDIO_AI_FREE_SAMBANOVA_API_KEY",
  ]).length > 0;
  const sambanovaModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_SAMBANOVA_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_SAMBANOVA_MODEL",
  ]) || "DeepSeek-V3.1";

  const zaiHasKey = readFirstEnv(env, [
    "STUDIO_AI_FREE_ZAI_API_KEY",
    "ONPOD_API_ENV_STUDIO_AI_FREE_ZAI_API_KEY",
    "ZAI_API_KEY",
  ]).length > 0;
  const zaiModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_ZAI_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_ZAI_MODEL",
  ]) || "glm-4.7-flash";

  const mistralHasKey = readFirstEnv(env, [
    "STUDIO_AI_FREE_MISTRAL_API_KEY",
    "ONPOD_API_ENV_STUDIO_AI_FREE_MISTRAL_API_KEY",
  ]).length > 0;
  const mistralModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_MISTRAL_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_MISTRAL_MODEL",
  ]) || "mistral-small-latest";

  const openrouterHasKey = readFirstEnv(env, [
    "STUDIO_AI_FREE_OPENROUTER_API_KEY",
    "ONPOD_API_ENV_STUDIO_AI_FREE_OPENROUTER_API_KEY",
    "OPENROUTER_API_KEY",
  ]).length > 0;
  const openrouterModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_OPENROUTER_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_OPENROUTER_MODEL",
  ]) || "openrouter/free";

  const siliconflowHasKey = readFirstEnv(env, [
    "STUDIO_AI_FREE_SILICONFLOW_API_KEY",
    "ONPOD_API_ENV_STUDIO_AI_FREE_SILICONFLOW_API_KEY",
  ]).length > 0;
  const siliconflowModel = readFirstEnv(env, [
    "STUDIO_AI_FREE_SILICONFLOW_MODEL",
    "ONPOD_API_ENV_STUDIO_AI_FREE_SILICONFLOW_MODEL",
  ]) || "THUDM/GLM-Z1-9B-0414";

  return [
    {
      id: "gemini",
      labelKo: "Google Gemini 무료·크레딧 풀",
      qualityRank: 1,
      qualityTier: "flagship-free",
      billingMode: "free-tier",
      configured: geminiHasKey,
      poolEnabled,
      freeBillingConfirmed: isFreeBillingConfirmed(env, "GEMINI"),
      automaticEnabled: true,
      model: geminiChatModel,
      taskModels: {
        chat: { model: geminiChatModel, allowed: geminiChatAllowed },
        "creative-assist": { model: geminiChatModel, allowed: geminiChatAllowed },
        "comic-director": { model: geminiChatModel, allowed: geminiChatAllowed },
        vision: { model: geminiVisionModel, allowed: isGeminiVisionModel(geminiVisionModel) },
        embedding: { model: geminiEmbeddingModel, allowed: isGeminiEmbeddingModel(geminiEmbeddingModel) },
      },
      modelAllowed: geminiChatAllowed,
      modelBlockReason: geminiChatAllowed ? null : "paid_model_blocked",
      supportedTasks: ["chat", "vision", "embedding", "creative-assist", "comic-director"],
      manuscriptSafe: isStudioAiManuscriptSafeFreeProvider("gemini"),
      dataTerms: studioAiProviderDataTerms("gemini"),
      dailyRequestCap: parseClampedInt(env.STUDIO_FREE_AI_GEMINI_DAILY_REQUEST_CAP, 250, 1, 5_000),
      dailyTokenCap: parseClampedInt(env.STUDIO_FREE_AI_GEMINI_DAILY_TOKEN_CAP, 250_000, 1_000, 5_000_000),
      dailyNeuronCap: null,
      monthlyRequestCap: null,
      monthlyTokenCap: null,
    },
    {
      id: "anthropic",
      labelKo: "Anthropic Claude 운영 크레딧 상한 풀",
      qualityRank: 2,
      qualityTier: "flagship-credit-capped",
      billingMode: "operator-credit-capped",
      configured: premium.configured,
      poolEnabled: true,
      freeBillingConfirmed: true,
      automaticEnabled: premium.automatic,
      model: anthropicModel,
      taskModels: {
        chat: { model: anthropicModel, allowed: anthropicModelAllowed },
        vision: { model: anthropicModel, allowed: anthropicModelAllowed },
        "creative-assist": { model: anthropicModel, allowed: anthropicModelAllowed },
        "comic-director": { model: anthropicModel, allowed: anthropicModelAllowed },
      },
      modelAllowed: anthropicModelAllowed,
      modelBlockReason: anthropicModelAllowed ? null : "paid_model_blocked",
      supportedTasks: ["chat", "vision", "creative-assist", "comic-director"],
      manuscriptSafe: true,
      dataTerms: STUDIO_AI_PREMIUM_DATA_TERMS,
      dailyRequestCap: premium.limits.globalDailyRequests,
      dailyTokenCap: premium.limits.globalDailyTokens,
      dailyNeuronCap: null,
      monthlyRequestCap: premium.limits.globalMonthlyRequests,
      monthlyTokenCap: premium.limits.globalMonthlyTokens,
    },
    {
      id: "openai",
      labelKo: "OpenAI GPT 무료 공유·크레딧 상한 풀",
      qualityRank: 3,
      qualityTier: "high-free-share",
      billingMode: "free-data-share",
      configured: openaiHasKey,
      poolEnabled,
      freeBillingConfirmed: isFreeBillingConfirmed(env, "OPENAI"),
      automaticEnabled: true,
      model: openaiModel,
      taskModels: {
        chat: { model: openaiModel, allowed: openaiAllowed },
        vision: { model: openaiModel, allowed: openaiAllowed },
        "creative-assist": { model: openaiModel, allowed: openaiAllowed },
        "comic-director": { model: openaiModel, allowed: openaiAllowed },
      },
      modelAllowed: openaiAllowed,
      modelBlockReason: openaiRetired
        ? "retired_model_blocked"
        : openaiAllowed
          ? null
          : "paid_model_blocked",
      supportedTasks: ["chat", "vision", "creative-assist", "comic-director"],
      manuscriptSafe: false,
      dataTerms: OPENAI_FREE_SHARE_DATA_TERMS,
      dailyRequestCap: parseClampedInt(env.STUDIO_FREE_AI_OPENAI_DAILY_REQUEST_CAP, 300, 1, 10_000),
      dailyTokenCap: parseClampedInt(
        env.STUDIO_FREE_AI_OPENAI_DAILY_TOKEN_CAP,
        openaiDefaultTokenCap,
        1_000,
        10_000_000,
      ),
      dailyNeuronCap: null,
      monthlyRequestCap: null,
      monthlyTokenCap: null,
    },
    {
      id: "cloudflare",
      labelKo: "Cloudflare Workers AI 무료 (10,000 Neurons/일)",
      qualityRank: 4,
      qualityTier: "edge-free",
      billingMode: "free-tier",
      configured: cfHasToken && CLOUDFLARE_ACCOUNT_ID_PATTERN.test(cfAccount),
      poolEnabled,
      freeBillingConfirmed: isFreeBillingConfirmed(env, "CLOUDFLARE"),
      automaticEnabled: true,
      model: cfChatModel,
      taskModels: {
        chat: { model: cfChatModel, allowed: cfChatAllowed },
        "creative-assist": { model: cfChatModel, allowed: cfChatAllowed },
        "comic-director": { model: cfChatModel, allowed: cfChatAllowed },
        "image-generation": {
          model: cfImageModel,
          allowed: cfChatAllowed && isCloudflareImageModel(cfImageModel),
        },
        embedding: {
          model: cfEmbeddingModel,
          allowed: cfChatAllowed && isCloudflareEmbeddingModel(cfEmbeddingModel),
        },
      },
      modelAllowed: cfChatAllowed,
      modelBlockReason: cfChatAllowed ? null : "paid_model_blocked",
      supportedTasks: ["chat", "image-generation", "embedding", "creative-assist", "comic-director"],
      manuscriptSafe: isStudioAiManuscriptSafeFreeProvider("cloudflare"),
      dataTerms: studioAiProviderDataTerms("cloudflare"),
      dailyRequestCap: parseClampedInt(env.STUDIO_FREE_AI_CLOUDFLARE_DAILY_REQUEST_CAP, 200, 1, 2_000),
      dailyTokenCap: parseClampedInt(env.STUDIO_FREE_AI_CLOUDFLARE_DAILY_TOKEN_CAP, 100_000, 1_000, 1_000_000),
      dailyNeuronCap: CLOUDFLARE_DAILY_NEURONS_CAP,
      monthlyRequestCap: null,
      monthlyTokenCap: null,
    },
    {
      id: "groq",
      labelKo: "Groq 무료 플랜",
      qualityRank: 5,
      qualityTier: "fast-free",
      billingMode: "free-tier",
      configured: groqHasKey,
      poolEnabled,
      freeBillingConfirmed: isFreeBillingConfirmed(env, "GROQ"),
      automaticEnabled: true,
      model: groqChatModel,
      taskModels: {
        chat: { model: groqChatModel, allowed: groqChatAllowed },
        "creative-assist": { model: groqChatModel, allowed: groqChatAllowed },
        "comic-director": { model: groqChatModel, allowed: groqChatAllowed },
        vision: { model: groqVisionModel, allowed: isGroqVisionModel(groqVisionModel) },
        transcription: {
          model: groqTranscriptionModel,
          allowed: isGroqTranscriptionModel(groqTranscriptionModel),
        },
      },
      modelAllowed: groqChatAllowed,
      modelBlockReason: groqChatAllowed ? null : "paid_model_blocked",
      supportedTasks: ["chat", "vision", "transcription", "creative-assist", "comic-director"],
      manuscriptSafe: isStudioAiManuscriptSafeFreeProvider("groq"),
      dataTerms: studioAiProviderDataTerms("groq"),
      dailyRequestCap: parseClampedInt(env.STUDIO_FREE_AI_GROQ_DAILY_REQUEST_CAP, 200, 1, 2_000),
      dailyTokenCap: parseClampedInt(env.STUDIO_FREE_AI_GROQ_DAILY_TOKEN_CAP, 200_000, 1_000, 2_000_000),
      dailyNeuronCap: null,
      monthlyRequestCap: null,
      monthlyTokenCap: null,
    },
    buildStandardFreeTextPoolSpec({
      id: "qwen",
      vendorEnvKey: "QWEN",
      labelKo: "Qwen 베이징 무료 할당량",
      qualityRank: 6,
      qualityTier: "regional-free",
      configured: qwenHasKey && QWEN_WORKSPACE_ID_PATTERN.test(qwenWorkspace),
      poolEnabled,
      env,
      model: qwenModel,
      allowed: isQwenBeijingFreeQuotaModel(qwenModel),
      dailyRequestCap: 150,
      dailyTokenCap: 180_000,
    }),
    buildStandardFreeTextPoolSpec({
      id: "sambanova",
      vendorEnvKey: "SAMBANOVA",
      labelKo: "SambaNova 무료 티어",
      qualityRank: 7,
      qualityTier: "fast-free",
      configured: sambanovaHasKey,
      poolEnabled,
      env,
      model: sambanovaModel,
      allowed: isSambaNovaFreeChatModel(sambanovaModel),
      dailyRequestCap: 120,
      dailyTokenCap: 150_000,
    }),
    buildStandardFreeTextPoolSpec({
      id: "zai",
      vendorEnvKey: "ZAI",
      labelKo: "Z.AI 무료 Flash",
      qualityRank: 8,
      qualityTier: "standard-free",
      configured: zaiHasKey,
      poolEnabled,
      env,
      model: zaiModel,
      allowed: isZaiFreeModel(zaiModel),
      dailyRequestCap: 120,
      dailyTokenCap: 150_000,
    }),
    buildStandardFreeTextPoolSpec({
      id: "mistral",
      vendorEnvKey: "MISTRAL",
      labelKo: "Mistral 무료 티어",
      qualityRank: 9,
      qualityTier: "standard-free",
      configured: mistralHasKey,
      poolEnabled,
      env,
      model: mistralModel,
      allowed: isMistralFreeChatModel(mistralModel),
      dailyRequestCap: 150,
      dailyTokenCap: 180_000,
    }),
    buildStandardFreeTextPoolSpec({
      id: "openrouter",
      vendorEnvKey: "OPENROUTER",
      labelKo: "OpenRouter 무료 (:free 전용)",
      qualityRank: 10,
      qualityTier: "router-free",
      configured: openrouterHasKey,
      poolEnabled,
      env,
      model: openrouterModel,
      allowed: isOpenRouterFreeModel(openrouterModel),
      dailyRequestCap: 100,
      dailyTokenCap: 120_000,
    }),
    buildStandardFreeTextPoolSpec({
      id: "siliconflow",
      vendorEnvKey: "SILICONFLOW",
      labelKo: "SiliconFlow 무료 텍스트",
      qualityRank: 11,
      qualityTier: "reserve-free",
      configured: siliconflowHasKey,
      poolEnabled,
      env,
      model: siliconflowModel,
      allowed: isSiliconFlowFreeTextModel(siliconflowModel),
      dailyRequestCap: 100,
      dailyTokenCap: 120_000,
    }),
  ];
}
