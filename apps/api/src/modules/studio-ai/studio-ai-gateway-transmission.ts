import { ServiceUnavailableException } from "@nestjs/common";
import {
  OPENROUTER_PRIVACY_REQUEST_HEADERS,
  resolveOpenRouterPrivacySettings,
} from "@toonstudio/contracts/studio-ai-transmission-policy";

import {
  prepareStudioAiOpenRouterTransmission,
  studioAiOpenRouterConsentAllowed,
  studioAiTransmissionBlocked,
  type StudioAiTransmissionConsent,
} from "./studio-ai-privacy-guard";
import {
  resolveStudioAiProviderCandidates,
  studioAiFreeProviderRequestOptions,
  type StudioAiProviderConfig,
} from "./studio-ai-provider";
import { beginStudioAiOpenRouterAudit } from "./studio-ai-transmission-audit";

import type { StudioAiExchange } from "./studio-ai-exchange";
import type { StudioAiChatDto, StudioAiProviderPreference } from "./studio-ai.dto";

export interface StudioAiChatGenerationSpec {
  readonly temperature: number;
  readonly maxTokens: number;
  readonly responseFormat: "json" | "text";
}

interface StudioAiGatewayTransmissionInput extends StudioAiChatGenerationSpec, StudioAiTransmissionConsent {
  readonly system: string;
  readonly user: string;
  readonly anonymousUserId: string | null;
}

interface StudioAiGatewayPayload extends StudioAiGatewayTransmissionInput {
  readonly operation: "studio-ai-chat";
  readonly capability: "studio-ai-chat";
  readonly tenant: string;
  readonly provider: StudioAiProviderConfig["id"];
  readonly modelHint: string;
  readonly task: StudioAiChatDto["task"];
  readonly allowTrainingProviders?: boolean;
  readonly requestKey: string;
}

export type StudioAiGatewayTransmissionAudit = ReturnType<typeof beginStudioAiOpenRouterAudit>;

type PreparedStudioAiGatewayTransmission =
  | {
      readonly ok: true;
      readonly body: Record<string, unknown>;
      readonly headers: Record<string, string>;
      readonly audit: StudioAiGatewayTransmissionAudit;
    }
  | {
      readonly ok: false;
      readonly failure: {
        readonly kind: "rejected";
        readonly retryable: false;
        readonly errorCode: "OPENROUTER_TRANSMISSION_BLOCKED";
        readonly terminal: true;
        readonly allowFailover: false;
      };
    };

/** 비용·학습 허용과 별개인 OpenRouter 요청별 동의를 예산 조회 전에 확인한다. */
export function assertStudioAiChatTransmissionConsent(input: StudioAiChatDto): void {
  if (input.provider === "openrouter" && !studioAiOpenRouterConsentAllowed(input)) {
    throw studioAiTransmissionBlocked();
  }
}

export function resolveStudioAiChatTransmissionProviders(
  input: StudioAiChatDto,
  premiumAllowed: boolean,
  env: Partial<Record<string, string | undefined>> = process.env,
): StudioAiProviderConfig[] {
  const providers = resolveStudioAiProviderCandidates(
    input.provider ?? "auto",
    env,
    input.providerOrder ?? [],
    {
      premiumAllowed,
      allowTrainingProviders: input.allowTrainingProviders,
      dataClass: input.dataClass,
      openRouterPolicyVersion: input.openRouterPolicyVersion,
    },
  );
  if (providers.length === 0 && input.provider === "openrouter") {
    throw studioAiTransmissionBlocked();
  }
  return providers;
}

export function studioAiProviderUnavailableException(preference: StudioAiProviderPreference): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: "FREE_AI_POOL_UNAVAILABLE",
    message: preference === "auto"
      ? "자동 무료 AI가 아직 연결되지 않았어요. 개인 무료 API 키를 입력하면 계속 사용할 수 있어요."
      : "선택한 무료 AI 제공자가 준비되지 않았어요. 자동 선택이나 개인 무료 API 키를 이용하세요.",
    settingsHref: "/settings/ai",
  });
}

