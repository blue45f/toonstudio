import type {
  ProductionProjectAggregate,
  ProductionRisk,
  ProductionRiskCategory,
  ProductionRiskPolicy,
  ProductionRiskSeverity,
  ProductionRiskSignal,
  ProductionRiskStatus,
} from "@toonstudio/contracts/production";

import type { ProductionTone } from "./production-tone";

export type RiskDetailTab = "overview" | "evidence" | "impact" | "response" | "history";
export type NumericRiskPolicyKey =
  | "dueSoonHours"
  | "blockedWarningHours"
  | "blockedCriticalHours"
  | "capacityWarningPercent"
  | "capacityCriticalPercent"
  | "defaultReviewSlaHours"
  | "minimumReadyBufferEpisodes"
  | "notificationCooldownHours"
  | "autoResolveStableHours";

export const CATEGORY_LABELS: Readonly<Record<ProductionRiskCategory, string>> = Object.freeze({
  story: "스토리",
  visual: "시각·작화",
  schedule: "일정",
  capacity: "인력·작업량",
  review: "검수",
  asset: "소재",
  budget: "예산",
  rights: "권리·라이선스",
  contract: "계약·외주",
  platform: "게시·플랫폼",
  health: "휴식·연속성",
  security: "보안",
  communication: "소통·차단",
  technical: "기술",
});

export const STATUS_LABELS: Readonly<Record<ProductionRiskStatus, string>> = Object.freeze({
  open: "새 위험",
  monitoring: "관찰 중",
  mitigating: "대응 중",
  occurred: "실제 발생",
  accepted: "위험 수용",
  resolved: "해결됨",
  dismissed: "오탐 처리",
  closed: "종료",
});

export const SEVERITY_LABELS: Readonly<Record<ProductionRiskSeverity, string>> = Object.freeze({
  watch: "관찰",
  warning: "주의",
  high: "높음",
  critical: "긴급",
});

export const ACTIVE_STATUSES = new Set<ProductionRiskStatus>([
  "open",
  "monitoring",
  "mitigating",
  "occurred",
]);

export function severityTone(severity: ProductionRiskSeverity): ProductionTone {
  if (severity === "critical" || severity === "high") return "danger";
  if (severity === "warning") return "warning";
  return "neutral";
}

export function statusTone(status: ProductionRiskStatus): ProductionTone {
  if (status === "occurred") return "danger";
  if (status === "mitigating" || status === "monitoring") return "warning";
  if (status === "resolved" || status === "closed") return "success";
  if (status === "accepted" || status === "dismissed") return "neutral";
  return "accent";
}

export function riskOwnerName(aggregate: ProductionProjectAggregate, risk: ProductionRisk): string {
  const assignment = aggregate.assignments.find((entry) => entry.id === risk.ownerAssignmentId);
  const party = assignment ? aggregate.parties.find((entry) => entry.id === assignment.partyId) : null;
  return party?.publicDisplayName ?? "담당자 미정";
}

export function sourceSignal(
  signals: readonly ProductionRiskSignal[],
  risk: ProductionRisk,
): ProductionRiskSignal | null {
  return signals.find((signal) => risk.signalIds.includes(signal.id)) ?? null;
}

export function taskLabel(aggregate: ProductionProjectAggregate, taskId: string): string {
  return aggregate.tasks.find((task) => task.id === taskId)?.title ?? taskId;
}

export function validateRiskPolicy(
  policy: ProductionRiskPolicy,
  messages: { readonly blockedOrder: string; readonly capacityOrder: string },
): string | null {
  if (policy.blockedWarningHours > policy.blockedCriticalHours) {
    return messages.blockedOrder;
  }
  if (policy.capacityWarningPercent > policy.capacityCriticalPercent) {
    return messages.capacityOrder;
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/u.test(policy.workdayEndLocal)) {
    return "업무 종료 시각은 00:00부터 23:59 사이여야 해요.";
  }
  try {
    new Intl.DateTimeFormat("ko-KR", { timeZone: policy.timezone }).format(new Date());
  } catch {
    return "유효한 IANA 시간대 이름을 입력해 주세요. 예: Asia/Seoul";
  }
  return null;
}
