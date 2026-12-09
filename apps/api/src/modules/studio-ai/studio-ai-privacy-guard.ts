import { BadRequestException } from "@nestjs/common";
import {
  AI_TRANSMISSION_POLICY_VERSION,
  prepareOpenRouterTransmission,
  openRouterBaseUrlForRegion,
  type AiTransmissionDataClass,
  type OpenRouterPrivacySettings,
} from "@toonstudio/contracts/studio-ai-transmission-policy";

type EnvLike = Partial<Record<string, string | undefined>>;

/**
 * 미공개 웹툰 원고·콘티 보호 기본 경로에서 자동 호출할 수 있는 무료 AI 공급자.
 * Cloudflare Workers AI(Zero Data Retention · No Training) 및 Groq 무료 플랜(No Training)만 포함한다.
 */
export const STUDIO_AI_MANUSCRIPT_SAFE_FREE_PROVIDER_IDS = [
  "cloudflare",
  "groq",
] as const;

/**
 * 학습 허용·약관 미확인·별도 리전 확인이 필요한 무료 공급자.
 * OpenRouter는 학습 동의와 별개로 현재 정책·데이터 분류·운영자 계정 확인을 모두 요구한다.
 * 다른 제공자는 기존의 명시적 학습 동의 정책을 따른다.
 */
export const STUDIO_AI_OPT_IN_TRAINING_FREE_PROVIDER_IDS = [
  "gemini",
  "qwen",
  "sambanova",
  "zai",
  "mistral",
  "openrouter",
  "siliconflow",
] as const;

const MANUSCRIPT_SAFE_SET = new Set<string>(STUDIO_AI_MANUSCRIPT_SAFE_FREE_PROVIDER_IDS);

export function isStudioAiManuscriptSafeFreeProvider(id: string): boolean {
  return MANUSCRIPT_SAFE_SET.has(id);
}

export function studioAiTrainingFreeProvidersAllowed(
  env: EnvLike = process.env,
  explicitOptIn?: boolean,
): boolean {
  if (explicitOptIn === true) return true;
  if (explicitOptIn === false) return false;
  return (
    env.STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS?.trim().toLowerCase() === "true"
    || env.ONPOD_API_ENV_STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS?.trim().toLowerCase() === "true"
  );
}

/**
 * 무료 티어에서 사용자가 보낸 데이터가 제공자 쪽에서 어떻게 쓰이는지에 대한 고지.
 * - "training": 무료 티어 콘텐츠가 제품 개선·학습에 사용될 수 있음이 공식 문서에 명시됨
 * - "no-training": 무료 플랜이 데이터를 학습에 쓰지 않는 것으로 확인됨
 * - "varies": 하위 제공자·설정에 따라 달라짐
 * - "unconfirmed": 공식 문서로 확인하지 못함 (안전하다고 단정하지 않는다)
 */
export type StudioAiDataUsage = "training" | "no-training" | "varies" | "unconfirmed";

export interface StudioAiProviderDataTerms {
  dataUsage: StudioAiDataUsage;
  dataTermsLabel: string;
}

export const STUDIO_AI_PROVIDER_DATA_TERMS: Record<
  "gemini" | "qwen" | "groq" | "sambanova" | "zai" | "mistral" | "cloudflare" | "openrouter" | "siliconflow",
  StudioAiProviderDataTerms
> = {
  gemini: {
    dataUsage: "training",
    dataTermsLabel: "무료 티어 콘텐츠는 Google 제품 개선에 사용될 수 있어요",
  },
  qwen: {
    dataUsage: "unconfirmed",
    dataTermsLabel: "중국 베이징 리전에서 처리돼요 · 학습 사용 여부는 공식 확인이 안 됐어요",
  },
  groq: {
    dataUsage: "no-training",
    dataTermsLabel: "무료 플랜은 데이터를 학습에 사용하지 않아요",
  },
  sambanova: {
    dataUsage: "unconfirmed",
    dataTermsLabel: "무료 티어 데이터 정책이 공식으로 확인되지 않았어요",
  },
  zai: {
    dataUsage: "unconfirmed",
    dataTermsLabel: "무료 모델 데이터 정책이 공식으로 확인되지 않았어요",
  },
  mistral: {
    dataUsage: "training",
    dataTermsLabel: "무료 모드는 데이터 학습 동의가 조건일 수 있어요",
  },
  cloudflare: {
    dataUsage: "no-training",
    dataTermsLabel: "Cloudflare Workers AI 약관상 Zero Data Retention · 모델 학습에 쓰지 않아요",
  },
  openrouter: {
    dataUsage: "varies",
    dataTermsLabel: "현재 정책 동의와 운영자가 무보관·학습 금지 설정을 확인한 연결만 사용할 수 있어요",
  },
  siliconflow: {
    dataUsage: "unconfirmed",
    dataTermsLabel: "무료 모델 데이터 정책이 공식으로 확인되지 않았어요",
  },
};

export const STUDIO_AI_LEGACY_DATA_TERMS: StudioAiProviderDataTerms = {
  dataUsage: "unconfirmed",
  dataTermsLabel: "데이터 정책이 공식으로 확인되지 않았어요",
};

/** 운영 프리미엄 경로는 상용 API 약관상 입력·출력을 모델 학습에 쓰지 않는다. */
export const STUDIO_AI_PREMIUM_DATA_TERMS: StudioAiProviderDataTerms = {
  dataUsage: "no-training",
  dataTermsLabel: "상용 API 약관상 입력·출력을 모델 학습에 쓰지 않아요",
};

/** 과금·학습 동의와 별개인 요청 단위 전송 승인. 미분류 입력은 승인으로 추정하지 않는다. */
export interface StudioAiTransmissionConsent {
  readonly dataClass?: AiTransmissionDataClass;
  readonly openRouterPolicyVersion?: string;
}

export function studioAiOpenRouterConsentAllowed(input: StudioAiTransmissionConsent): boolean {
  return input.openRouterPolicyVersion === AI_TRANSMISSION_POLICY_VERSION
    && (input.dataClass === "public" || input.dataClass === "private");
}

export function studioAiTransmissionBlocked(): BadRequestException {
  return new BadRequestException({
    code: "OPENROUTER_TRANSMISSION_BLOCKED",
    message: "OpenRouter 전송 정책 확인이 필요해 이 요청을 차단했어요. 데이터 분류·정책 동의·연결 설정을 확인해 주세요.",
  });
}

/** 마지막 송신 경계에서 검증하며, 거절 사유에 원고·키·공급자 응답을 섞지 않는다. */
export function prepareStudioAiOpenRouterTransmission(
  body: Record<string, unknown>,
  privacy: OpenRouterPrivacySettings,
  consent: StudioAiTransmissionConsent,
  endpoint: string,
): Record<string, unknown> {
  try {
    if (endpoint !== `${openRouterBaseUrlForRegion(privacy.region)}/chat/completions`) {
      throw studioAiTransmissionBlocked();
    }
    return prepareOpenRouterTransmission(body, {
      privacy,
      dataClass: consent.dataClass ?? "unknown",
      consentVersion: consent.openRouterPolicyVersion,
    });
  } catch {
    throw studioAiTransmissionBlocked();
  }
}
