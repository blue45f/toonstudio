import type { CreatorIntelligenceStatus } from "../creator-intelligence/studio-creator-intelligence-client";

type PromoCloudVoiceState = "loading" | "error" | "unknown" | "disabled" | "unavailable" | "ready";

export function getPromoCloudVoiceAvailability(
  status: CreatorIntelligenceStatus | null,
  hasStatusError = false,
) {
  const execution = status?.paidExecution;
  let state: PromoCloudVoiceState;
  if (hasStatusError) state = "error";
  else if (!status) state = "loading";
  else if (!execution) state = "unknown";
  else if (execution.reason === "disabled") state = "disabled";
  else if (execution.reason === "coordination-required") state = "unavailable";
  else if (execution.enabled === true && execution.reason === "ready") state = "ready";
  else state = "unknown";

  // 개발 환경의 로컬 실행은 distributed=false여도 서버가 ready로 승인할 수 있다.
  const geminiReady = state === "ready" && status?.voice?.gemini?.status === "ready";
  const deepgramReady = state === "ready" && status?.voice?.deepgram?.status === "ready";
  return {
    state,
    geminiReady,
    deepgramReady,
    availableProviderNames: [
      ...(geminiReady ? ["Gemini"] : []),
      ...(deepgramReady ? ["Deepgram"] : []),
    ].join(" · "),
  };
}
