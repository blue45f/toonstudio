import { randomUUID } from "node:crypto";
import {
  AI_TRANSMISSION_POLICY_VERSION,
  openRouterPrivacyIssue,
  type OpenRouterPrivacySettings,
} from "@toonstudio/contracts/studio-ai-transmission-policy";
import { redactCreatorSensitiveText } from "@toonstudio/contracts/studio-pii-redactor";

import type { StudioAiTransmissionConsent } from "./studio-ai-privacy-guard";

const MODEL_IDENTIFIER = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._:-]*$/u;
const PROVIDER_LABEL = /^[a-zA-Z][a-zA-Z0-9 ._()/-]*$/u;

function safeMetadata(value: unknown, pattern: RegExp, limit: number): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > limit || !pattern.test(value)) return null;
  return redactCreatorSensitiveText(value).redactedCount === 0 ? value : null;
}

/** 원문·키·사용자 ID·요청 ID 없이 전송 경계의 제한된 운영 메타데이터만 기록한다. */
export function beginStudioAiOpenRouterAudit(input: {
  readonly privacy?: OpenRouterPrivacySettings;
  readonly consent?: StudioAiTransmissionConsent;
  readonly model: string;
  readonly channel: "chat" | "messages" | "zero-bill" | "gateway";
}) {
  const privacy = input.privacy;
  if (!privacy || openRouterPrivacyIssue(privacy) !== null) return undefined;
  const base = {
    event: "openrouter_transmission",
    auditId: randomUUID(),
    channel: input.channel,
    policyVersion: AI_TRANSMISSION_POLICY_VERSION,
    consentVersion: input.consent?.openRouterPolicyVersion === AI_TRANSMISSION_POLICY_VERSION ? AI_TRANSMISSION_POLICY_VERSION : null,
    dataClass: input.consent?.dataClass === "public" || input.consent?.dataClass === "private" ? input.consent.dataClass : "unknown",
    region: privacy.region,
    allowedProviders: [...privacy.allowedProviders],
    requestedModel: safeMetadata(input.model, MODEL_IDENTIFIER, 200),
  };
  const log = (phase: "dispatch" | "response" | "transport_error", detail: Record<string, unknown> = {}) => {
    try { console.info("[studio-ai] OpenRouter transmission metadata", { ...base, phase, ...detail }); }
    catch { /* 로그 저장 장애가 이미 보낸 요청의 재전송을 유발하지 않게 한다. */ }
  };
  log("dispatch");
  let finished = false;
  return {
    response(payload: unknown, status: number): void {
      if (finished) return;
      finished = true;
      const response = payload !== null && typeof payload === "object" && !Array.isArray(payload)
        ? payload as Record<string, unknown> : {};
      const reportedProvider = safeMetadata(response.provider, PROVIDER_LABEL, 100);
      const reportedModel = safeMetadata(response.model, MODEL_IDENTIFIER, 200);
      // OpenRouter가 표시명을 돌려줄 수 있으므로 slug 불일치는 위반 확정이 아닌 확인 필요 상태다.
      const providerCheck = reportedProvider === null ? "not_reported"
        : privacy.allowedProviders.includes(reportedProvider.toLowerCase()) ? "exact_allowlist_match" : "unverified_label";
      log("response", { httpStatus: status >= 100 && status <= 599 ? status : null, reportedProvider, reportedModel, providerCheck });
      if (providerCheck === "unverified_label") {
        try {
          console.warn("[studio-ai] OpenRouter reported provider label needs review", {
            auditId: base.auditId, policyVersion: base.policyVersion, region: base.region,
            allowedProviders: base.allowedProviders, reportedProvider, providerCheck,
          });
        } catch { /* 표시명 검토 로그만 남기고 자동 재전송하지 않는다. */ }
      }
    },
    transportError(): void {
      if (finished) return;
      finished = true;
      log("transport_error");
    },
  };
}
