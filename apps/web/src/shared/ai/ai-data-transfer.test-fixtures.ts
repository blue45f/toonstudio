import { AI_TRANSMISSION_POLICY_VERSION, type OpenRouterPrivacySettings } from "@toonstudio/contracts/studio-ai-transmission-policy";

import { setUserAiConfiguration } from "./user-ai-store";
import { EMPTY_AI_CONNECTION, type UserAiConfiguration, type UserAiConnection } from "./user-ai-types";

/** 실제 계정·제공자 확인을 뜻하지 않는 합성 테스트 전용 값. */
export const TEST_OPENROUTER_PRIVACY: OpenRouterPrivacySettings = {
  policyVersion: AI_TRANSMISSION_POLICY_VERSION,
  confirmed: true,
  allowedProviders: ["synthetic-provider"],
  region: "global",
};
export const TEST_PUBLIC_TRANSFER_CONSENT = {
  dataClass: "public" as const,
  openRouterPolicyVersion: AI_TRANSMISSION_POLICY_VERSION,
};
export const TEST_OPENROUTER_CONNECTION: UserAiConnection = {
  ...EMPTY_AI_CONNECTION,
  id: "synthetic-openrouter",
  label: "Synthetic OpenRouter",
  baseUrl: "https://openrouter.ai/api/v1",
  apiKey: "synthetic-transport-key",
  apiKeys: undefined,
  models: undefined,
  textModel: "vendor/text:free",
  costPolicy: "openrouter-free",
  openRouterFreeBillingConfirmed: true,
  openRouterPrivacy: TEST_OPENROUTER_PRIVACY,
};

/** 테스트 데이터에 명시된 확인만 저장한다. 확인 없는 키에는 새 값을 채우지 않는다. */
export function setReviewedFixtureConfiguration(configuration: UserAiConfiguration): void {
  setUserAiConfiguration(configuration, {
    confirmedOpenRouterKeys: configuration.connections.flatMap((connection) => (
      connection.apiKeys ?? [{ id: "key-1", openRouterPrivacy: connection.openRouterPrivacy }]
    ).filter((key) => key.openRouterPrivacy?.confirmed)
      .map((key) => ({ connectionId: connection.id, apiKeyId: key.id }))),
  });
}
