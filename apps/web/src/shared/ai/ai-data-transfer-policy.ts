import {
  openRouterPrivacyIssue,
  openRouterRegionForBaseUrl,
  prepareOpenRouterTransmission,
  type AiTransmissionDataClass,
  type OpenRouterPrivacySettings,
} from "@toonstudio/contracts/studio-ai-transmission-policy";

import { aiSharedStatusText } from "./ai-status-i18n";
import { UserAiTransportError } from "./user-ai-transport-error";

export interface AiDataTransferConnection {
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly openRouterPrivacy?: OpenRouterPrivacySettings;
}

export interface AiDataTransferConsent {
  readonly dataClass?: AiTransmissionDataClass;
  readonly openRouterPolicyVersion?: string;
}

/** 다른 비용 정책이나 지역 주소를 선택해도 OpenRouter 전송 보호를 벗어나지 않는다. */
export function isOpenRouterConnection(baseUrl: string): boolean {
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase().replace(/\.+$/u, "");
    return hostname === "openrouter.ai" || hostname.endsWith(".openrouter.ai");
  } catch {
    return false;
  }
}

/** 저장한 예전 비용 확인을 새 개인정보 처리 확인으로 올리지 않는다. */
export function normalizeOpenRouterPrivacySettings(value: unknown): OpenRouterPrivacySettings | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const fields = value as Record<string, unknown>;
  const validRegion = fields.region === "global" || fields.region === "europe" || fields.region === "us";
  const providers = Array.isArray(fields.allowedProviders) ? fields.allowedProviders : [];
  const validProviders = providers.length <= 32
    && providers.every((provider) => typeof provider === "string" && provider.length <= 200);
  return {
    policyVersion: typeof fields.policyVersion === "string" ? fields.policyVersion.slice(0, 40) : "",
    confirmed: fields.confirmed === true && validRegion && validProviders,
    allowedProviders: validProviders ? providers.filter((provider): provider is string => typeof provider === "string").map((provider) => provider.trim()) : [],
    region: fields.region === "europe" || fields.region === "us" ? fields.region : "global",
  };
}

export function openRouterConnectionPrivacyIssue(connection: AiDataTransferConnection): string | null {
  if (!isOpenRouterConnection(connection.baseUrl)) return null;
  const region = openRouterRegionForBaseUrl(connection.baseUrl);
  if (!region) return aiSharedStatusText("shared.aiStatus.privacy.invalidEndpoint", "OpenRouter 공식 지역 API 주소를 확인해 주세요.");
  const issue = openRouterPrivacyIssue(connection.openRouterPrivacy);
  if (issue) return aiSharedStatusText("shared.aiStatus.privacy.setupRequired", "고급 설정에서 이 OpenRouter 키의 데이터 처리 조건과 허용 제공자를 확인해 주세요. 확인 전에는 전송하지 않아요.");
  if (connection.openRouterPrivacy?.region !== region) {
    return aiSharedStatusText("shared.aiStatus.privacy.regionChanged", "OpenRouter 처리 지역이 바뀌었어요. 이 주소에 적용할 데이터 처리 조건을 다시 확인해 주세요.");
  }
  return null;
}

export function isOpenRouterMetadataRequest(
  connection: AiDataTransferConnection,
  path: string,
  method: string,
  body: unknown,
): boolean {
  return openRouterRegionForBaseUrl(connection.baseUrl) !== null
    && method.toUpperCase() === "GET"
    && (path === "/models" || path === "/key")
    && body === undefined;
}

/** 최종 송신 본문에 적용한다. 분류·이번 요청 동의가 없으면 다른 공급자로 재시도하지 않는다. */
export function protectUserAiTransmission(
  connection: AiDataTransferConnection,
  path: string,
  method: string,
  body: unknown,
  consent: AiDataTransferConsent,
): unknown {
  if (!isOpenRouterConnection(connection.baseUrl)) return body;
  if (isOpenRouterMetadataRequest(connection, path, method, body)) return body;
  const issue = openRouterConnectionPrivacyIssue(connection);
  if (issue) throw new UserAiTransportError("privacy-blocked", issue);
  if (method.toUpperCase() !== "POST" || path !== "/chat/completions") {
    throw new UserAiTransportError("privacy-blocked", aiSharedStatusText("shared.aiStatus.privacy.textOnly", "이 OpenRouter 연결은 검토한 텍스트 대화만 전송해요. 파일·이미지·도구 요청은 차단했어요."));
  }
  try {
    const prepared = prepareOpenRouterTransmission(body, {
      privacy: connection.openRouterPrivacy,
      dataClass: consent.dataClass,
      consentVersion: consent.openRouterPolicyVersion,
    });
    if (connection.apiKey && JSON.stringify(prepared).includes(JSON.stringify(connection.apiKey).slice(1, -1))) throw new Error("credential-in-content");
    return prepared;
  } catch {
    throw new UserAiTransportError("privacy-blocked", aiSharedStatusText("shared.aiStatus.privacy.blocked", "데이터 처리 조건이나 본문 검증을 통과하지 못했어요. 개인정보·인증정보·검색·도구를 제거하고 이번 요청의 분류와 동의를 확인해 주세요."));
  }
}
