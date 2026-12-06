import type { UserAiConfiguration, UserAiConnection } from "@/shared/ai/user-ai-types";

import {
  getUserByokProviderGuide,
  type AiWaterfallState,
  type UserByokProviderId,
} from "../ai-simple-setup";

import type { CreditCascadeServiceId, UserByokCascadeBinding } from "./credit-cascade-policy";

export type CloudByokProviderId = Exclude<UserByokProviderId, "ollama">;

export interface CloudByokProviderEndpointSpec {
  readonly id: CloudByokProviderId;
  readonly label: string;
  readonly shortLabelKo: string;
  readonly priorityRank: 1 | 2 | 3 | 4;
  readonly cascadeServiceId: Extract<
    CreditCascadeServiceId,
    "google-gemini" | "anthropic-claude" | "openai-gpt" | "openrouter-free"
  >;
  readonly baseUrl: string;
  readonly chatCompletionsPath: string;
  readonly costPolicy: UserAiConnection["costPolicy"];
  readonly defaultModel: string;
  readonly billingSafetyNoteKo: string;
}

export const CLOUD_BYOK_TIER_ORDER: readonly CloudByokProviderId[] = Object.freeze([
  "gemini",
  "anthropic",
  "openai",
  "openrouter",
]);

export const CLOUD_BYOK_ENDPOINT_SPECS: Readonly<
  Record<CloudByokProviderId, CloudByokProviderEndpointSpec>
> = Object.freeze({
  gemini: Object.freeze({
    id: "gemini",
    label: "Google Gemini",
    shortLabelKo: "Google Gemini",
    priorityRank: 1,
    cascadeServiceId: "google-gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "provider-free-tier",
    defaultModel: "gemini-2.5-pro",
    billingSafetyNoteKo: "AI Studio 무료 티어·개인 키 우선 호출",
  }),
  openrouter: Object.freeze({
    id: "openrouter",
    label: "OpenRouter",
    shortLabelKo: "OpenRouter",
    priorityRank: 4,
    cascadeServiceId: "openrouter-free",
    baseUrl: "https://openrouter.ai/api/v1",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "openrouter-free",
    defaultModel: "openrouter/free",
    billingSafetyNoteKo: "무료 라우터(:free) 전용 한도 확인",
  }),
  openai: Object.freeze({
    id: "openai",
    label: "OpenAI",
    shortLabelKo: "OpenAI GPT",
    priorityRank: 3,
    cascadeServiceId: "openai-gpt",
    baseUrl: "https://api.openai.com/v1",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "user-funded-byok",
    defaultModel: "gpt-4.1",
    billingSafetyNoteKo: "사용자 등록 개인 키 직접 호출",
  }),
  anthropic: Object.freeze({
    id: "anthropic",
    label: "Anthropic Claude",
    shortLabelKo: "Anthropic Claude",
    priorityRank: 2,
    cascadeServiceId: "anthropic-claude",
    baseUrl: "https://api.anthropic.com/v1",
    chatCompletionsPath: "/messages",
    costPolicy: "user-funded-byok",
    defaultModel: "claude-sonnet-5-5",
    billingSafetyNoteKo: "사용자 등록 개인 키 직접 호출",
  }),
});

export function isLocalOllamaByok(byok: AiWaterfallState["userByok"]): boolean {
  return Boolean(byok?.configured && byok.providerId === "ollama");
}

export function describeByokForCreditCascade(
  byok: AiWaterfallState["userByok"],
): UserByokCascadeBinding | null {
  if (!byok?.configured || byok.providerId === "ollama") return null;
  const spec = CLOUD_BYOK_ENDPOINT_SPECS[byok.providerId];
  return Object.freeze({
    configured: true,
    providerId: spec.id,
    providerLabelKo: spec.shortLabelKo,
    modelId: byok.modelOverride || spec.defaultModel,
    keyFingerprint: byok.keyFingerprint,
    endpointUrl: byok.endpointUrl ?? spec.baseUrl,
    isLocalEndpoint: false,
  });
}

export function detectByokFromConfiguration(configuration: UserAiConfiguration): AiWaterfallState["userByok"] {
  const assignedId = configuration.assignments.text;
  const active =
    configuration.connections.find((conn) => conn.id === assignedId && conn.enabled !== false)
    ?? configuration.connections.find((conn) => conn.enabled !== false && conn.apiKey.trim().length > 0);
  if (!active || !active.apiKey.trim()) return null;
  let endpoint: URL;
  try {
    endpoint = new URL(active.baseUrl);
  } catch {
    return null;
  }
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    return null;
  }
  const endpointPath = endpoint.pathname.replace(/\/$/u, "");
  const spec = Object.values(CLOUD_BYOK_ENDPOINT_SPECS).find(({ baseUrl }) => {
    const expected = new URL(baseUrl);
    return endpoint.origin === expected.origin && endpointPath === expected.pathname;
  });
  // 고급 설정의 사용자 지정 연결은 유지하지만, 지원하는 간편 연결로 표시하지 않는다.
  if (!spec) return null;
  const key = active.apiKey.trim();
  const maskedFingerprint = key.length <= 8
    ? `${key.slice(0, 2)}••••`
    : `${key.slice(0, 4)}••••${key.slice(-4)}`;
  return {
    providerId: spec.id,
    configured: true,
    keyFingerprint: maskedFingerprint,
    endpointUrl: spec.baseUrl,
    modelOverride: active.textModel || getUserByokProviderGuide(spec.id).defaultModel,
  };
}
