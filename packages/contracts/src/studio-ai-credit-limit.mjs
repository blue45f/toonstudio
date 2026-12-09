/** 요청별 크레딧 상한과 실제 정산 상태를 계정 API와 MCP에서 함께 검증한다. */
export const STUDIO_AI_CREDIT_LIMIT_VERSION = 1;

export function isStudioAiCreditLimit(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function isStudioAiCreditBillingReceipt(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || value.version !== STUDIO_AI_CREDIT_LIMIT_VERSION
    || !isStudioAiCreditLimit(value.maxCredits)
    || !isStudioAiCreditLimit(value.reservedCredits)
    || value.reservedCredits > value.maxCredits
    || !["not_charged", "captured", "released", "unknown"].includes(value.status)) return false;
  if (value.status === "unknown") return value.chargedCredits === null && value.retry === "reconciliation_required";
  if (!isStudioAiCreditLimit(value.chargedCredits) || value.chargedCredits > value.reservedCredits) return false;
  if (value.status === "not_charged") return value.reservedCredits === 0 && value.chargedCredits === 0;
  if (value.status === "released") return value.chargedCredits === 0;
  return true;
}