/** 선택적 필드를 undefined 값으로 넣지 않아 게이트웨이의 JSON 계약을 유지한다. */
export function buildStudioAiGatewayPayload(input: {
  readonly request: StudioAiChatDto;
  readonly provider: StudioAiProviderConfig;
  readonly spec: StudioAiChatGenerationSpec;
  readonly anonymousUserId: string | undefined;
  readonly idempotencyKey: string;
  readonly tenantId: string;
}): StudioAiGatewayPayload {
  const request = input.request;
  return {
    operation: "studio-ai-chat",
    capability: "studio-ai-chat",
    tenant: input.tenantId,
    provider: input.provider.id,
    modelHint: input.provider.model,
    temperature: input.spec.temperature,
    maxTokens: input.spec.maxTokens,
    responseFormat: input.spec.responseFormat,
    task: request.task,
    system: request.system,
    user: request.user,
    anonymousUserId: input.anonymousUserId ?? null,
    ...(request.allowTrainingProviders === undefined ? {} : { allowTrainingProviders: request.allowTrainingProviders }),
    ...(request.dataClass === undefined ? {} : { dataClass: request.dataClass }),
    ...(request.openRouterPolicyVersion === undefined ? {} : { openRouterPolicyVersion: request.openRouterPolicyVersion }),
    requestKey: input.idempotencyKey,
  };
}

export function beginStudioAiExchangeAudit(provider: StudioAiProviderConfig, exchange: StudioAiExchange): StudioAiGatewayTransmissionAudit {
  return provider.id === "openrouter" ? beginStudioAiOpenRouterAudit({
    privacy: provider.openRouterPrivacy,
    consent: exchange.openRouterAudit?.consent,
    model: provider.model,
    channel: exchange.openRouterAudit?.channel ?? "chat",
  }) : undefined;
}

/** 게이트웨이의 최종 본문·헤더도 직접 호출과 같은 지역·동의·원문 보호를 통과해야 한다. */
export function prepareStudioAiGatewayTransmission(
  provider: StudioAiProviderConfig,
  input: StudioAiGatewayTransmissionInput,
): PreparedStudioAiGatewayTransmission {
  let body: Record<string, unknown> = {
    model: provider.model,
    ...studioAiFreeProviderRequestOptions(provider),
    messages: [
      { role: "system", content: input.system },
      { role: "user", content: input.user },
    ],
    ...(provider.id !== "openrouter" ? { thinking: { type: "disabled" } } : {}),
    temperature: input.temperature,
    max_tokens: input.maxTokens,
    stream: false,
    ...(input.responseFormat === "json" ? { response_format: { type: "json_object" } } : {}),
    ...(provider.id === "deepseek" && input.anonymousUserId ? { user_id: input.anonymousUserId } : {}),
  };
  if (provider.id === "openrouter") {
    try {
      body = prepareStudioAiOpenRouterTransmission(
        body,
        provider.openRouterPrivacy ?? resolveOpenRouterPrivacySettings({}),
        input,
        provider.endpoint,
      );
    } catch {
      return {
        ok: false,
        failure: {
          kind: "rejected",
          retryable: false,
          errorCode: "OPENROUTER_TRANSMISSION_BLOCKED",
          terminal: true,
          allowFailover: false,
        },
      };
    }
  }
  return {
    ok: true,
    body,
    headers: {
      Authorization: "Bearer " + provider.apiKey,
      "Content-Type": "application/json",
      ...(provider.id === "zai" ? { "Accept-Language": "en-US,en" } : {}),
      ...(provider.id === "openrouter" ? OPENROUTER_PRIVACY_REQUEST_HEADERS : {}),
    },
    audit: provider.id === "openrouter" ? beginStudioAiOpenRouterAudit({
      privacy: provider.openRouterPrivacy,
      consent: input,
      model: provider.model,
      channel: "gateway",
    }) : undefined,
  };
}
