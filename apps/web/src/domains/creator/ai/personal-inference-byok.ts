import type { UserAiConfiguration, UserAiConnection } from "@/shared/ai/user-ai-types";

import {
  getUserByokProviderGuide,
  type AiWaterfallState,
  type UserByokProviderId,
} from "../ai-simple-setup";

export interface CloudByokProviderEndpointSpec {
  readonly id: Exclude<UserByokProviderId, "ollama">;
  readonly label: string;
  readonly baseUrl: string;
  readonly chatCompletionsPath: string;
  readonly costPolicy: UserAiConnection["costPolicy"];
  readonly defaultModel: string;
}

export const CLOUD_BYOK_ENDPOINT_SPECS: Readonly<
  Record<Exclude<UserByokProviderId, "ollama">, CloudByokProviderEndpointSpec>
> = Object.freeze({
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "provider-free-tier",
    defaultModel: "gemini-2.5-pro",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "openrouter-free",
    defaultModel: "openrouter/free",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "user-funded-byok",
    defaultModel: "gpt-4.1",
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic Claude",
    baseUrl: "https://api.anthropic.com/v1",
    chatCompletionsPath: "/messages",
    costPolicy: "user-funded-byok",
    defaultModel: "claude-sonnet-5-5",
  },
});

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
